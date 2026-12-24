import { api, getConfig, mountAds, toast, el, $, makeClock, timerRing, setTheme, LETTERS, icon, logoMark, wordmark, swap } from './common.js';

const pathCode = (location.pathname.match(/^\/join\/([A-Za-z0-9]{4,8})/) || [])[1];
const code = pathCode ? pathCode.toUpperCase() : '';
const tokenKey = `ql_player_${code}`;
const clock = makeClock();

let socket = null;
let state = null;
let joined = false;
let ring = null;
let tick = null;
let renderedKey = '';
let lastScreen = '';
let pendingMulti = new Set();
let lastQuestion = -2;
let showLb = false;
let sending = false;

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
  socket.on('disconnect', () => { if (joined) $('#conn').hidden = false; });
  socket.on('state', render);
  socket.on('kicked', () => { joined = false; forget(); deadEnd('You were removed', 'The host removed you from this session.'); });
  socket.on('closed', () => { joined = false; forget(); deadEnd('Session closed', 'The host has closed this session. Thanks for playing!'); });
}

function join({ name, token, silent }) {
  return new Promise((resolve) => {
    socket.emit('player:join', { code, name, token }, (res) => {
      if (res?.error) {
        if (token) { forget(); joined = false; if (!silent || !state) start(); resolve(false); return; }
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
function bar(s) {
  return el('div', { class: 'play-bar' },
    el('span', { class: 'avatar', text: s.me.name.slice(0, 1).toUpperCase() }),
    el('span', { class: 'nm', text: s.me.name }),
    s.me.streak >= 2 ? el('span', { class: 'pill warn', title: 'Correct answers in a row' }, icon('flame', 13), s.me.streak) : null,
    el('span', { class: 'sc', text: `${s.me.score.toLocaleString()} pts` }),
  );
}

function waiting(title, sub) {
  return el('div', { class: 'card waiting' }, el('span', { class: 'wordmark spin waiting-mark', 'aria-hidden': 'true' }, el('span', { text: 'Quiz' }), el('span', { class: 'bang' }), el('span', { text: 't' })), el('h2', { text: title }), sub ? el('p', { class: 'muted small', style: { margin: 0 }, text: sub }) : null);
}

function send(value) {
  if (sending || !state?.question) return;
  sending = true;
  socket.emit('player:answer', { index: state.question.index, value }, (res) => {
    sending = false;
    if (res?.error) toast(res.error, 'bad');
  });
}

function choiceGrid(q, myAnswer, result) {
  const mine = myAnswer ? [].concat(myAnswer.value) : [];
  const locked = !!myAnswer || !!result;
  const multi = q.type === 'multi';
  const grid = el('div', { class: 'answer-grid' });
  q.options.forEach((opt, i) => {
    const isMine = mine.includes(i) || (!locked && multi && pendingMulti.has(i));
    let cls = `answer opt-bg-${i}`;
    if (isMine) cls += ' selected';
    if (locked && !isMine && !result) cls += ' dim';
    if (result?.correct !== undefined && Array.isArray(result.correct)) {
      if (result.correct.includes(i)) cls += ' is-correct';
      else if (!isMine) cls += ' dim';
    }
    grid.append(el('button', {
      class: cls, disabled: locked,
      onclick: () => {
        if (multi) {
          if (pendingMulti.has(i)) pendingMulti.delete(i); else pendingMulti.add(i);
          renderedKey = ''; render(state);
        } else {
          send(i);
        }
      },
    },
      el('span', { class: 'shape', text: LETTERS[i] }),
      el('span', { text: opt }),
      result && Array.isArray(result.correct) && result.correct.includes(i) ? el('span', { class: 'mark' }, icon('check')) : isMine && locked ? el('span', { class: 'mark small', text: 'Your answer' }) : null,
    ));
  });
  return grid;
}

function questionScreen(s) {
  const q = s.question;
  ring = q.timeLimit ? timerRing() : null;
  const answered = !!s.myAnswer;
  let input;
  if (q.options.length) {
    input = el('div', {},
      choiceGrid(q, s.myAnswer, null),
      q.type === 'multi' && !answered ? el('button', {
        class: 'btn primary lg', style: { width: '100%', marginTop: '14px' },
        text: pendingMulti.size ? `Submit ${pendingMulti.size} answer${pendingMulti.size > 1 ? 's' : ''}` : `Select ${q.selectCount > 1 ? q.selectCount + ' answers' : 'answers'}`,
        disabled: !pendingMulti.size,
        onclick: () => send([...pendingMulti]),
      }) : null,
    );
  } else if (!answered) {
    const box = el('input', { class: 'input', maxlength: q.type === 'open' ? 200 : 100, placeholder: q.type === 'open' ? 'Type your response…' : 'Type your answer…', autocomplete: 'off', 'aria-label': 'Your answer' });
    input = el('form', { class: 'text-answer', onsubmit: (e) => { e.preventDefault(); if (box.value.trim()) send(box.value.trim()); } },
      box, el('button', { class: 'btn primary', type: 'submit', text: 'Send' }));
    setTimeout(() => box.focus(), 50);
  } else {
    input = el('div', { class: 'card center' }, el('span', { class: 'muted', text: 'Your answer: ' }), el('b', { text: s.myAnswer.value }));
  }
  return el('div', {},
    bar(s),
    el('div', { class: 'q-meta' },
      el('span', { class: 'eyebrow', text: `Question ${q.index + 1} of ${q.total}` }),
      ring ? ring.el : null,
    ),
    el('div', { class: 'q-display', style: { fontSize: 'clamp(1.2rem, 5vw, 1.75rem)', marginTop: '6px' }, text: q.text }),
    q.image ? el('img', { class: 'q-image', src: q.image, alt: '' }) : null,
    q.type === 'multi' && !answered ? el('p', { class: 'q-hint', text: `Choose ${q.selectCount > 1 ? q.selectCount : 'all correct'} answers, then submit` }) : null,
    input,
    answered ? el('div', { class: 'card locked-in view-enter' },
      icon('check', 20), el('div', {}, el('b', { text: 'Answer sent' }), el('div', { class: 'muted small', text: 'Waiting for the others' }))) : null,
  );
}

function revealScreen(s) {
  const q = s.question;
  const r = s.result;
  let card;
  if (!r.scorable) {
    card = el('div', { class: 'result-card neutral' }, el('div', { class: 'big' }, icon(r.answered ? 'check' : 'hourglass')),
      el('h2', { text: r.answered ? 'Response received' : 'You didn\'t answer this one' }));
  } else if (!r.answered) {
    card = el('div', { class: 'result-card bad' }, el('div', { class: 'big' }, icon('hourglass')), el('h2', { text: 'Time is up' }), el('div', { class: 'muted', text: 'No answer was sent.' }));
  } else if (r.correct) {
    card = el('div', { class: 'result-card good' }, el('div', { class: 'big' }, icon('check')), el('h2', { text: 'Correct' }),
      el('div', { class: 'pts', text: `+${r.points.toLocaleString()} pts` }),
      s.me.streak >= 2 ? el('div', { class: 'small muted', style: { marginTop: '6px' }, text: `${s.me.streak} in a row` }) : null);
  } else {
    card = el('div', { class: 'result-card bad' }, el('div', { class: 'big' }, icon('x')), el('h2', { text: 'Not this time' }), el('div', { class: 'muted', text: 'There are more questions to come.' }));
  }

  let detail = null;
  if (q.options.length && Array.isArray(r.correct)) {
    detail = el('div', { style: { marginTop: '16px' } }, choiceGrid(q, s.myAnswer, r));
  } else if (q.options.length && s.summary?.counts) {
    // poll results
    const counts = s.summary.counts;
    const total = Math.max(1, counts.reduce((a, b) => a + b, 0));
    detail = el('div', { class: 'bars', style: { marginTop: '16px' } }, q.options.map((opt, i) => el('div', { class: 'bar-row' },
      el('span', { class: `lbl opt-bg-${i}`, text: LETTERS[i] }),
      el('div', { class: 'bar-track' }, el('div', { class: `bar-fill opt-bg-${i}`, style: { width: `${(counts[i] / total) * 100}%`, opacity: '.25' } }), el('div', { class: 'bar-text', text: opt })),
      el('span', { class: 'cnt', text: `${Math.round((counts[i] / total) * 100)}%` }),
    )));
  } else if (q.type === 'short' && r.accepted?.length) {
    detail = el('div', { class: 'explain center' }, el('span', { class: 'muted', text: 'Correct answer: ' }), el('b', { text: r.accepted.join(' / ') }));
  } else if (q.type === 'open' && s.summary?.responses?.length) {
    detail = el('div', { class: 'word-cloud card', style: { marginTop: '16px' } }, s.summary.responses.slice(0, 30).map((x, i) => el('span', {
      text: x.text, style: { fontSize: `${1 + Math.min(1.2, x.count / 4)}rem`, color: `var(--opt-${i % 8})` },
    })));
  }

  return el('div', {},
    bar(s),
    el('div', { class: 'q-display', style: { fontSize: 'clamp(1.1rem, 4.5vw, 1.5rem)' }, text: q.text }),
    card,
    detail,
    r.explanation ? el('div', { class: 'explain' }, icon('bulb', 18), el('span', { text: r.explanation })) : null,
    el('p', { class: 'center muted small', style: { marginTop: '18px' }, text: `You are #${s.me.rank} of ${s.playerCount}. Waiting for the host.` }),
    s.leaderboard?.length ? el('div', { class: 'center' },
      el('button', {
        class: 'btn sm', 'aria-pressed': String(showLb),
        onclick: () => { showLb = !showLb; renderedKey = ''; render(state); },
      }, icon('trophy', 14), showLb ? 'Hide leaderboard' : 'See leaderboard')) : null,
    showLb ? el('div', { style: { marginTop: '12px' } }, lbRows(s)) : null,
  );
}

function lbRows(s) {
  const rows = s.leaderboard || [];
  const inTop = rows.some((p) => p.id === s.me.id);
  let rank = 0;
  let prev = null;
  return el('div', { class: 'leaderboard' },
    rows.map((p, i) => {
      if (p.score !== prev) { rank = i + 1; prev = p.score; } // equal scores share a rank
      return el('div', { class: 'lb-row' + (p.id === s.me.id ? ' me' : ''), style: { animationDelay: `${i * 0.05}s` } },
        el('span', { class: 'rk', 'data-rank': rank, text: rank }), el('span', { class: 'nm', text: p.name }), el('span', { class: 'sc', text: p.score.toLocaleString() }));
    }),
    !inTop ? el('div', { class: 'lb-row me' }, el('span', { class: 'rk', 'data-rank': s.me.rank, text: s.me.rank }), el('span', { class: 'nm', text: `${s.me.name} (you)` }), el('span', { class: 'sc', text: s.me.score.toLocaleString() })) : null,
  );
}

function leaderboardScreen(s, final) {
  return el('div', {},
    bar(s),
    final
      ? el('div', { class: 'result-card neutral', style: { marginBottom: '18px' } },
        el('div', { class: 'big' }, icon(s.me.rank <= 3 ? 'trophy' : 'flag')),
        el('h2', { text: s.me.rank <= 3 ? `You finished #${s.me.rank}` : 'Thanks for taking part' }),
        el('div', { class: 'pts', text: `${s.me.score.toLocaleString()} pts · #${s.me.rank} of ${s.playerCount}` }))
      : el('h2', { class: 'center', style: { marginBottom: '14px' }, text: 'Leaderboard' }),
    lbRows(s),
    final ? el('div', { class: 'row', style: { marginTop: '22px', justifyContent: 'center' } },
      el('a', { class: 'btn', href: '/', text: 'Make your own quiz for free' }),
      el('button', { class: 'btn ghost', onclick: () => import('./feedback.js').then((m) => m.openFeedback()) }, icon('share', 15), 'Send feedback')) : null,
    // the quiz is over, so an ad here can't be tapped by mistake while answering
    final ? el('div', { class: 'ad-section ad-mid' }, el('div', { class: 'ad-slot content', 'data-slot': 'content' })) : null,
  );
}

function render(s) {
  state = s;
  clock.sync(s.serverNow);
  setTheme(s.theme);
  document.title = s.title;
  // Keep the ad away from the answer buttons: hidden while a question is open.
  $('#ad-wrap').hidden = s.phase === 'question' || !$('#ad-wrap .ad-slot:not([hidden])');

  const qi = s.question?.index ?? -1;
  if (qi !== lastQuestion) { pendingMulti = new Set(); lastQuestion = qi; showLb = false; }
  const key = `${s.phase}:${qi}:${!!s.myAnswer}`;
  if (key !== renderedKey || s.phase === 'lobby') {
    // fade in only when the phase or question changes, not on every tap
    const screenKey = `${s.phase}:${qi}`;
    const animate = screenKey !== lastScreen;
    lastScreen = screenKey;
    renderedKey = key;
    let node;
    switch (s.phase) {
      case 'lobby':
        node = el('div', {}, bar(s), waiting('You are in', `Look for your name on the main screen. The host will start soon. ${s.playerCount} player${s.playerCount === 1 ? '' : 's'} joined.`));
        break;
      case 'question': node = questionScreen(s); break;
      case 'reveal': node = revealScreen(s); break;
      case 'leaderboard': node = leaderboardScreen(s, false); break;
      case 'ended': node = leaderboardScreen(s, true); forget(); break;
      default: node = waiting('Please wait…');
    }
    if (animate) show(node); else view().replaceChildren(node);
    if (s.phase === 'ended') mountAds(view());
  }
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
  mountAds().then(() => { if (state) render(state); });
  await start();
})().catch((err) => toast(err.message, 'bad'));
