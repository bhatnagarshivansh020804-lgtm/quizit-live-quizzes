// Public quiz page: details, then a self-paced practice run with instant feedback.
// Practice is for one person on their own; nothing about the answers is sent to the server.
import { api, getConfig, getMe, renderHeader, renderFooter, mountAds, toast, el, $, icon, swap, setTheme, modal, wordmark } from './common.js';
import { slide, questionCard, optionList, acceptedAnswer, explanation, resultBanner, steps } from './quiz-ui.js';
import { useQuiz } from './public-cards.js';

const quizId = decodeURIComponent(location.pathname.split('/')[2] || '');
const params = new URLSearchParams(location.search);
const SCORED = ['single', 'multi', 'truefalse', 'short'];

let quiz = null;
let me = null;
let info = {};
let appName = 'Quiz!t';
let run = null; // { i, answers: [{ value, correct }], stage, progress, current }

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
  const total = quiz.questions.length;
  const score = el('span', { class: 'score' });
  const progress = steps((i) => go(i));
  const stage = el('div', { class: 'quiz-stage' });
  run = { i: 0, answers: Array(total).fill(null), stage, progress, score, current: null };
  if (!attemptCounted) {
    attemptCounted = true;
    api(`/api/public/quizzes/${quiz.id}/attempt`, { method: 'POST' }).catch(() => {});
  }
  history.replaceState(null, '', location.pathname + '#practice');
  showBottomAd(false); // no ads while a question is on screen
  swap(view(), el('div', { class: 'quiz quiz-play' }, el('div', { class: 'pq-top' }, progress.el, score), stage));
  go(0);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
let attemptCounted = false;

const markOf = (a) => (!a ? '-' : a.correct === null ? 'n' : a.correct ? 'c' : 'w');

function refreshTop() {
  const total = quiz.questions.length;
  run.progress.update({ total, current: run.i, pickable: total, canPick: true, marks: run.answers.map(markOf).join('') });
  run.score.textContent = `${run.answers.filter((a) => a?.correct).length} correct`;
}

// Any question can be opened at any time; one that was answered shows its result again.
function go(i) {
  if (i < 0) return;
  if (i >= quiz.questions.length) return results();
  const dir = i < run.i ? -1 : 1;
  run.i = i;
  run.current = questionScreen(i);
  slide(run.stage, run.current.el, dir);
  refreshTop();
  if (window.scrollY > 120) window.scrollTo({ top: 0, behavior: 'smooth' });
}

function questionScreen(i) {
  const q = { ...quiz.questions[i], index: i, total: quiz.questions.length, selectCount: quiz.questions[i].correct.length };
  const multi = q.type === 'multi';
  const last = i === quiz.questions.length - 1;
  const picked = new Set();
  const input = el('div', {});
  const foot = el('div', { class: 'quiz-foot' });
  const options = q.options.length ? optionList(q, {
    onPick: (n) => {
      if (run.answers[i]) return;
      if (!multi) return answer(n);
      if (picked.has(n)) picked.delete(n); else picked.add(n);
      paint();
    },
  }) : null;
  const submit = multi ? el('button', { class: 'btn primary lg wide', type: 'button', onclick: () => answer([...picked]) }) : null;
  const onward = el('button', { class: 'btn lg', type: 'button', onclick: () => go(i + 1) });
  if (options) input.append(...[options.el, submit].filter(Boolean));

  function answer(value) {
    run.answers[i] = { value, correct: check(q, value) };
    paint();
    refreshTop();
    onward.focus({ preventScroll: true });
    foot.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function paint() {
    const done = run.answers[i];
    const scored = done && done.correct !== null;
    options?.update({ picked: done ? [].concat(done.value) : [...picked], locked: !!done, key: scored ? q.correct : null });
    if (submit) {
      submit.hidden = !!done;
      submit.disabled = !picked.size;
      submit.textContent = picked.size ? 'Check my answer' : 'Select your answers';
    }
    if (!options) {
      if (done) input.replaceChildren(el('div', { class: 'typed ' + (scored ? (done.correct ? 'good' : 'bad') : '') }, el('span', { text: 'Your answer' }), el('b', { text: done.value })));
      else if (!input.firstChild) {
        const box = el('input', { class: 'input', maxlength: 200, placeholder: q.type === 'open' ? 'Type your response…' : 'Type your answer…', autocomplete: 'off', 'aria-label': 'Your answer' });
        input.append(el('form', { class: 'text-answer', onsubmit: (e) => { e.preventDefault(); if (box.value.trim()) answer(box.value.trim()); } },
          box, el('button', { class: 'btn primary', type: 'submit', text: q.type === 'open' ? 'Submit' : 'Check' })));
        setTimeout(() => { if (box.isConnected) box.focus({ preventScroll: true }); }, 350);
      }
    }
    onward.classList.toggle('primary', !!done);
    onward.replaceChildren(last ? 'See my score' : done ? 'Next question' : 'Skip', icon('arrow-right', 16));
    if (!done || foot.firstChild) return;
    const banner = done.correct === true ? { kind: 'good', title: 'Correct' }
      : done.correct === false ? { kind: 'bad', title: 'Wrong answer', detail: q.options.length ? 'The right answer is marked in green.' : '' }
        : { kind: 'neutral', title: q.type === 'poll' ? 'Thanks. Polls have no right answer.' : q.type === 'open' ? 'Response noted' : 'No answer key for this one' };
    foot.append(...[
      q.type === 'short' && done.correct === false ? acceptedAnswer(q.accepted) : null,
      resultBanner(banner),
      q.explanation ? explanation(q.explanation) : null].filter(Boolean));
  }

  paint();
  return {
    options,
    onward,
    el: el('div', {}, questionCard(q), input, foot,
      el('div', { class: 'quiz-nav' },
        el('button', { class: 'btn lg', type: 'button', disabled: i === 0, onclick: () => go(i - 1) }, icon('arrow-left', 16), 'Previous'),
        el('span', { class: 'grow' }), onward)),
  };
}

function results() {
  showBottomAd(true);
  history.replaceState(null, '', location.pathname);
  // skipped questions count as not correct
  const scored = quiz.questions.filter((q) => check(q, q.type === 'short' ? '' : []) !== null);
  const right = run.answers.filter((a) => a?.correct).length;
  const pct = scored.length ? Math.round((right / scored.length) * 100) : 0;
  const { answers } = run;
  run = null;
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
        const a = answers[i];
        const kind = a?.correct === true ? 'good' : a?.correct === false ? 'bad' : 'neutral';
        const key = q.type === 'short' ? q.accepted.join(' / ') : q.correct.map((c) => q.options[c]).join(', ');
        const mine = a ? (q.options.length ? [].concat(a.value).map((v) => q.options[v]).join(', ') : a.value) : 'skipped';
        return el('div', { class: `review-item ${kind}` },
          el('span', { class: 'ic' }, icon(kind === 'good' ? 'check' : kind === 'bad' ? 'x' : 'dots')),
          el('div', {}, el('div', { text: `${i + 1}. ${q.text}` }),
            el('div', { class: 'ans', text: `You: ${mine}${kind !== 'good' && key ? ` · Answer: ${key}` : ''}` })));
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

// keyboard: A–J pick an option, Enter goes on, arrows move between questions
document.addEventListener('keydown', (e) => {
  if (!run || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.closest('input, textarea, select, .modal')) return;
  if (e.key === 'ArrowLeft') return go(run.i - 1);
  if (e.key === 'ArrowRight') return go(run.i + 1);
  if (e.key === 'Enter' && !e.target.closest('button, a') && run.answers[run.i]) { e.preventDefault(); return go(run.i + 1); }
  if (e.key.length === 1) run.current.options?.el.querySelector(`[data-key="${CSS.escape(e.key.toUpperCase())}"]:not(:disabled)`)?.click();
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
