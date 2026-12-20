import {
  getMe, renderHeader, mountAds, toast, el, $, confirmDialog, copyText, qrCanvas,
  makeClock, timerRing, setTheme, LETTERS, icon, logoMark, wordmark, swap, getConfig,
} from './common.js';

// Two pages use this script:
//   /host/:code     the host's control screen (can also switch to presenting on this screen)
//   /present/:code  a clean projector window that shows only what the audience should see
const [, pageKind, rawCode] = location.pathname.split('/');
const code = (rawCode || '').toUpperCase();
const projectorWindow = pageKind === 'present';

const clock = makeClock();
const socket = window.io({ transports: ['websocket', 'polling'] });

let state = null;
let ring = null;
let tick = null;
let renderedKey = '';
let presenting = projectorWindow; // presentation view on this screen
let presentKey = '';
let appName = 'Quiz!t';

function emit(event, data = {}) {
  return new Promise((resolve) => {
    socket.emit(event, data, (res) => {
      if (res?.error) toast(res.error, 'bad');
      resolve(res);
    });
  });
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const shortUrl = (url) => url.replace(/^https?:\/\//, '');

// ---------- shared bits ----------
function header(s, extra) {
  return el('div', { class: 'live-top' },
    el('span', { class: 'pill accent', text: s.phase === 'lobby' ? 'Lobby' : `Question ${s.index + 1} of ${s.total}` }),
    el('span', { class: 'title grow', text: s.title }),
    extra,
    el('span', { class: 'pill', text: `Code ${s.code}` }),
  );
}

// Answer tiles exactly as participants see them (same letters, colours and order)
function answerTiles(q, { reveal = false } = {}) {
  const grid = el('div', { class: 'answer-grid' });
  q.options.forEach((opt, i) => {
    const correct = reveal && q.correct.includes(i);
    grid.append(el('div', { class: `answer opt-bg-${i}` + (reveal && q.correct.length && !correct ? ' dim' : '') + (correct ? ' is-correct' : '') },
      el('span', { class: 'shape', text: LETTERS[i] }),
      el('span', { text: opt }),
      correct ? el('span', { class: 'mark' }, icon('check')) : null,
    ));
  });
  return grid;
}

function distribution(q, summary) {
  const counts = summary.counts || [];
  const max = Math.max(1, ...counts);
  const showCorrect = q.type !== 'poll' && q.correct.length;
  return el('div', { class: 'vbars' }, q.options.map((opt, i) => el('div', { class: 'vbar' + (showCorrect && q.correct.includes(i) ? ' correct' : ''), title: opt },
    el('div', { class: 'n', text: counts[i] || 0 }),
    el('div', { class: `fill opt-bg-${i}`, style: { height: `${Math.max(2, ((counts[i] || 0) / max) * 100)}%`, opacity: showCorrect && !q.correct.includes(i) ? '.35' : '1', animationDelay: `${i * 0.05}s` } }),
    el('div', { class: 'foot' }, showCorrect && q.correct.includes(i) ? icon('check', 15) : null, el('span', { text: LETTERS[i] })),
  )));
}

function wordCloud(responses, { markCorrect = false } = {}) {
  if (!responses?.length) return el('p', { class: 'muted center', text: 'No responses yet.' });
  const max = Math.max(...responses.map((r) => r.count));
  return el('div', { class: 'word-cloud card' }, responses.map((r, i) => el('span', {
    text: r.text + (r.count > 1 ? ` ×${r.count}` : ''),
    title: plural(r.count, 'response'),
    style: {
      fontSize: `${1 + (r.count / max) * 1.8}em`,
      color: markCorrect ? (r.correct ? 'var(--good)' : 'var(--muted)') : `var(--opt-${i % 8})`,
      animationDelay: `${Math.min(i, 20) * 0.03}s`,
    },
  })));
}

function rankRows(rows) {
  let rank = 0;
  let prev = null;
  return rows.map((p, i) => {
    if (p.score !== prev) { rank = i + 1; prev = p.score; }
    return { ...p, rank };
  });
}

function leaderboardList(rows, { streaks = true, from = 0, to = Infinity } = {}) {
  if (!rows?.length) return el('p', { class: 'muted center', text: 'No players yet.' });
  // rank the whole list first, so a shortened list (e.g. below the podium) keeps the real places
  return el('div', { class: 'leaderboard' }, rankRows(rows).slice(from, to).map((p, i) => el('div', { class: 'lb-row', style: { animationDelay: `${i * 0.05}s` } },
    el('span', { class: 'rk', 'data-rank': p.rank, text: p.rank }),
    el('span', { class: 'nm', text: p.name }),
    streaks && p.streak >= 3 ? el('span', { class: 'pill warn', title: 'Correct answers in a row' }, icon('flame', 13), p.streak) : null,
    el('span', { class: 'sc', text: p.score.toLocaleString() }),
  )));
}

function podium(top) {
  const place = (p, n) => p ? el('div', { class: `place p${n}` },
    el('div', { class: 'who', text: p.name }),
    el('div', { class: 'pts', text: `${p.score.toLocaleString()} pts` }),
    el('div', { class: 'block', text: n })) : el('div', { class: 'place' });
  return top.length ? el('div', { class: 'podium' }, place(top[1], 2), place(top[0], 1), place(top[2], 3)) : null;
}

function qrBox(url, size) {
  const box = el('div', { class: 'qr' });
  try { box.append(qrCanvas(url, size)); } catch { box.hidden = true; }
  return box;
}

// ---------- host phase views ----------
function lobbyView(s) {
  const chips = el('div', { class: 'players-cloud' },
    s.players.length ? s.players.map((p) => el('span', { class: 'player-chip' + (p.connected ? '' : ' off') }, p.name,
      el('button', { title: `Remove ${p.name}`, 'aria-label': `Remove ${p.name}`, onclick: () => kick(p) }, icon('x', 14))))
      : el('p', { class: 'muted', text: 'Waiting for people to join.' }));
  return el('div', {},
    el('div', { class: 'lobby' },
      el('div', { class: 'card join-card' },
        el('div', { class: 'eyebrow', text: 'Join at' }),
        el('div', { class: 'join-url', text: shortUrl(s.joinUrl) }),
        el('div', { class: 'eyebrow', style: { marginTop: '18px' }, text: 'Or enter code' }),
        el('div', { class: 'big-code', text: s.code }),
        el('div', { class: 'row', style: { marginTop: '18px' } },
          el('button', { class: 'btn sm', onclick: () => copyText(s.joinUrl) }, icon('link', 14), 'Copy link'),
          navigator.share ? el('button', { class: 'btn sm', onclick: () => navigator.share({ title: s.title, text: `Join "${s.title}"`, url: s.joinUrl }).catch(() => {}) }, icon('share', 14), 'Share') : null,
          el('span', { class: 'grow' }),
          el('button', { class: 'btn sm', onclick: () => setPresenting(true) }, icon('monitor', 14), 'Present'),
        ),
        el('p', { class: 'small muted', style: { margin: '16px 0 0' }, text: 'This link works only for this session and stops working when you end it.' }),
      ),
      qrBox(s.joinUrl, 220),
    ),
    el('div', { class: 'lobby-count' },
      el('b', { text: s.playerCount }), el('span', { class: 'muted', text: s.playerCount === 1 ? 'participant' : 'participants' }),
      s.locked ? el('span', { class: 'pill warn' }, icon('lock', 12), 'Joining locked') : null),
    chips,
  );
}

function questionView(s) {
  const q = s.question;
  ring = q.timeLimit ? timerRing() : null;
  const isChoice = q.options.length > 0;
  return el('div', {},
    header(s),
    el('div', { class: 'q-meta' },
      ring ? ring.el : el('span', { class: 'pill' }, icon('clock', 13), 'No timer'),
      el('div', { class: 'stat' }, el('b', { id: 'answered', text: s.summary.answered }), el('span', { text: `of ${s.connectedCount} answered` }))),
    el('div', { class: 'q-display', text: q.text }),
    q.image ? el('img', { class: 'q-image', src: q.image, alt: '' }) : null,
    q.type === 'multi' ? el('p', { class: 'q-hint', text: `Select ${q.selectCount} answers` }) : null,
    isChoice ? answerTiles(q) : el('div', { class: 'card center' },
      el('p', { class: 'muted', style: { margin: 0 }, text: q.type === 'open' ? 'Participants are typing their responses.' : 'Participants are typing their answers.' }),
      el('div', { id: 'live-cloud' }, q.type === 'open' ? wordCloud(s.summary.responses) : null)),
  );
}

function revealView(s) {
  const q = s.question;
  const sum = s.summary;
  const scorable = q.points > 0;
  const main = q.options.length ? distribution(q, sum) : wordCloud(sum.responses, { markCorrect: q.type === 'short' });
  return el('div', {},
    header(s, scorable ? el('span', { class: 'pill good', text: `${sum.correctCount} of ${sum.answered} correct` }) : el('span', { class: 'pill', text: plural(sum.answered, 'response') })),
    el('div', { class: 'q-display', text: q.text }),
    main,
    q.options.length && q.type !== 'poll' ? el('div', { style: { marginTop: '18px' } }, answerTiles(q, { reveal: true })) : null,
    q.type === 'short' && q.accepted.length ? el('p', { class: 'center', style: { marginTop: '12px' } }, el('span', { class: 'muted', text: 'Accepted: ' }), el('b', { text: q.accepted.join(' · ') })) : null,
    q.explanation ? el('div', { class: 'explain' }, icon('bulb', 18), el('span', { text: q.explanation })) : null,
  );
}

function leaderboardView(s) {
  return el('div', {},
    header(s),
    el('h1', { class: 'center', style: { margin: '14px 0 22px' }, text: 'Leaderboard' }),
    leaderboardList(s.leaderboard),
  );
}

function endedView(s) {
  const top = s.leaderboard || [];
  return el('div', {},
    el('h1', { class: 'center', style: { marginTop: '14px', fontSize: '1.9rem' }, text: 'Final results' }),
    el('p', { class: 'center muted', text: `${s.title} · ${plural(s.playerCount, 'participant')}` }),
    podium(top),
    leaderboardList(top),
    el('p', { class: 'center small muted', style: { marginTop: '18px' }, text: 'The join link no longer works. These results are saved under Past results on your dashboard.' }),
  );
}

// ---------- presentation (projector) views ----------
// Only the question and its options are shown. No answer counts, no answer key before the reveal,
// no player controls. The correct answer appears only when the host reveals it, and only if the
// quiz allows participants to see answers.
function presentView(s) {
  ring = null;
  const top = el('div', { class: 'present-top' },
    el('span', { class: 'logo' }, logoMark(26), wordmark(appName)),
    s.phase !== 'lobby' && s.phase !== 'ended' ? el('span', { class: 'join-hint' },
      el('span', { text: `Join at ${shortUrl(s.joinUrl).replace(/\/join\/.*$/, '/join')}` }), el('span', { text: 'with code' }), el('b', { text: s.code })) : null,
  );
  let body;
  if (s.phase === 'lobby') {
    body = el('div', {},
      el('div', { class: 'lobby' },
        el('div', { class: 'join-card' },
          el('div', { class: 'present-title', style: { textAlign: 'left', marginBottom: '3vh' }, text: s.title }),
          el('div', { class: 'eyebrow', text: 'Join at' }),
          el('div', { class: 'join-url', text: shortUrl(s.joinUrl) }),
          el('div', { class: 'eyebrow', style: { marginTop: '3vh' }, text: 'Or go to the site and enter code' }),
          el('div', { class: 'big-code', text: s.code }),
        ),
        qrBox(s.joinUrl, 300),
      ),
      el('div', { class: 'lobby-count' }, el('b', { text: s.playerCount }), el('span', { class: 'muted', text: s.playerCount === 1 ? 'person joined' : 'people joined' })),
      el('div', { class: 'players-cloud' }, s.players.filter((p) => p.connected).slice(0, 80).map((p) => el('span', { class: 'player-chip', text: p.name }))),
    );
  } else if (s.phase === 'question' || s.phase === 'reveal') {
    const q = s.question;
    const reveal = s.phase === 'reveal';
    const showKey = reveal && (s.settings.showAnswersToPlayers || q.type === 'poll');
    if (!reveal && q.timeLimit) ring = timerRing();
    let main;
    if (q.options.length) {
      main = q.type === 'poll' && reveal
        ? distribution(q, s.summary)
        : answerTiles(q, { reveal: showKey });
    } else if (reveal && q.type === 'open') {
      main = wordCloud(s.summary.responses);
    } else if (reveal && q.type === 'short' && showKey && q.accepted.length) {
      main = el('div', { class: 'present-hidden-note' }, 'Answer: ', el('b', { style: { color: 'var(--good)' }, text: q.accepted.join(' / ') }));
    } else {
      main = el('p', { class: 'present-hidden-note', text: reveal ? 'Time is up.' : 'Type your answer on your phone.' });
    }
    body = el('div', {},
      el('div', { class: 'q-row' },
        el('div', { class: 'q-count', text: `Question ${s.index + 1} of ${s.total}` }),
        ring ? ring.el : null),
      el('div', { class: 'q-display', text: q.text }),
      q.image ? el('img', { class: 'q-image', src: q.image, alt: '' }) : null,
      q.type === 'multi' && !reveal ? el('p', { class: 'q-hint', text: `Select ${q.selectCount} answers` }) : null,
      main,
      reveal && showKey && q.explanation ? el('div', { class: 'explain', style: { maxWidth: '1500px', margin: '3vh auto 0', width: '100%', fontSize: '1.4vw' } }, icon('bulb', 22), el('span', { text: q.explanation })) : null,
    );
  } else if (s.phase === 'leaderboard') {
    body = el('div', {}, el('h1', { class: 'present-title', text: 'Leaderboard' }), leaderboardList(s.leaderboard, { streaks: false }));
  } else {
    const lb = s.leaderboard || [];
    body = el('div', {}, el('h1', { class: 'present-title', style: { marginBottom: '1vh' }, text: 'Final results' }), podium(lb), lb.length > 3 ? leaderboardList(lb, { streaks: false, from: 3, to: 8 }) : null);
  }
  return [top, el('div', { class: 'present-body' }, body)];
}

let idleTimer = null;
function presentControls(s) {
  return el('div', { class: 'present-controls', role: 'toolbar', 'aria-label': 'Presentation controls' },
    projectorWindow
      ? el('button', { class: 'btn sm', title: 'Close this window', onclick: () => window.close() }, icon('x', 15), 'Close')
      : el('button', { class: 'btn sm', title: 'Back to the host screen (Esc)', onclick: () => setPresenting(false) }, icon('shrink', 15), 'Exit'),
    el('button', { class: 'btn sm icon', title: 'Full screen (F)', 'aria-label': 'Full screen', onclick: toggleFullscreen }, icon('expand', 15)),
    s.phase === 'reveal' && !/Leaderboard|Finish/.test(nextLabel(s))
      ? el('button', { class: 'btn sm', onclick: () => emit('host:leaderboard') }, icon('trophy', 15), 'Leaderboard') : null,
    s.phase !== 'ended' ? el('button', { class: 'btn sm primary', onclick: next }, nextLabel(s), icon('arrow-right', 15)) : null,
  );
}

function wakeControls() {
  const bar = $('.present-controls');
  if (!bar) return;
  bar.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => $('.present-controls')?.classList.add('idle'), 2500);
}

function renderPresent(s) {
  let root = $('#present');
  if (!root) {
    root = el('div', { id: 'present', class: 'present', 'aria-live': 'polite' });
    document.body.append(root);
  }
  const key = `${s.phase}:${s.index}`;
  const changed = key !== presentKey;
  if (changed) {
    presentKey = key;
    swap(root, ...presentView(s));
  } else if (s.phase === 'lobby' || s.phase === 'ended') {
    root.replaceChildren(...presentView(s)); // new players joining
  }
  // While a question is open nothing on the projector changes as answers come in
  // (the running timer keeps its element), so the screen gives nothing away.
  if (changed || s.phase === 'lobby' || !$('.present-controls')) {
    const old = $('.present-controls');
    const wasIdle = old?.classList.contains('idle');
    old?.remove();
    const bar = presentControls(s);
    if (wasIdle) bar.classList.add('idle');
    document.body.append(bar);
    if (!old) wakeControls(); // first time: show briefly, then fade out
  }
}

function setPresenting(on) {
  if (projectorWindow) return;
  presenting = on;
  document.body.classList.toggle('presenting', on);
  if (on) {
    presentKey = '';
    drawerOpen = false;
    renderDrawer();
    if (state) render(state);
    wakeControls();
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    $('#present')?.remove();
    $('.present-controls')?.remove();
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    renderedKey = '';
    if (state) render(state);
  }
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  else document.documentElement.requestFullscreen?.().catch(() => toast('Full screen is not available here.', 'bad'));
}

function openProjectorWindow() {
  const w = window.open(`/present/${code}`, `present-${code}`, 'popup,width=1280,height=720');
  if (!w) toast('Your browser blocked the new window. Allow pop-ups for this site, or use Present on this screen.', 'bad');
  else toast('Drag the new window to the projector and press F for full screen.');
}

// ---------- controls ----------
function nextLabel(s) {
  const last = s.index >= s.total - 1;
  switch (s.phase) {
    case 'lobby': return 'Start';
    case 'question': return 'Reveal answer';
    case 'reveal':
      if (last) return 'Finish';
      return s.settings.showLeaderboard && s.question.points > 0 ? 'Leaderboard' : 'Next question';
    case 'leaderboard': return last ? 'Finish' : 'Next question';
    default: return '';
  }
}

async function next() {
  if (!state || state.phase === 'ended') return;
  if (state.phase === 'lobby' && !state.playerCount) {
    if (!(await confirmDialog('Nobody has joined yet. Start anyway?', { okText: 'Start' }))) return;
  }
  emit('host:next');
}

async function kick(p) {
  if (await confirmDialog(`Remove ${p.name} from this session?`, { okText: 'Remove', danger: true })) emit('host:kick', { playerId: p.id });
}

function renderControls(s) {
  const c = $('#controls');
  const parts = [];
  if (s.phase === 'ended') {
    parts.push(
      el('a', { class: 'btn primary', href: `/api/sessions/${s.code}/results.csv` }, icon('download', 15), 'Download results'),
      el('button', { class: 'btn', onclick: () => setPresenting(true) }, icon('monitor', 15), 'Present'),
      el('span', { class: 'grow' }),
      el('a', { class: 'btn ghost', href: '/dashboard', text: 'Back to quizzes' }),
      el('button', {
        class: 'btn danger', text: 'Close session', onclick: async () => {
          if (await confirmDialog('Close this session now? The final standings stay saved under Past results on your dashboard.', { okText: 'Close', danger: true })) {
            await emit('host:close');
            location.href = '/dashboard';
          }
        },
      }),
    );
  } else {
    parts.push(
      el('div', { class: 'stat', title: `${s.connectedCount} connected now` }, el('b', { text: s.playerCount }), el('span', { text: s.playerCount === 1 ? 'player' : 'players' })),
      el('label', { class: 'check small', style: { marginLeft: '6px', padding: 0, alignItems: 'center' } },
        el('input', { type: 'checkbox', checked: s.locked, style: { marginTop: 0 }, onchange: (e) => emit('host:lock', { locked: e.target.checked }) }),
        el('span', { text: 'Lock joining' })),
      el('span', { class: 'sep' }),
      el('button', { class: 'btn sm', title: 'Show the presentation view on this screen (P)', onclick: () => setPresenting(true) }, icon('monitor', 14), 'Present'),
      el('button', { class: 'btn sm ghost', title: 'Open the presentation view in a separate window for a second screen or projector', onclick: openProjectorWindow }, icon('external', 14), 'Projector window'),
      s.phase !== 'lobby' && s.nextTitle && (s.phase === 'reveal' || s.phase === 'leaderboard') ? el('span', { class: 'up-next', text: `Up next: ${s.nextTitle}` }) : null,
      el('span', { class: 'grow' }),
      s.phase !== 'lobby' ? el('button', { class: 'btn sm ghost', 'aria-pressed': String(drawerOpen), title: 'Live standings, only on your screen', onclick: toggleDrawer }, icon('trophy', 14), 'Standings') : null,
      s.phase === 'reveal' && !/Leaderboard|Finish/.test(nextLabel(s))
        ? el('button', { class: 'btn sm ghost', title: 'Show the leaderboard on every screen', onclick: () => emit('host:leaderboard') }, 'Show leaderboard') : null,
      s.phase === 'question' && s.question.timeLimit ? el('button', { class: 'btn sm ghost', onclick: () => emit('host:restartTimer') }, icon('refresh', 14), 'Restart timer') : null,
      el('button', {
        class: 'btn sm ghost danger', onclick: async () => {
          if (await confirmDialog('End the session now and show final results? Participants will no longer be able to answer.', { okText: 'End session', danger: true })) emit('host:end');
        },
      }, icon('stop', 14), 'End'),
      el('button', { class: 'btn primary lg', id: 'next-btn', title: 'Space or → also works', onclick: next }, nextLabel(s), icon('arrow-right', 16)),
    );
  }
  c.replaceChildren(...parts.filter(Boolean));
}

// ---------- live standings drawer (host only) ----------
let drawerOpen = false;

function toggleDrawer() {
  drawerOpen = !drawerOpen;
  renderDrawer();
  if (state) renderControls(state);
}

function renderDrawer() {
  let drawer = $('#lb-drawer');
  if (!drawerOpen || !state || presenting) {
    if (drawer && !drawer.classList.contains('leaving')) { drawer.classList.add('leaving'); setTimeout(() => drawer.remove(), 200); }
    return;
  }
  if (drawer?.classList.contains('leaving')) { drawer.remove(); drawer = null; }
  if (!drawer) { drawer = el('aside', { id: 'lb-drawer', class: 'lb-drawer', 'aria-label': 'Live standings' }); document.body.append(drawer); }
  const answering = state.phase === 'question';
  drawer.replaceChildren(
    el('div', { class: 'row spread', style: { marginBottom: '4px' } },
      el('h2', { style: { margin: 0, fontSize: '1rem' }, text: 'Live standings' }),
      el('button', { class: 'btn ghost icon sm', 'aria-label': 'Close standings', onclick: toggleDrawer }, icon('x', 16))),
    el('p', { class: 'small muted', style: { marginTop: 0 }, text: `${plural(state.playerCount, 'player')} · visible only to you` }),
    state.players.length ? el('ol', { class: 'lb-mini' }, rankRows(state.players).map((p) => el('li', { class: p.connected ? '' : 'off', title: p.connected ? '' : 'Disconnected' },
      el('span', { class: 'rk', text: p.rank }),
      el('span', { class: 'nm', text: p.name }),
      answering && p.answered ? el('span', { title: 'Answered' }, icon('check', 14)) : null,
      el('span', { class: 'sc', text: p.score.toLocaleString() })))) : el('p', { class: 'muted', text: 'No players yet.' }),
  );
}

// ---------- render ----------
function render(s) {
  state = s;
  clock.sync(s.serverNow);
  setTheme(s.theme);
  document.title = `${projectorWindow ? 'Presenting' : s.code} · ${s.title}`;

  if (presenting) {
    renderPresent(s);
    startTick();
    return;
  }
  // Bottom ad only between rounds (lobby / final results), never while a question is on screen.
  $('#ad-wrap').hidden = !(s.phase === 'lobby' || s.phase === 'ended');

  const key = `${s.phase}:${s.index}`;
  const stage = $('#stage');
  if (key !== renderedKey || s.phase === 'lobby' || s.phase === 'ended') {
    let view;
    if (s.phase === 'lobby') view = lobbyView(s);
    else if (s.phase === 'question') view = questionView(s);
    else if (s.phase === 'reveal') view = revealView(s);
    else if (s.phase === 'leaderboard') view = leaderboardView(s);
    else view = endedView(s);
    if (key !== renderedKey) swap(stage, view); else stage.replaceChildren(view);
    renderedKey = key;
  } else if (s.phase === 'question') {
    // light update while answers come in
    const a = $('#answered');
    if (a) { a.textContent = s.summary.answered; a.nextElementSibling.textContent = `of ${s.connectedCount} answered`; }
    if (s.question.type === 'open') $('#live-cloud')?.replaceChildren(wordCloud(s.summary.responses));
  }
  renderControls(s);
  renderDrawer();
  startTick();
}

function startTick() {
  clearInterval(tick);
  if (!state || state.phase !== 'question' || !ring || !state.questionEnd) return;
  const total = state.question.timeLimit * 1000;
  const update = () => ring.set(state.questionEnd - clock.now(), total);
  update();
  tick = setInterval(update, 200);
}

// ---------- socket ----------
socket.on('connect', async () => {
  $('#conn').hidden = true;
  const res = await new Promise((r) => socket.emit('host:join', { code }, r));
  if (res?.error) {
    $('#present')?.remove();
    $('.present-controls')?.remove();
    document.body.classList.remove('presenting');
    $('#stage').replaceChildren(el('div', { class: 'card empty' },
      el('div', { class: 'big' }, icon('search', 22)),
      el('h2', { text: res.error }),
      el('a', { class: 'btn primary', href: '/dashboard', text: 'Back to quizzes' })));
    $('#controls').replaceChildren();
  }
});
socket.on('disconnect', () => { $('#conn').hidden = false; });
socket.on('host:state', render);

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, .modal') || e.ctrlKey || e.metaKey || e.altKey) return;
  // presentation clickers send PageDown / PageUp / arrow keys
  if ([' ', 'ArrowRight', 'Enter', 'PageDown'].includes(e.key) && state && state.phase !== 'ended') {
    e.preventDefault();
    next();
  } else if (e.key === 'f' || e.key === 'F') {
    if (presenting) toggleFullscreen();
  } else if ((e.key === 'p' || e.key === 'P') && !projectorWindow) {
    setPresenting(!presenting);
  } else if (e.key === 'Escape' && presenting && !projectorWindow && !document.fullscreenElement) {
    setPresenting(false);
  }
});
document.addEventListener('mousemove', () => { if (presenting) wakeControls(); });
// Leaving full screen with Esc ends presenting on this screen too
let wasFullscreen = false;
document.addEventListener('fullscreenchange', () => {
  if (wasFullscreen && !document.fullscreenElement && presenting && !projectorWindow) setPresenting(false);
  wasFullscreen = !!document.fullscreenElement;
});

(async () => {
  const cfg = await getConfig();
  appName = cfg.appName;
  if (projectorWindow) {
    document.body.classList.add('presenting');
    document.title = document.title.replace('{app}', cfg.appName);
    return;
  }
  const user = await getMe();
  if (!user) { location.href = '/?next=' + encodeURIComponent(location.pathname); return; }
  await renderHeader({ user });
  mountAds();
})().catch((err) => toast(err.message, 'bad'));
