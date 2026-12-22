// Public quiz page: details, then a self-paced practice run with instant feedback.
// Practice is for one person on their own; nothing about the answers is sent to the server.
import { api, getConfig, getMe, renderHeader, renderFooter, mountAds, toast, el, $, icon, swap, setTheme, LETTERS, modal, wordmark } from './common.js';
import { useQuiz } from './public-cards.js';

const quizId = decodeURIComponent(location.pathname.split('/')[2] || '');
const params = new URLSearchParams(location.search);
const SCORED = ['single', 'multi', 'truefalse', 'short'];
const TYPE_NAME = { single: 'Choose one', multi: 'Choose all that apply', truefalse: 'True or false', poll: 'Poll', short: 'Type the answer', open: 'Open response' };

let quiz = null;
let me = null;
let info = {};
let appName = 'Quiz!t';
let run = null; // { i, answers: [{ value, correct }], picked: Set }

const view = () => $('#app');
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const showBottomAd = (on) => { $('#ad-bottom').hidden = !on; };

function normalizeText(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

function check(q, value) {
  if (!SCORED.includes(q.type)) return null;
  if (q.type === 'short') return q.accepted.some((a) => normalizeText(a) === normalizeText(value));
  if (!q.correct.length) return null; // no key marked: can't be scored
  const mine = [].concat(value).sort();
  const key = [...q.correct].sort();
  return mine.length === key.length && mine.every((v, i) => v === key[i]);
}

// ---------- intro ----------
function intro() {
  showBottomAd(true);
  const n = quiz.questions.length;
  const startBtn = el('button', { class: 'btn primary lg', onclick: start }, icon('play', 16), 'Start practice');
  const card = el('div', { class: 'card pq-intro' },
    el('div', { class: 'band' }, wordmark(appName)),
    el('div', { class: 'inner' },
      el('div', { class: 'row' },
        quiz.category ? el('span', { class: 'pill accent', text: quiz.category }) : null,
        el('span', { class: 'pill public' }, icon('globe', 13), 'Public quiz'),
        quiz.hidden ? el('span', { class: 'pill warn', text: 'Hidden from Explore' }) : null),
      el('h1', { text: quiz.title }),
      quiz.description ? el('p', { class: 'muted', style: { whiteSpace: 'pre-wrap' }, text: quiz.description }) : null,
      el('div', { class: 'pq-stats' },
        el('span', {}, icon('single', 15), plural(n, 'question')),
        quiz.author ? el('span', {}, icon('users', 15), `by ${quiz.author}`) : null,
        el('span', {}, icon('play', 15), plural(quiz.attempts, 'play'))),
      el('div', { class: 'pq-actions' },
        startBtn,
        el('button', { class: 'btn lg', title: 'Copy into your quizzes, then edit it', onclick: (e) => useQuiz(quiz.id, e.currentTarget) }, icon('copy', 16), 'Use this quiz'),
        el('button', { class: 'btn lg ghost', title: 'Copy it and start a live session right away', onclick: (e) => useQuiz(quiz.id, e.currentTarget, { live: true }) }, icon('monitor', 16), 'Host it live'),
      ),
      el('p', { class: 'small muted', style: { margin: '18px 0 0' } },
        'Practice is just for you: go at your own pace and see the answer after each question. ',
        info.isOwner ? el('a', { href: `/editor?id=${encodeURIComponent(quiz.id)}`, text: 'Edit your quiz' }) : el('a', { href: '#', onclick: (e) => { e.preventDefault(); report(); }, text: 'Report this quiz' })),
      info.isAdmin ? el('div', { class: 'notice warn', style: { marginTop: '14px', marginBottom: 0 } },
        el('span', { class: 'grow', text: 'Admin: remove this quiz from the public list if it breaks the rules.' }),
        el('button', {
          class: 'btn sm', text: quiz.hidden ? 'Restore to Explore' : 'Hide from Explore', onclick: async () => {
            await api(`/api/admin/quizzes/${quiz.id}/hidden`, { method: 'POST', body: { hidden: !quiz.hidden } });
            quiz.hidden = !quiz.hidden; toast(quiz.hidden ? 'Hidden' : 'Restored', 'good'); intro();
          },
        })) : null,
    ),
  );
  swap(view(), card);
  startBtn.focus({ preventScroll: true });
}

function report() {
  const reason = el('select', { class: 'input' },
    ['Wrong or misleading answers', 'Offensive or hateful content', 'Adult content', 'Spam or advertising', 'Copied without permission', 'Something else'].map((r) => el('option', { text: r })));
  const more = el('textarea', { class: 'input', rows: 3, maxlength: 250, placeholder: 'Details (optional)' });
  const m = modal({
    title: 'Report this quiz',
    body: el('div', { class: 'stack' }, el('p', { class: 'muted small', text: 'Quizzes reported by several people are taken off the public list until they are reviewed.' }),
      el('label', { class: 'field' }, el('span', { text: 'Reason' }), reason), more),
    foot: [
      el('button', { class: 'btn', text: 'Cancel', onclick: () => m.close() }),
      el('button', {
        class: 'btn primary', text: 'Send report', onclick: async () => {
          try {
            await api(`/api/public/quizzes/${quiz.id}/report`, { method: 'POST', body: { reason: `${reason.value}${more.value.trim() ? ': ' + more.value.trim() : ''}` } });
            m.close(); toast('Thanks. The report was sent.', 'good');
          } catch (err) { toast(err.message, 'bad'); }
        },
      }),
    ],
  });
}

// ---------- practice ----------
function start() {
  run = { i: 0, answers: [], picked: new Set() };
  api(`/api/public/quizzes/${quiz.id}/attempt`, { method: 'POST' }).catch(() => {});
  history.replaceState(null, '', location.pathname + '#practice');
  swap(view(), question());
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function top() {
  const n = quiz.questions.length;
  const correct = run.answers.filter((a) => a.correct).length;
  return el('div', { class: 'pq-top' },
    el('span', { class: 'count', text: `${Math.min(run.i + 1, n)} / ${n}` }),
    el('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': n, 'aria-valuenow': run.answers.length },
      el('i', { style: { width: `${(run.answers.length / n) * 100}%` } })),
    el('span', { class: 'score', text: `${correct} correct` }));
}

function question() {
  showBottomAd(false); // no ads while a question is on screen
  const q = quiz.questions[run.i];
  const done = run.answers[run.i];
  let input = null;

  if (q.options.length) {
    const grid = el('div', { class: 'answer-grid' });
    q.options.forEach((opt, i) => {
      let cls = `answer opt-bg-${i}`;
      const mine = done ? [].concat(done.value).includes(i) : run.picked.has(i);
      if (mine) cls += ' selected';
      if (done && done.correct !== null) {
        if (q.correct.includes(i)) cls += ' is-correct';
        else if (!mine) cls += ' dim';
      } else if (done && !mine) cls += ' dim';
      grid.append(el('button', {
        class: cls, disabled: !!done, 'data-key': LETTERS[i],
        onclick: () => {
          if (q.type === 'multi') { run.picked.has(i) ? run.picked.delete(i) : run.picked.add(i); refresh(); } else answer(i);
        },
      },
      el('span', { class: 'shape', text: LETTERS[i] }),
      el('span', { text: opt }),
      done && done.correct !== null && q.correct.includes(i) ? el('span', { class: 'mark' }, icon('check')) : null));
    });
    input = el('div', {}, grid,
      q.type === 'multi' && !done ? el('button', {
        class: 'btn primary lg', style: { width: '100%', marginTop: '14px' }, disabled: !run.picked.size,
        text: run.picked.size ? 'Check answer' : 'Select answers', onclick: () => answer([...run.picked]),
      }) : null);
  } else if (!done) {
    const box = el('input', { class: 'input', maxlength: 200, placeholder: q.type === 'open' ? 'Type your response…' : 'Type your answer…', autocomplete: 'off', 'aria-label': 'Your answer' });
    input = el('form', { class: 'text-answer', onsubmit: (e) => { e.preventDefault(); if (box.value.trim()) answer(box.value.trim()); } },
      box, el('button', { class: 'btn primary', type: 'submit', text: q.type === 'open' ? 'Submit' : 'Check' }));
    setTimeout(() => box.focus(), 60);
  } else {
    input = el('div', { class: 'card center' }, el('span', { class: 'muted', text: 'Your answer: ' }), el('b', { text: done.value }));
  }

  const last = run.i === quiz.questions.length - 1;
  const nextBtn = done ? el('button', { class: 'btn primary lg', id: 'next', onclick: next }, last ? 'See my score' : 'Next question', icon('arrow-right', 16)) : null;
  const body = el('div', {},
    top(),
    el('div', { class: 'q-meta' }, el('span', { class: 'eyebrow', text: TYPE_NAME[q.type] || '' }),
      q.points === 0 && SCORED.includes(q.type) ? el('span', { class: 'pill', text: 'Not scored' }) : null),
    el('div', { class: 'q-display', style: { fontSize: 'clamp(1.2rem, 3.4vw, 1.8rem)' }, text: q.text }),
    q.image ? el('img', { class: 'q-image', src: q.image, alt: '' }) : null,
    input,
    done ? feedback(q, done) : null,
    nextBtn ? el('div', { class: 'pq-next' }, nextBtn) : null,
  );
  return body;
}

function feedback(q, done) {
  let kind; let title; let detail = null;
  if (done.correct === true) { kind = 'good'; title = 'Correct'; }
  else if (done.correct === false) {
    kind = 'bad'; title = 'Not quite';
    if (q.type === 'short') detail = `Accepted answer${q.accepted.length > 1 ? 's' : ''}: ${q.accepted.join(' / ')}`;
    else detail = `Correct answer: ${q.correct.map((i) => `${LETTERS[i]}. ${q.options[i]}`).join(', ')}`;
  } else {
    kind = 'neutral';
    title = q.type === 'poll' ? 'Thanks. Polls have no right answer.' : q.type === 'open' ? 'Response noted' : 'No answer key for this one';
  }
  return el('div', { class: `pfeed ${kind}`, role: 'status' },
    el('span', { class: 'ic' }, icon(kind === 'good' ? 'check' : kind === 'bad' ? 'x' : 'info')),
    el('div', {}, el('b', { text: title }),
      detail ? el('div', { class: 'why', text: detail }) : null,
      q.explanation ? el('div', { class: 'why' }, el('b', { style: { display: 'inline' }, text: 'Why: ' }), q.explanation) : null));
}

function refresh() { view().replaceChildren(question()); }

function answer(value) {
  const q = quiz.questions[run.i];
  run.answers[run.i] = { value, correct: check(q, value) };
  run.picked = new Set();
  refresh();
  $('#next')?.focus({ preventScroll: true });
  $('.pfeed')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function next() {
  if (run.i < quiz.questions.length - 1) { run.i++; swap(view(), question()); window.scrollTo({ top: 0, behavior: 'smooth' }); } else results();
}

function results() {
  showBottomAd(true);
  history.replaceState(null, '', location.pathname);
  const scored = run.answers.filter((a) => a && a.correct !== null);
  const right = scored.filter((a) => a.correct).length;
  const pct = scored.length ? Math.round((right / scored.length) * 100) : 0;
  const msg = !scored.length ? 'All done' : pct === 100 ? 'Perfect score!' : pct >= 80 ? 'Great work' : pct >= 50 ? 'Good effort' : 'Keep practising';
  const ring = el('div', { class: 'score-ring', style: { '--p': 0 } }, el('div', {}, el('b', { text: scored.length ? `${pct}%` : '✓' }), el('small', { text: scored.length ? `${right} of ${scored.length}` : '' })));
  requestAnimationFrame(() => animateRing(ring, pct));
  swap(view(), el('div', { class: 'card center', style: { padding: '30px 24px' } },
    el('div', { class: 'eyebrow', text: quiz.title }),
    el('h1', { style: { margin: '8px 0 14px', fontSize: '1.7rem' }, text: msg }),
    ring,
    el('div', { class: 'row', style: { justifyContent: 'center', marginTop: '8px' } },
      el('button', { class: 'btn primary', onclick: start }, icon('refresh', 15), 'Try again'),
      el('button', { class: 'btn', onclick: (e) => useQuiz(quiz.id, e.currentTarget, { live: true }) }, icon('monitor', 15), 'Host it live'),
      el('a', { class: 'btn ghost', href: '/explore' }, icon('search', 15), 'More quizzes')),
    el('details', { style: { marginTop: '22px', textAlign: 'left' } },
      el('summary', { style: { cursor: 'pointer', fontWeight: 600 }, text: 'Review answers' }),
      el('div', { class: 'review' }, quiz.questions.map((q, i) => {
        const a = run.answers[i];
        const kind = a?.correct === true ? 'good' : a?.correct === false ? 'bad' : 'neutral';
        const key = q.type === 'short' ? q.accepted.join(' / ') : q.correct.map((c) => q.options[c]).join(', ');
        const mine = a ? (q.options.length ? [].concat(a.value).map((v) => q.options[v]).join(', ') : a.value) : '—';
        return el('div', { class: `review-item ${kind}` },
          el('span', { class: 'ic' }, icon(kind === 'good' ? 'check' : kind === 'bad' ? 'x' : 'dots')),
          el('div', {}, el('div', { text: `${i + 1}. ${q.text}` }),
            el('div', { class: 'ans', text: `You: ${mine}${kind === 'bad' && key ? ` · Answer: ${key}` : ''}` })));
      }))),
  ), el('div', { class: 'ad-section ad-mid' }, el('div', { class: 'ad-slot content', 'data-slot': 'content' })));
  mountAds(view());
}

function animateRing(ring, pct) {
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 900);
    ring.style.setProperty('--p', (pct * (1 - Math.pow(1 - k, 3))).toFixed(1));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// keyboard: A–J pick an option, Enter goes on
document.addEventListener('keydown', (e) => {
  if (!run || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, textarea, select, .modal')) return;
  if (e.key === 'Enter' && $('#next')) { e.preventDefault(); $('#next').click(); return; }
  const b = document.querySelector(`.answer[data-key="${e.key.toUpperCase()}"]:not(:disabled)`);
  if (b && e.key.length === 1) b.click();
});

async function init() {
  const [cfg, user] = await Promise.all([getConfig(), getMe()]);
  appName = cfg.appName;
  me = user;
  await renderHeader({ user });
  renderFooter();
  mountAds();
  try {
    info = await api(`/api/public/quizzes/${encodeURIComponent(quizId)}`);
  } catch (err) {
    showBottomAd(true);
    swap(view(), el('div', { class: 'card empty' }, el('div', { class: 'big' }, icon('search', 22)), el('h2', { text: err.message }),
      el('a', { class: 'btn primary', href: '/explore', text: 'Explore other quizzes' })));
    return;
  }
  quiz = info.quiz;
  quiz.questions.forEach((q) => { q.options ||= []; q.correct ||= []; q.accepted ||= []; });
  setTheme(quiz.theme);
  // back from sign-in after choosing "Use this quiz" / "Host it live"
  if (me && (params.get('use') || params.get('live'))) {
    history.replaceState(null, '', location.pathname);
    return useQuiz(quiz.id, null, { live: !!params.get('live') });
  }
  if (location.hash === '#practice' && quiz.questions.length) start(); else intro();
}

init().catch((err) => toast(err.message, 'bad'));
