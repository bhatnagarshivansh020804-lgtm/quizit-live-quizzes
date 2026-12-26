import {
  getMe, renderHeader, mountAds, toast, el, $, confirmDialog, copyText, qrCanvas,
  makeClock, setTheme, icon, logoMark, wordmark, getConfig,
} from './common.js';
import {
  slide, questionTimer, questionCard, optionList, wordCloud, typedAnswers, acceptedAnswer, explanation,
  steps, board, podium, withRanks, nameChips, plural,
} from './quiz-ui.js';

// Two pages use this script:
//   /host/:code     the host's control screen (can also switch to presenting on this screen)
//   /present/:code  a clean projector window that shows only what the audience should see
const [, pageKind, rawCode] = location.pathname.split('/');
const code = (rawCode || '').toUpperCase();
const projectorWindow = pageKind === 'present';

const clock = makeClock();
const socket = window.io({ transports: ['websocket', 'polling'] });

let state = null;
let current = null;     // the screen being shown on the host page, updated in place
let currentKey = '';
let currentIndex = -1;
let presenting = projectorWindow; // presentation view on this screen
let shown = null;       // the same for the projector view
let shownKey = '';
let shownIndex = -1;
let appName = 'Quiz!t';

function emit(event, data = {}) {
  return new Promise((resolve) => {
    socket.timeout(8000).emit(event, data, (err, res) => {
      const error = err ? 'No answer from the server. Check your connection.' : res?.error;
      if (error) toast(error, 'bad');
      resolve(error ? { error } : res);
    });
  });
}

const shortUrl = (url) => url.replace(/^https?:\/\//, '');
const lookingBack = (s) => s.index < s.reached;
const canGoBack = (s) => (s.phase === 'reveal' && s.index > 0) || s.phase === 'leaderboard';

// ---------- host screens ----------
// Each screen is { el, update(state) }: built once, then changed in place.
function lobbyScreen(s) {
  const count = el('b');
  const unit = el('span', { class: 'muted' });
  const locked = el('span', { class: 'pill warn' }, icon('lock', 12), 'Joining locked');
  const names = nameChips((p) => el('span', { class: 'player-chip' }, p.name,
    el('button', { title: `Remove ${p.name}`, 'aria-label': `Remove ${p.name}`, onclick: () => kick(p) }, icon('x', 14))));
  const url = el('div', { class: 'join-url', text: shortUrl(s.joinUrl) });
  const qr = el('div', {}, qrBox(s.joinUrl, 220));
  let shownUrl = s.joinUrl;
  return {
    el: el('div', {},
      el('div', { class: 'lobby' },
        el('div', { class: 'card join-card' },
          el('div', { class: 'eyebrow', text: 'Join at' }), url,
          el('div', { class: 'eyebrow', style: { marginTop: '18px' }, text: 'Or enter code' }),
          el('div', { class: 'big-code', text: s.code }),
          el('div', { class: 'row', style: { marginTop: '18px' } },
            el('button', { class: 'btn sm', onclick: () => copyText(state.joinUrl) }, icon('link', 14), 'Copy link'),
            navigator.share ? el('button', { class: 'btn sm', onclick: () => navigator.share({ title: s.title, text: `Join "${s.title}"`, url: state.joinUrl }).catch(() => {}) }, icon('share', 14), 'Share') : null,
            el('span', { class: 'grow' }),
            el('button', { class: 'btn sm', onclick: () => setPresenting(true) }, icon('monitor', 14), 'Present')),
          el('p', { class: 'small muted', style: { margin: '16px 0 0' }, text: 'This link works only for this session and stops working when you end it.' })),
        qr),
      el('div', { class: 'lobby-count' }, count, unit, locked),
      names.el),
    update(n) {
      count.textContent = n.playerCount;
      unit.textContent = n.playerCount === 1 ? 'participant' : 'participants';
      locked.hidden = !n.locked;
      names.update(n.players);
      if (n.joinUrl !== shownUrl) { shownUrl = n.joinUrl; url.textContent = shortUrl(n.joinUrl); qr.replaceChildren(qrBox(n.joinUrl, 220)); }
    },
  };
}

// One question, from opening to results
function questionScreen(s) {
  const q = s.question;
  const timer = q.timeLimit && s.phase === 'question' ? questionTimer(() => clock.now()) : null;
  const tag = el('span', { class: 'qcard-tag', hidden: true });
  const options = q.options.length ? optionList(q) : null;
  const typed = el('div', { class: 'typed-area' });
  const extra = el('div', { class: 'quiz-foot' });
  const meterText = el('span', {}, el('b'), el('span'));
  const meterFill = el('i');
  const meter = el('div', { class: 'meter' }, meterText, el('div', { class: 'meter-track' }, meterFill));
  let revealed = false;
  return {
    el: el('div', {}, questionCard(q, { timer, tag }), options ? options.el : typed, meter, extra),
    update(n) {
      const sum = n.summary;
      const open = n.phase === 'question';
      const out = open ? Math.max(n.connectedCount, sum.answered) : n.playerCount;
      meterText.firstChild.textContent = sum.answered;
      meterText.lastChild.textContent = ` of ${plural(out, open ? 'person' : 'player').replace('persons', 'people')} answered`;
      meterFill.style.transform = `scaleX(${out ? Math.min(1, sum.answered / out) : 0})`;
      if (open) {
        if (timer) { if (n.questionEnd) timer.start(n.questionEnd, q.timeLimit * 1000); else timer.stop(); }
        if (q.type === 'open') typed.replaceChildren(sum.responses?.length ? wordCloud(sum.responses) : el('p', { class: 'typing', text: 'Participants are typing their responses.' }));
        else if (!options && !typed.firstChild) typed.append(el('p', { class: 'typing', text: 'Participants are typing their answers.' }));
        return;
      }
      if (revealed) return;
      revealed = true;
      timer?.stop();
      const scored = q.points > 0;
      tag.hidden = false;
      tag.textContent = scored ? `${sum.correctCount} of ${sum.answered} correct` : 'No points';
      options?.update({ key: q.type === 'poll' ? null : q.correct, counts: sum.counts, showCounts: true, locked: true });
      if (!options) typed.replaceChildren(q.type === 'open' ? wordCloud(sum.responses) : typedAnswers(sum.responses));
      extra.replaceChildren(...[
        q.type === 'short' && q.accepted.length ? acceptedAnswer(q.accepted) : null,
        q.explanation ? explanation(q.explanation) : null].filter(Boolean));
    },
  };
}

const still = (node) => ({ el: node, update() {} });

function leaderboardScreen(s) {
  return still(el('div', {}, el('h1', { class: 'stage-title', text: 'Leaderboard' }), board(s.leaderboard, { move: !lookingBack(s) })));
}

function endedScreen(s) {
  const top = s.leaderboard || [];
  return still(el('div', {},
    el('h1', { class: 'stage-title', text: 'Final results' }),
    el('p', { class: 'center muted', text: `${s.title} · ${plural(s.playerCount, 'participant')}` }),
    podium(top),
    board(top),
    el('p', { class: 'center small muted', style: { marginTop: '18px' }, text: 'The join link no longer works. These results are saved under Past results on your dashboard.' })));
}

function qrBox(url, size) {
  const box = el('div', { class: 'qr' });
  try { box.append(qrCanvas(url, size)); } catch { box.hidden = true; }
  return box;
}

// ---------- presentation (projector) views ----------
// Only the question and its options are shown. No answer counts, no answer key before the reveal,
// no player controls. The correct answer appears only when the host reveals it, and only if the
// quiz allows participants to see answers.
function presentLobby(s) {
  const count = el('b');
  const unit = el('span', { class: 'muted' });
  const names = nameChips((p) => el('span', { class: 'player-chip', text: p.name }));
  return {
    el: el('div', {},
      el('div', { class: 'lobby' },
        el('div', { class: 'join-card' },
          el('div', { class: 'present-title', style: { textAlign: 'left', marginBottom: '3vh' }, text: s.title }),
          el('div', { class: 'eyebrow', text: 'Join at' }),
          el('div', { class: 'join-url', text: shortUrl(s.joinUrl) }),
          el('div', { class: 'eyebrow', style: { marginTop: '3vh' }, text: 'Or go to the site and enter code' }),
          el('div', { class: 'big-code', text: s.code })),
        qrBox(s.joinUrl, 300)),
      el('div', { class: 'lobby-count' }, count, unit),
      names.el),
    update(n) {
      count.textContent = n.playerCount;
      unit.textContent = n.playerCount === 1 ? 'person joined' : 'people joined';
      names.update(n.players.filter((p) => p.connected).slice(0, 80));
    },
  };
}

function presentQuestion(s) {
  const q = s.question;
  const timer = q.timeLimit && s.phase === 'question' ? questionTimer(() => clock.now()) : null;
  const options = q.options.length ? optionList(q) : null;
  const typed = el('p', { class: 'present-hidden-note', text: 'Type your answer on your phone.' });
  const extra = el('div', { class: 'quiz-foot' });
  let revealed = false;
  return {
    el: el('div', {}, questionCard(q, { timer }), options ? options.el : typed, extra),
    update(n) {
      // While a question is open nothing here changes as answers come in, so the screen gives nothing away.
      if (n.phase === 'question') {
        if (timer) { if (n.questionEnd) timer.start(n.questionEnd, q.timeLimit * 1000); else timer.stop(); }
        return;
      }
      if (revealed) return;
      revealed = true;
      timer?.stop();
      const showKey = n.settings.showAnswersToPlayers;
      options?.update(q.type === 'poll' ? { counts: n.summary.counts, locked: true } : { key: showKey ? q.correct : null, locked: true });
      if (q.type === 'open') typed.replaceWith(wordCloud(n.summary.responses));
      else if (!options) typed.textContent = 'Time is up.';
      extra.replaceChildren(...[
        q.type === 'short' && showKey && q.accepted.length ? acceptedAnswer(q.accepted) : null,
        showKey && q.explanation ? explanation(q.explanation) : null].filter(Boolean));
    },
  };
}

function presentScreen(s) {
  if (s.phase === 'lobby') return presentLobby(s);
  if (s.phase === 'question' || s.phase === 'reveal') return presentQuestion(s);
  if (s.phase === 'leaderboard') return still(el('div', {}, el('h1', { class: 'present-title', text: 'Leaderboard' }), board(s.leaderboard, { streaks: false, move: !lookingBack(s), to: 8 })));
  const lb = s.leaderboard || [];
  return still(el('div', {}, el('h1', { class: 'present-title', style: { marginBottom: '1vh' }, text: 'Final results' }), podium(lb), lb.length > 3 ? board(lb, { streaks: false, from: 3, to: 8 }) : null));
}

let idleTimer = null;
function presentControls(s) {
  return el('div', { class: 'present-controls', role: 'toolbar', 'aria-label': 'Presentation controls' },
    projectorWindow
      ? el('button', { class: 'btn sm', title: 'Close this window', onclick: () => window.close() }, icon('x', 15), 'Close')
      : el('button', { class: 'btn sm', title: 'Back to the host screen (Esc)', onclick: () => setPresenting(false) }, icon('shrink', 15), 'Exit'),
    el('button', { class: 'btn sm icon', title: 'Full screen (F)', 'aria-label': 'Full screen', onclick: toggleFullscreen }, icon('expand', 15)),
    canGoBack(s) ? el('button', { class: 'btn sm', title: 'Previous question (←)', onclick: previous }, icon('arrow-left', 15), 'Previous') : null,
    s.phase === 'reveal' && !lookingBack(s) && !/Leaderboard|Finish/.test(nextLabel(s))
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
    root = el('div', { id: 'present', class: 'present', 'aria-live': 'polite' },
      el('div', { class: 'present-top' }, el('span', { class: 'logo' }, logoMark(26), wordmark(appName)), el('span', { class: 'join-hint' })),
      el('div', { class: 'present-body' }, el('div', { class: 'quiz quiz-present' })));
    document.body.append(root);
    shownKey = '';
  }
  const inQuiz = s.phase !== 'lobby' && s.phase !== 'ended';
  const hint = $('.join-hint', root);
  hint.hidden = !inQuiz;
  if (inQuiz && !hint.firstChild) {
    hint.append(el('span', { text: `Join at ${shortUrl(s.joinUrl).replace(/\/join\/.*$/, '/join')}` }), el('span', { text: 'with code' }), el('b', { text: s.code }));
  }
  const key = screenKey(s);
  if (key !== shownKey) {
    shown = presentScreen(s);
    slide($('.quiz-present', root), shown.el, place(s) < shownIndex ? -1 : 1);
    shownKey = key;
    shownIndex = place(s);
  }
  shown.update(s);
  fitPresent();

  const controlsKey = `${s.phase}:${s.index}:${s.playerCount > 0}`;
  const old = $('.present-controls');
  if (!old || old.dataset.key !== controlsKey) {
    const wasIdle = old?.classList.contains('idle');
    old?.remove();
    const bar = presentControls(s);
    bar.dataset.key = controlsKey;
    if (wasIdle) bar.classList.add('idle');
    document.body.append(bar);
    if (!old) wakeControls(); // first time: show briefly, then fade out
  }
}

// A long question is made smaller until all of it is on the screen
function fitPresent() {
  const body = $('.present-body');
  const quiz = $('.quiz-present');
  if (!body || !shown) return;
  const css = getComputedStyle(body);
  const room = body.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
  for (let fit = 1; fit > 0.4; fit -= 0.06) {
    quiz.style.setProperty('--fit', fit.toFixed(2));
    if (shown.el.offsetHeight <= room) return;
  }
}
window.addEventListener('resize', fitPresent);
document.addEventListener('load', (e) => { if (e.target.matches?.('.present img')) fitPresent(); }, true);

// A question keeps one screen from opening to results; everything else is a screen of its own.
const screenKey = (s) => (s.phase === 'question' || s.phase === 'reveal' ? `q${s.index}` : `${s.phase}${s.index}`);
// where a screen sits in the running order, to know which way to slide
const place = (s) => s.index + (s.phase === 'leaderboard' ? 0.5 : s.phase === 'ended' ? 1000 : 0);

function setPresenting(on) {
  if (projectorWindow) return;
  presenting = on;
  document.body.classList.toggle('presenting', on);
  if (on) {
    shownKey = '';
    drawerOpen = false;
    renderDrawer();
    if (state) render(state);
    wakeControls();
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    $('#present')?.remove();
    $('.present-controls')?.remove();
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    currentKey = '';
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
  if (lookingBack(s) && (s.phase === 'reveal' || s.phase === 'leaderboard')) return 'Next';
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
  // tells the server what was on screen, so a click that lands just as the timer ends isn't used twice
  emit('host:next', { from: { phase: state.phase, index: state.index } });
}

function previous() {
  if (state && canGoBack(state)) emit('host:previous');
}

function goToQuestion(index) {
  if (state && (index !== state.index || state.phase === 'leaderboard')) emit('host:goto', { index });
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
      el('span', { class: 'grow' }),
      s.phase !== 'lobby' ? el('button', { class: 'btn sm ghost', 'aria-pressed': String(drawerOpen), title: 'Live standings, only on your screen', onclick: toggleDrawer }, icon('trophy', 14), 'Standings') : null,
      s.phase === 'reveal' && !lookingBack(s) && !/Leaderboard|Finish/.test(nextLabel(s))
        ? el('button', { class: 'btn sm ghost', title: 'Show the leaderboard on every screen', onclick: () => emit('host:leaderboard') }, 'Show leaderboard') : null,
      s.phase === 'question' && s.question.timeLimit ? el('button', { class: 'btn sm ghost', onclick: () => emit('host:restartTimer') }, icon('refresh', 14), 'Restart timer') : null,
      el('button', {
        class: 'btn sm ghost danger', onclick: async () => {
          if (await confirmDialog('End the session now and show final results? Participants will no longer be able to answer.', { okText: 'End session', danger: true })) emit('host:end');
        },
      }, icon('stop', 14), 'End'),
      lookingBack(s) ? el('button', { class: 'btn sm', onclick: () => goToQuestion(s.reached) }, `Back to question ${s.reached + 1}`) : null,
      s.phase !== 'lobby' ? el('button', {
        class: 'btn lg', disabled: !canGoBack(s), onclick: previous,
        title: s.phase === 'question' ? 'Reveal the answer first, then you can go back' : '← also works',
      }, icon('arrow-left', 16), 'Previous') : null,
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
    state.players.length ? el('ol', { class: 'lb-mini' }, withRanks(state.players).map((p) => el('li', { class: p.connected ? '' : 'off', title: p.connected ? '' : 'Disconnected' },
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
    return;
  }
  // Bottom ad only between rounds (lobby / final results), never while a question is on screen.
  $('#ad-wrap').hidden = !(s.phase === 'lobby' || s.phase === 'ended');

  const stage = $('#stage');
  if (!$('.quiz-host', stage)) {
    stage.replaceChildren(el('div', { class: 'quiz quiz-host' }, hostTop.el, el('div', { class: 'quiz-stage' })));
    currentKey = '';
  }
  hostTop.update(s);
  const key = screenKey(s);
  if (key !== currentKey) {
    if (s.phase === 'lobby') current = lobbyScreen(s);
    else if (s.phase === 'question' || s.phase === 'reveal') current = questionScreen(s);
    else if (s.phase === 'leaderboard') current = leaderboardScreen(s);
    else current = endedScreen(s);
    slide($('.quiz-stage', stage), current.el, place(s) < currentIndex ? -1 : 1);
    currentKey = key;
    currentIndex = place(s);
    if (window.scrollY > 60) window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  current.update(s);
  renderControls(s);
  renderDrawer();
}

// title, join code and progress above every question
const hostTop = (() => {
  const title = el('span', { class: 'title grow' });
  const back = el('span', { class: 'pill warn', text: 'Looking back' });
  const joinCode = el('span', { class: 'pill' });
  const progress = steps(goToQuestion);
  const root = el('div', { class: 'live-top' }, title, back, joinCode, progress.el);
  return {
    el: root,
    update(s) {
      root.hidden = s.phase === 'lobby' || s.phase === 'ended';
      title.textContent = s.title;
      back.hidden = !lookingBack(s);
      joinCode.textContent = `Code ${s.code}`;
      progress.update({ total: s.total, current: s.index, done: s.phase === 'question' ? s.reached : s.reached + 1, canPick: s.phase === 'reveal' || s.phase === 'leaderboard' });
    },
  };
})();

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
  if ([' ', 'Enter'].includes(e.key) && e.target.closest('button, a')) return; // a button reached with Tab does its own job
  // presentation clickers send PageDown / PageUp / arrow keys
  if ([' ', 'ArrowRight', 'Enter', 'PageDown'].includes(e.key) && state && state.phase !== 'ended') {
    e.preventDefault();
    if (!e.repeat) next(); // holding the key down must not race through the quiz
  } else if (['ArrowLeft', 'PageUp'].includes(e.key)) {
    e.preventDefault();
    if (!e.repeat) previous();
  } else if (e.key === 'f' || e.key === 'F') {
    if (presenting) toggleFullscreen();
  } else if ((e.key === 'p' || e.key === 'P') && !projectorWindow) {
    setPresenting(!presenting);
  } else if (e.key === 'Escape' && presenting && !projectorWindow && !document.fullscreenElement) {
    setPresenting(false);
  }
});
// after a mouse click the keys go back to controlling the quiz
document.addEventListener('click', (e) => { if (e.detail) e.target.closest?.('button')?.blur(); });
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
