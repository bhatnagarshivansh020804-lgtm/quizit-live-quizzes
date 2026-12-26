// Plays real quizzes against a private copy of the server and checks what every participant is told.
// Run: npm run test:live
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const WebSocket = require('ws');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'quizit-test-'));
const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR, PORT, NODE_ENV: 'development', DEV_LOGIN: '1' }, stdio: ['ignore', 'ignore', 'inherit'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
let passed = 0;
function check(name, got, want) {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++;
  console.log(`FAIL ${name}\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`);
}

class Client { // small socket.io v4 client
  constructor(cookie) {
    this.acks = new Map(); this.n = 0; this.seen = [];
    this.ws = new WebSocket(`${BASE.replace('http', 'ws')}/socket.io/?EIO=4&transport=websocket`, { headers: cookie ? { cookie } : {} });
    this.ready = new Promise((ok, no) => {
      this.ws.on('error', no);
      this.ws.on('message', (raw) => {
        const m = String(raw);
        if (m[0] === '0') this.ws.send('40');
        else if (m[0] === '2') this.ws.send('3');
        else if (m.startsWith('40')) ok();
        else if (m.startsWith('42')) { const [event, data] = JSON.parse(m.slice(2)); if (/state/.test(event)) { this.s = data; this.seen.push(data); } }
        else if (m.startsWith('43')) { const i = m.indexOf('['); this.acks.get(+m.slice(2, i))?.(JSON.parse(m.slice(i))[0]); }
      });
    });
  }
  emit(event, data = {}) {
    return new Promise((resolve) => { const id = this.n++; this.acks.set(id, resolve); this.ws.send(`42${id}${JSON.stringify([event, data])}`); });
  }
  async until(test, what) {
    for (let i = 0; i < 300; i++) { if (this.s && test(this.s)) return this.s; await sleep(10); }
    throw new Error(`Timed out waiting for: ${what}`);
  }
}

const QUESTIONS = [
  { type: 'single', text: 'Single', options: ['a', 'b', 'c'], correct: [1], right: 1, wrong: 0 },
  { type: 'single', text: 'First option is right', options: ['a', 'b'], correct: [0], right: 0, wrong: 1 },
  { type: 'multi', text: 'Multi', options: ['a', 'b', 'c'], correct: [0, 2], right: [2, 0], wrong: [0] },
  { type: 'truefalse', text: 'True or false', options: ['True', 'False'], correct: [1], right: 1, wrong: 0 },
  { type: 'short', text: 'Typed', accepted: ['New Delhi'], right: ' new  delhi. ', wrong: 'Mumbai' },
  { type: 'poll', text: 'Poll', options: ['x', 'y'], right: 0, wrong: 1, unscored: true },
  { type: 'single', text: 'No answer marked', options: ['a', 'b'], correct: [], right: 0, wrong: 1, unscored: true },
  { type: 'open', text: 'Open', right: 'hello', wrong: 'bye', unscored: true },
];

async function api(url, cookie, body) {
  const res = await fetch(BASE + url, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body && JSON.stringify(body) });
  return { headers: res.headers, data: await res.json() };
}

async function open(cookie, settings, questions) {
  const { data: { quiz } } = await api('/api/quizzes', cookie, { title: 'Test', settings: { autoReveal: false, ...settings }, questions: questions.map(({ right, wrong, unscored, ...q }) => ({ timeLimit: 0, points: 1000, ...q })) });
  const { data: { code } } = await api('/api/sessions', cookie, { quizId: quiz.id });
  const host = new Client(cookie);
  await host.ready;
  await host.emit('host:join', { code });
  const join = async (name) => { const c = new Client(); await c.ready; const r = await c.emit('player:join', { code, name }); if (r.error) throw new Error(r.error); await c.until((s) => s.me, 'joined'); return c; };
  return { code, quiz, host, join };
}
const next = (host) => host.emit('host:next', { from: { phase: host.s.phase, index: host.s.index } });
const at = (phase, index) => (s) => s.phase === phase && (s.question ? s.question.index : s.index) === index;

async function resultsAreRight(cookie, showAnswersToPlayers) {
  const label = showAnswersToPlayers ? 'answers shown' : 'answers hidden';
  const { host, join } = await open(cookie, { showAnswersToPlayers, showLeaderboard: false }, QUESTIONS);
  const [good, bad, idle] = [await join('Good'), await join('Bad'), await join('Idle')];
  await host.until((s) => s.playerCount === 3, 'three players');
  await next(host);
  for (let i = 0; i < QUESTIONS.length; i++) {
    const q = QUESTIONS[i];
    const name = `${label}, Q${i + 1} ${q.text}`;
    await Promise.all([good, bad, idle].map((c) => c.until(at('question', i), name)));
    await host.until(at('question', i), name);
    const before = good.s.me;
    check(`${name}: accepted`, [await good.emit('player:answer', { index: i, value: q.right }), await bad.emit('player:answer', { index: i, value: q.wrong })], [{ ok: true }, { ok: true }]);
    await good.until((s) => s.myAnswer, name);
    check(`${name}: nothing gives the result away before the reveal`, [good.s.me, good.s.result, 'correct' in good.s.question], [before, undefined, false]);
    check(`${name}: second answer refused`, !!(await bad.emit('player:answer', { index: i, value: q.right })).error, true);
    check(`${name}: open question can't be looked up`, !!(await idle.emit('player:review', { index: i })).error, true);
    await next(host);
    await Promise.all([good, bad, idle].map((c) => c.until(at('reveal', i), name)));
    const scored = !q.unscored;
    check(`${name}: right answer`, [good.s.result.scorable, good.s.result.correct, good.s.result.points], [scored, scored, scored ? 1000 : 0]);
    check(`${name}: wrong answer`, [bad.s.result.scorable, bad.s.result.correct, bad.s.result.points], [scored, false, 0]);
    check(`${name}: no answer`, [idle.s.result.answered, idle.s.result.correct], [false, false]);
    check(`${name}: right options only when allowed`, good.s.result.key, showAnswersToPlayers ? (q.correct || []) : undefined);
    await host.until(at('reveal', i), name);
    await next(host);
  }
  await Promise.all([good, bad].map((c) => c.until((s) => s.phase === 'ended', 'end')));
  check(`${label}: final marks`, [good.s.me.marks, bad.s.me.marks, idle.s.me.marks], ['cccccnnn', 'wwwwwnnn', 'mmmmm---']);
  check(`${label}: final scores`, [good.s.me.score, bad.s.me.score], [5000, 0]);
}

async function goingBack(cookie) {
  const { code, host, join } = await open(cookie, {}, QUESTIONS.slice(0, 4));
  const kid = await join('Kid');
  await host.until((s) => s.playerCount === 1, 'player');
  const go = async (phase, i) => { await next(host); await host.until((s) => s.phase === phase && s.index === i, `${phase} ${i}`); };
  await go('question', 0);
  await kid.until(at('question', 0), 'Q1');
  check('no going back while a question is open', !!(await host.emit('host:previous')).error, true);
  await kid.emit('player:answer', { index: 0, value: 1 });
  await go('reveal', 0);
  check('nothing before question 1', !!(await host.emit('host:previous')).error, true);
  await go('leaderboard', 0);
  await go('question', 1);
  const late = await join('Late');
  await kid.emit('player:answer', { index: 1, value: 1 });
  await go('reveal', 1);
  await kid.until(at('reveal', 1), 'reveal 2');

  await host.emit('host:previous');
  await kid.until(at('reveal', 0), 'back at Q1');
  check('back at Q1: own result again', [kid.s.result.correct, kid.s.result.points, kid.s.me.score], [true, 1000, 1000]);
  check('cannot answer again', !!(await kid.emit('player:answer', { index: 0, value: 0 })).error, true);
  await late.until(at('reveal', 0), 'late sees Q1');
  check('late joiner is not told the time ran out', [late.s.result.late, late.s.me.marks], [true, '-m']);
  await host.until((s) => s.index === 0, 'host at Q1');
  check('host still knows how far the quiz got', host.s.reached, 1);
  await go('reveal', 1);
  await host.emit('host:goto', { index: 0 });
  await host.until((s) => s.index === 0, 'jump');
  check('cannot jump ahead', !!(await host.emit('host:goto', { index: 2 })).error, true);

  const review = await kid.emit('player:review', { index: 1 });
  check('participant looks back', [review.question.index, review.myAnswer.value, review.result.correct, review.result.key], [1, 1, false, [0]]);
  check('participant cannot look ahead', !!(await kid.emit('player:review', { index: 2 })).error, true);

  await host.emit('host:end'); // while looking at Q1
  await kid.until((s) => s.phase === 'ended', 'ended');
  const { data: { results } } = await api('/api/results', cookie);
  check('saved results count both questions', results.find((r) => r.code === code).questionCount, 2);
}

async function timerRace(cookie) {
  const { host, join } = await open(cookie, {}, [{ ...QUESTIONS[0], timeLimit: 5 }, QUESTIONS[1]]);
  await join('Kid');
  await host.until((s) => s.playerCount === 1, 'player');
  await next(host);
  await host.until(at('question', 0), 'Q1');
  const from = { phase: 'question', index: 0 };
  await Promise.all([host.emit('host:next', { from }), host.emit('host:next', { from })]); // two clicks at the same moment
  await sleep(100);
  check('a double click does not skip the results', host.s.phase, 'reveal');
}

async function leaderboardMoves(cookie) {
  const { host, join } = await open(cookie, {}, QUESTIONS.slice(0, 2));
  const [a, b] = [await join('Ann'), await join('Ben')];
  await next(host);
  await b.until(at('question', 0), 'Q1');
  await b.emit('player:answer', { index: 0, value: 1 });
  await host.until((s) => s.summary?.answered === 1, 'counted');
  await next(host); await host.until((s) => s.phase === 'reveal', 'reveal');
  await next(host); await a.until((s) => s.phase === 'leaderboard', 'board');
  check('leaderboard knows who climbed', a.s.leaderboard.map((p) => [p.name, p.score, p.gain, p.was]), [['Ben', 1000, 1000, 1], ['Ann', 0, 0, 0]]);
}

let code = 1;
try {
  for (let i = 0; ; i++) { try { await fetch(BASE + '/healthz'); break; } catch (err) { if (i > 100) throw err; await sleep(100); } }
  const login = await Promise.all([1, 2, 3, 4, 5].map((n) => api('/api/auth/dev', null, { name: `Host ${n}` })));
  const cookies = login.map((r) => r.headers.get('set-cookie').split(';')[0]);
  await Promise.all([resultsAreRight(cookies[0], true), resultsAreRight(cookies[1], false), goingBack(cookies[2]), timerRace(cookies[3]), leaderboardMoves(cookies[4])]);
  console.log(`${passed} checks passed${failed ? `, ${failed} failed` : ''}`);
  code = failed ? 1 : 0;
} catch (err) {
  console.error('Test stopped:', err.message);
}
server.on('exit', () => { fs.rmSync(DATA_DIR, { recursive: true, force: true }); process.exit(code); });
server.kill();
