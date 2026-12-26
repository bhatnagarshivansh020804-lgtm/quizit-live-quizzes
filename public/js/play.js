import { api, getConfig, mountAds, toast, el, $, makeClock, setTheme, icon, logoMark, wordmark, swap } from './common.js';
import {
  slide, countTo, questionTimer, questionCard, optionList, wordCloud, acceptedAnswer, explanation,
  resultBanner, steps, board, ordinal, plural,
} from './quiz-ui.js';

const pathCode = (location.pathname.match(/^\/join\/([A-Za-z0-9]{4,8})/) || [])[1];
const code = pathCode ? pathCode.toUpperCase() : '';
const tokenKey = `ql_player_${code}`;
const clock = makeClock();

let socket = null;
let state = null;
let joined = false;
let shell = null;    // the parts that stay on screen for the whole session: name, score, progress
let stageKey = '';   // which screen is on the stage
let stageIndex = -1; // which question it belongs to
let screen = null;   // the live question screen, updated in place
let review = null;   // { index } while this person looks back at an earlier question

const view = () => $('#view');
const show = (...nodes) => swap(view(), ...nodes);

function saved() {
  try { return JSON.parse(localStorage.getItem(tokenKey) || 'null'); } catch { return null; }
}
function save(data) {
  try { localStorage.setItem(tokenKey, JSON.stringify(data)); } catch { /* private mode */ }
}
function forget() {
  try { localStorage.removeItem(tokenKey); } catch { /* ignore */ }
}

// ---------- screens before joining ----------
function codeForm(message) {
  show(el('form', {
    class: 'card join-form stack',
    onsubmit: (e) => {
      e.preventDefault();
      const c = e.target.code.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (c.length < 4) return toast('Enter the code from your host.', 'bad');
      location.href = '/join/' + c;
    },
  },
    el('h1', { class: 'center', text: 'Join a session' }),
    el('p', { class: 'small muted center', style: { marginTop: '-6px' }, text: 'Enter the code shown on the host\'s screen.' }),
    message ? el('div', { class: 'notice bad', text: message }) : null,
    el('input', { class: 'input code-input', name: 'code', placeholder: 'Code', maxlength: 8, autocomplete: 'off', autofocus: true, 'aria-label': 'Session code' }),
    el('button', { class: 'btn primary lg', style: { width: '100%' }, type: 'submit', text: 'Continue' }),
  ));
}

function deadEnd(title, text) {
  show(el('div', { class: 'card join-form center' },
    el('div', { class: 'empty', style: { padding: 0 } }, el('div', { class: 'big' }, icon('lock', 22))),
    el('h2', { text: title }),
    el('p', { class: 'muted', text }),
    el('a', { class: 'btn', href: '/join', text: 'Enter a different code' }),
  ));
}

function nameForm(info, error) {
  const input = el('input', { class: 'input', name: 'name', placeholder: 'Your name', maxlength: 24, autocomplete: 'nickname', required: true, autofocus: true, 'aria-label': 'Your name' });
  const btn = el('button', { class: 'btn primary lg', style: { width: '100%' }, type: 'submit', text: 'Join' });
  show(el('form', {
    class: 'card join-form stack',
    onsubmit: (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return input.focus();
      btn.disabled = true;
      btn.textContent = 'Joining…';
      join({ name }).finally(() => { btn.disabled = false; btn.textContent = 'Join'; });
    },
  },
    el('div', { class: 'center' },
      el('span', { class: 'eyebrow', text: `Session ${code}` }),
      el('h1', { style: { margin: '6px 0 0', wordBreak: 'break-word' }, text: info.title })),
    error ? el('div', { class: 'notice bad', text: error }) : null,
    input,
    btn,
    el('p', { class: 'small muted center', style: { margin: 0 }, text: 'No sign-up needed. The host and other players will see this name.' }),
  ));
  setTimeout(() => input.focus(), 50);
}

// ---------- socket ----------
function connect() {
  socket = window.io({ transports: ['websocket', 'polling'] });
  socket.on('connect', () => {
    $('#conn').hidden = true;
    const s = saved();
    if (joined && s?.token) join({ token: s.token, silent: true });
  });
  socket.on('disconnect', (reason) => {
    if (!joined) return;
    if (reason === 'io server disconnect') { // the same person joined again somewhere else
      joined = false;
      return deadEnd('Open in another tab', 'You joined this session again in a newer tab or window. Carry on there.');
    }
    $('#conn').hidden = false;
  });
  socket.on('state', render);
  socket.on('kicked', () => { joined = false; forget(); deadEnd('You were removed', 'The host removed you from this session.'); });
  socket.on('closed', () => { joined = false; forget(); deadEnd('Session closed', 'The host has closed this session. Thanks for playing!'); });
}

function join({ name, token, silent }) {
  return new Promise((resolve) => {
    socket.emit('player:join', { code, name, token }, (res) => {
      if (res?.error) {
        // the session is gone (closed, or the site restarted): say so instead of leaving a dead screen up
        if (token) { forget(); joined = false; $('#conn').hidden = true; if (silent) start(); resolve(false); return; }
        api(`/api/sessions/${code}`).then((info) => nameForm(info, res.error)).catch(() => toast(res.error, 'bad'));
        resolve(false);
        return;
      }
      joined = true;
      save({ token: res.token, name: res.name });
      resolve(true);
    });
  });
}

// ---------- in-session rendering ----------
function waiting(title, sub) {
  return el('div', { class: 'card waiting' }, el('span', { class: 'wordmark spin waiting-mark', 'aria-hidden': 'true' }, el('span', { text: 'Quiz' }), el('span', { class: 'bang' }), el('span', { text: 't' })), el('h2', { text: title }), sub ? el('p', { class: 'muted small', style: { margin: 0 }, text: sub }) : null);
}

function buildShell() {
  const score = el('b');
  const streak = el('span', { class: 'pill warn', title: 'Correct answers in a row' });
  const letter = el('span', { class: 'avatar' });
  const name = el('span', { class: 'nm' });
  const progress = steps((i) => openReview(i));
  const stage = el('div', { class: 'quiz-stage' });
  const root = el('div', { class: 'quiz quiz-play' },
    el('div', { class: 'play-bar' }, letter, name, streak, el('span', { class: 'sc' }, score, ' pts')),
    progress.el, stage);
  return {
    root,
    stage,
    update(s) {
      letter.textContent = s.me.name.slice(0, 1).toUpperCase();
      name.textContent = s.me.name;
      countTo(score, s.me.score, { delay: 250 });
      const hot = s.me.streak >= 2;
      if (hot) streak.replaceChildren(icon('flame', 13), String(s.me.streak));
      streak.hidden = !hot;
      const inQuiz = s.phase !== 'lobby' && s.phase !== 'ended';
      progress.el.hidden = !(inQuiz || (s.phase === 'ended' && review));
      progress.update({
        total: s.total, marks: s.me.marks, done: s.me.marks.length, canPick: canLookBack(s),
        current: review ? review.index : s.question ? s.question.index : s.reached,
      });
    },
  };
}

// Sends an answer. Resolves with an error message, or '' when it arrived.
function send(index, value) {
  return new Promise((resolve) => {
    socket.timeout(8000).emit('player:answer', { index, value }, (err, res) => {
      resolve(err ? 'Your answer did not get through. Please try again.' : res?.error || '');
    });
  });
}

// One question from opening to result. Used for the live question and for looking back.
function questionScreen(q, { past = false } = {}) {
  const timer = q.timeLimit && !past ? questionTimer(() => clock.now()) : null;
  const picked = new Set();
  let sending = false;
  let last = null;
  let revealed = false;

  const foot = el('div', { class: 'quiz-foot' });
  const input = el('div', {});
  const multi = q.type === 'multi';
  const submit = multi && !past ? el('button', { class: 'btn primary lg wide', type: 'button', onclick: () => go([...picked]) }) : null;
  const options = q.options.length ? optionList(q, {
    onPick: (i) => {
      if (sending || !last || last.myAnswer || last.result) return;
      if (!multi) return go(i);
      if (picked.has(i)) picked.delete(i); else picked.add(i);
      paint();
    },
  }) : null;

  if (options) input.append(...[options.el, submit].filter(Boolean));
  else if (!past) {
    const box = el('input', { class: 'input', maxlength: q.type === 'open' ? 200 : 100, placeholder: q.type === 'open' ? 'Type your response…' : 'Type your answer…', autocomplete: 'off', 'aria-label': 'Your answer' });
    input.append(el('form', { class: 'text-answer', onsubmit: (e) => { e.preventDefault(); if (box.value.trim()) go(box.value.trim()); } },
      box, el('button', { class: 'btn primary', type: 'submit', text: 'Send' })));
    setTimeout(() => { if (box.isConnected) box.focus({ preventScroll: true }); }, 350);
  }

  // The choice shows at once; if it does not reach the server it is given back.
  async function go(value) {
    if (sending) return;
    sending = true;
    if (!multi && options) { picked.clear(); picked.add(value); }
    paint();
    const error = await send(q.index, value);
    sending = false;
    if (error && !last?.myAnswer) {
      if (!multi) picked.clear();
      toast(error, 'bad');
    }
    paint();
  }

  function status(kind, text) {
    if (foot.dataset.kind === kind) return;
    foot.dataset.kind = kind;
    foot.replaceChildren(el('div', { class: `quiz-status ${kind}` }, kind === 'sent' ? icon('check', 18) : null, el('span', { text }),
      kind === 'sent' ? el('span', { class: 'dots', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')) : null));
  }

  function paint() {
    if (!last || last.result) return;
    const mine = last.myAnswer;
    const locked = !!mine || (sending && !multi);
    options?.update({ picked: mine ? [].concat(mine.value) : [...picked], locked });
    if (submit) {
      submit.hidden = !!mine;
      submit.disabled = !picked.size || sending;
      submit.textContent = sending ? 'Sending…' : picked.size ? `Submit ${plural(picked.size, 'answer')}` : 'Select your answers';
    }
    if (mine && !options && !input.querySelector('.typed')) {
      input.replaceChildren(el('div', { class: 'typed' }, el('span', { text: 'Your answer' }), el('b', { text: mine.value })));
    }
    if (mine) status('sent', 'Answer sent. Waiting for the others');
    else status('hint', multi ? 'Tap every option that is right, then submit' : options ? 'Tap an option to answer' : 'Type your answer and send it');
  }

  function reveal(s) {
    const r = s.result;
    const mine = s.myAnswer;
    const mineList = mine && options ? [].concat(mine.value) : [];
    timer?.stop();
    if (submit) submit.hidden = true;
    options?.update({ picked: mineList, locked: true, key: r.scorable ? r.key : null, counts: s.summary?.counts || null });
    const parts = [];
    if (!options) {
      input.replaceChildren(mine ? el('div', { class: 'typed ' + (r.scorable ? (r.correct ? 'good' : 'bad') : '') }, el('span', { text: 'Your answer' }), el('b', { text: mine.value })) : '');
      if (r.scorable && !r.correct && r.accepted?.length) parts.push(acceptedAnswer(r.accepted));
    }
    const streak = !past && r.correct && s.me?.streak >= 2 ? `${s.me.streak} correct in a row` : '';
    const place = !past && s.me?.rank ? `You are ${ordinal(s.me.rank)} of ${s.playerCount}` : '';
    let banner;
    if (r.late) banner = { kind: 'neutral', title: 'Before you joined', detail: 'This question was played before you came in.' };
    else if (!r.scorable) banner = { kind: r.answered ? 'neutral' : 'late', title: r.answered ? 'Response received' : 'No response', detail: q.type === 'poll' || q.type === 'open' ? '' : 'This question has no points.' };
    else if (!r.answered) banner = { kind: 'late', title: 'You did not answer', detail: place };
    else if (r.correct) banner = { kind: 'good', title: 'Correct', detail: [streak, place].filter(Boolean).join(' · '), points: r.points };
    else banner = { kind: 'bad', title: 'Wrong answer', detail: place };
    parts.push(resultBanner(banner));
    if (r.explanation) parts.push(explanation(r.explanation));
    if (q.type === 'open' && s.summary?.responses?.length) parts.push(wordCloud(s.summary.responses.slice(0, 30)));
    foot.dataset.kind = 'result';
    foot.replaceChildren(...parts);
  }

  const nav = el('div', { class: 'quiz-nav' });
  return {
    index: q.index,
    el: el('div', {}, questionCard(q, { timer }), input, foot, nav),
    nav,
    update(s) {
      last = s;
      if (s.result) {
        if (!revealed) { revealed = true; reveal(s); }
        return;
      }
      if (timer) { if (s.questionEnd) timer.start(s.questionEnd, q.timeLimit * 1000); else timer.stop(); }
      paint();
    },
  };
}

// ---------- looking back ----------
// Allowed whenever there is nothing to answer right now
function canLookBack(s) {
  return s.me.marks.length > 0 && !(s.phase === 'question' && !s.myAnswer);
}

function backButton(index, label = 'Previous question') {
  return el('button', { class: 'btn', type: 'button', disabled: index < 0, onclick: () => openReview(index) }, icon('arrow-left', 15), label);
}

function openReview(index) {
  if (!state || !canLookBack(state) || index < 0 || index >= state.me.marks.length) return;
  // the question on screen right now is its own review
  if (state.phase === 'reveal' && state.question.index === index) return closeReview();
  const wanted = { index };
  review = wanted;
  socket.timeout(8000).emit('player:review', { index }, (err, res) => {
    if (review !== wanted) return; // the quiz moved on, or another question was picked meanwhile
    if (err || res?.error) {
      review = null;
      toast(res?.error || 'Could not load that question. Please try again.', 'bad');
      return;
    }
    const scr = questionScreen(res.question, { past: true });
    scr.update(res);
    const finished = state.me.marks.length;
    const onward = index + 1 < finished && !(state.phase === 'reveal' && state.question.index === index + 1);
    const live = { question: 'Back to the live question', reveal: 'Back to the live question', leaderboard: 'Back to the leaderboard', ended: 'Back to the results' }[state.phase];
    scr.nav.append(backButton(index - 1, 'Previous'), el('span', { class: 'grow' }),
      onward ? el('button', { class: 'btn', type: 'button', onclick: () => openReview(index + 1) }, 'Next', icon('arrow-right', 15)) : '',
      el('button', { class: 'btn primary', type: 'button', onclick: closeReview }, live));
    const dir = index < stageIndex || (stageKey === state.phase && state.phase !== 'question') ? -1 : 1;
    stageKey = `review${index}`;
    stageIndex = index;
    slide(shell.stage, scr.el, dir);
    shell.update(state);
    toTop();
  });
}

function closeReview() {
  if (!review) return;
  review = null;
  render(state);
  toTop();
}

const toTop = () => { if (window.scrollY > 60) window.scrollTo({ top: 0, behavior: 'smooth' }); };

// ---------- leaderboard and final screens ----------
function leaderboardScreen(s) {
  return el('div', {},
    el('h2', { class: 'stage-title', text: 'Leaderboard' }),
    board(s.leaderboard, { me: s.me, move: true }),
    el('div', { class: 'quiz-nav' }, backButton(s.me.marks.length - 1, 'Previous question')));
}

function finalScreen(s) {
  const scored = [...s.me.marks].filter((m) => 'cwm'.includes(m)).length;
  const right = [...s.me.marks].filter((m) => m === 'c').length;
  const points = el('b', { class: 'final-score' });
  countTo(points, s.me.score, { from: 0, delay: 300, ms: 1100 });
  return el('div', {},
    el('section', { class: 'qcard final' },
      el('span', { class: 'final-icon' }, icon(s.me.rank <= 3 && s.me.score ? 'trophy' : 'flag', 26)),
      el('h2', { text: s.me.score ? `You finished ${ordinal(s.me.rank)}` : 'Thanks for taking part' }),
      points, el('span', { class: 'final-unit', text: 'points' }),
      el('div', { class: 'final-facts' },
        scored ? el('span', {}, el('b', { text: `${right} of ${scored}` }), ' correct') : null,
        el('span', {}, el('b', { text: s.playerCount }), s.playerCount === 1 ? ' player' : ' players'))),
    s.me.marks.length ? el('button', { class: 'btn primary lg wide', type: 'button', onclick: () => openReview(0) }, icon('search', 16), 'Go through my answers') : null,
    el('div', { style: { marginTop: '18px' } }, board(s.leaderboard, { me: s.me })),
    el('div', { class: 'row', style: { marginTop: '22px', justifyContent: 'center' } },
      el('a', { class: 'btn', href: '/', text: 'Make your own quiz for free' }),
      el('button', { class: 'btn ghost', onclick: () => import('./feedback.js').then((m) => m.openFeedback()) }, icon('share', 15), 'Send feedback')),
    // the quiz is over, so an ad here can't be tapped by mistake while answering
    el('div', { class: 'ad-section ad-mid' }, el('div', { class: 'ad-slot content', 'data-slot': 'content' })));
}

function render(s) {
  const before = state;
  state = s;
  clock.sync(s.serverNow);
  setTheme(s.theme);
  document.title = s.title;
  // Keep the ad away from the answer buttons: hidden while a question is open.
  $('#ad-wrap').hidden = s.phase === 'question' || !$('#ad-wrap .ad-slot:not([hidden])');

  if (!shell || !shell.root.isConnected) {
    shell = buildShell();
    stageKey = '';
    show(shell.root);
  }
  // looking back ends as soon as the host moves on
  if (review && before && (before.phase !== s.phase || before.question?.index !== s.question?.index)) review = null;
  shell.update(s);
  if (review) return;

  const live = s.phase === 'question' || s.phase === 'reveal';
  const key = live ? `q${s.question.index}` : s.phase;
  if (key !== stageKey) {
    const index = live ? s.question.index : s.reached + 0.5;
    const dir = index < stageIndex ? -1 : 1;
    let node;
    screen = null;
    if (live) {
      screen = questionScreen(s.question);
      node = screen.el;
    } else if (s.phase === 'lobby') node = lobbyScreen(s);
    else if (s.phase === 'leaderboard') node = leaderboardScreen(s);
    else if (s.phase === 'ended') { node = finalScreen(s); forget(); }
    else node = waiting('Please wait…');
    stageKey = key;
    stageIndex = index;
    slide(shell.stage, node, dir);
    toTop();
    if (s.phase === 'ended') mountAds(node);
  }
  if (live) {
    screen.update(s);
    const index = s.question.index;
    const waitingText = s.phase === 'reveal' ? (index < s.reached ? 'The host is going back over this question' : 'Waiting for the host') : '';
    if (canLookBack(s)) {
      screen.nav.replaceChildren(backButton(index - 1), el('span', { class: 'quiz-wait', text: waitingText }));
      if (!index) screen.nav.firstChild.remove();
    } else screen.nav.replaceChildren();
  } else if (s.phase === 'lobby') lobbyCount.textContent = `${plural(s.playerCount, 'player')} joined`;
}

const lobbyCount = el('span', { class: 'pill' });
function lobbyScreen(s) {
  return el('div', { class: 'card waiting' },
    el('span', { class: 'wordmark spin waiting-mark', 'aria-hidden': 'true' }, el('span', { text: 'Quiz' }), el('span', { class: 'bang' }), el('span', { text: 't' })),
    el('h2', { text: `You are in, ${s.me.name}` }),
    el('p', { class: 'muted', text: 'The first question appears here as soon as the host starts.' }),
    lobbyCount);
}

// ---------- start ----------
// A whole class opens the link at once, so a busy moment is retried instead of shown as an error.
async function sessionInfo() {
  for (let i = 0; ; i++) {
    try { return await api(`/api/sessions/${code}`); } catch (err) {
      if (i >= 4) throw err;
      await new Promise((r) => setTimeout(r, 500 * (i + 1) + Math.random() * 1000));
    }
  }
}

async function start() {
  if (!code) return codeForm();
  let info;
  try {
    info = await sessionInfo();
  } catch {
    return codeForm('Could not reach the server. Check your connection.');
  }
  if (!info.exists) {
    forget();
    return info.ended
      ? deadEnd('This session has ended', 'This link was only valid for that session. Ask your host for a new link.')
      : codeForm(`No live session found for code ${code}. Check the link or code with your host.`);
  }
  setTheme(info.theme);
  if (!socket) connect();
  const s = saved();
  if (s?.token) {
    show(waiting('Rejoining…'));
    const wait = () => new Promise((r) => (socket.connected ? r() : socket.once('connect', r)));
    await wait();
    if (await join({ token: s.token })) return;
  }
  if (!info.joinable) return deadEnd("Can't join right now", info.reason || 'This session is not accepting new players.');
  nameForm(info);
}

(async () => {
  const cfg = await getConfig();
  document.querySelector('.play-top .logo')?.replaceChildren(logoMark(22), wordmark(cfg.appName));
  document.title = document.title.replace('{app}', cfg.appName);
  mountAds().then(() => { if (state) $('#ad-wrap').hidden = state.phase === 'question' || !$('#ad-wrap .ad-slot:not([hidden])'); });
  await start();
})().catch((err) => toast(err.message, 'bad'));
