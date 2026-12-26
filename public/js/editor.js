import {
  api, getMe, getConfig, renderHeader, renderFooter, mountAds, toast, el, $, modal, confirmDialog,
  LETTERS, TYPE_INFO, THEMES, TIME_LIMITS, fmtTime, setTheme, uid, icon,
} from './common.js';
import { openImportDialog } from './import-dialog.js';

const params = new URLSearchParams(location.search);
const quizId = params.get('id');

let quiz = null;
let active = 0;
let saveTimer = null;
let saving = false;
let dirty = false;
let undoStack = null;

// ---------- question helpers ----------
function blankQuestion(type = 'single', base = {}) {
  const q = { id: uid(), type, text: '', image: '', options: [], correct: [], accepted: [], timeLimit: 30, points: 1000, explanation: '', ...base };
  return convertType(q, type);
}

function convertType(q, type) {
  const prev = q.type;
  q.type = type;
  if (type === 'truefalse') {
    q.options = ['True', 'False'];
    q.correct = q.correct.filter((i) => i < 2).slice(0, 1);
  } else if (type === 'single' || type === 'multi' || type === 'poll') {
    if (prev === 'truefalse' || !q.options.length) {
      q.options = prev === 'truefalse' ? ['True', 'False'] : ['', '', '', ''];
    }
    if (prev === 'short' && q.accepted.length && q.options.every((o) => !o)) {
      q.options[0] = q.accepted[0];
      q.correct = [0];
    }
    if (type === 'single') q.correct = q.correct.slice(0, 1);
    if (type === 'poll') q.correct = [];
  } else if (type === 'short') {
    if (!q.accepted.length && q.correct.length && q.options[q.correct[0]]) q.accepted = [q.options[q.correct[0]]];
  }
  if (type === 'poll' || type === 'open') q.points = 0;
  else if (!q.points && (prev === 'poll' || prev === 'open')) q.points = 1000;
  if ((type === 'poll' || type === 'open') && (prev !== 'poll' && prev !== 'open') && q.timeLimit === 30) q.timeLimit = 0;
  return q;
}

function issues(q) {
  const list = [];
  if (!q.text.trim()) list.push('Question text is empty.');
  if (['single', 'multi', 'poll'].includes(q.type)) {
    if (q.options.filter((o) => o.trim()).length < 2) list.push('Add at least two options.');
    if (q.options.some((o) => !o.trim())) list.push('Some options are empty (they will be removed when you go live).');
  }
  if (['single', 'multi', 'truefalse'].includes(q.type) && !q.correct.length) list.push('Mark the correct answer.');
  if (q.type === 'multi' && q.correct.length === 1) list.push('Only one answer is marked — consider "Single choice".');
  if (q.type === 'short' && !q.accepted.length) list.push('Add at least one accepted answer.');
  return list;
}

// ---------- saving ----------
function setSaveState(text, ok) {
  $('#save-state').replaceChildren(ok ? icon('check', 14) : '', text);
}

function markDirty() {
  dirty = true;
  setSaveState('Unsaved…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 900);
}

function payload() {
  return {
    ...quiz,
    // drop empty options from choice questions before saving, keeping correct indexes in sync
    questions: quiz.questions.map((q) => {
      if (!['single', 'multi', 'poll'].includes(q.type)) return q;
      const keep = q.options.map((o, i) => (o.trim() ? i : -1)).filter((i) => i >= 0);
      if (keep.length < 2) return q;
      return { ...q, options: keep.map((i) => q.options[i]), correct: q.correct.filter((c) => keep.includes(c)).map((c) => keep.indexOf(c)) };
    }),
  };
}

async function save() {
  clearTimeout(saveTimer);
  if (saving) { saveTimer = setTimeout(save, 400); return; }
  if (!dirty) return;
  saving = true;
  dirty = false;
  setSaveState('Saving…');
  try {
    await api(`/api/quizzes/${quiz.id}`, { method: 'PUT', body: payload() });
    setSaveState(dirty ? 'Unsaved…' : 'Saved', !dirty);
  } catch (err) {
    dirty = true;
    setSaveState('Not saved');
    toast(err.message, 'bad');
  } finally {
    saving = false;
  }
}

window.addEventListener('beforeunload', (e) => {
  if (dirty || saving) { e.preventDefault(); e.returnValue = ''; }
});

// ---------- tabs ----------
let dragFrom = null;

function renderTabs() {
  $('#q-count').textContent = String(quiz.questions.length);
  const list = $('#tabs');
  list.replaceChildren(...quiz.questions.map((q, i) => {
    const tab = el('button', {
      class: 'q-tab' + (i === active ? ' active' : ''),
      draggable: 'true',
      onclick: () => select(i),
      ondragstart: (e) => { dragFrom = i; tab.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; },
      ondragend: () => { tab.classList.remove('dragging'); dragFrom = null; },
      ondragover: (e) => { e.preventDefault(); tab.classList.add('drop-before'); },
      ondragleave: () => tab.classList.remove('drop-before'),
      ondrop: (e) => {
        e.preventDefault();
        tab.classList.remove('drop-before');
        if (dragFrom === null || dragFrom === i) return;
        move(dragFrom, i);
      },
    },
      el('span', { class: 'num', text: i + 1 }),
      el('span', {}, el('span', { class: 'txt', text: q.text.trim() || 'Untitled question' }), el('span', { class: 'tp', text: `${TYPE_INFO[q.type].short} · ${fmtTime(q.timeLimit)}` })),
      issues(q).length ? el('span', { class: 'warn-dot', title: issues(q).join('\n') }) : null,
    );
    return tab;
  }));
  if (!quiz.questions.length) list.append(el('p', { class: 'muted small', style: { padding: '8px' }, text: 'No questions yet.' }));
  list.children[active]?.scrollIntoView({ block: 'nearest' });
}

function refreshActiveTab() {
  const tab = $('#tabs').children[active];
  const q = quiz.questions[active];
  if (!tab || !q) return;
  tab.querySelector('.txt').textContent = q.text.trim() || 'Untitled question';
  tab.querySelector('.tp').textContent = `${TYPE_INFO[q.type].short} · ${fmtTime(q.timeLimit)}`;
  const iss = issues(q);
  let dot = tab.querySelector('.warn-dot');
  if (iss.length && !dot) { dot = el('span', { class: 'warn-dot' }); tab.append(dot); }
  if (!iss.length && dot) dot.remove();
  if (dot) dot.title = iss.join('\n');
}

function select(i) {
  active = Math.max(0, Math.min(i, quiz.questions.length - 1));
  renderTabs();
  renderPanel();
}

function move(from, to) {
  const [q] = quiz.questions.splice(from, 1);
  quiz.questions.splice(to, 0, q);
  active = to;
  markDirty();
  renderTabs();
  renderPanel();
}

function addQuestion(type) {
  const last = quiz.questions[quiz.questions.length - 1];
  const q = blankQuestion(type || (last && last.type !== 'truefalse' ? last.type : 'single'), last ? { timeLimit: last.timeLimit, points: last.points } : {});
  quiz.questions.push(q);
  active = quiz.questions.length - 1;
  markDirty();
  renderTabs();
  renderPanel();
  $('#panel textarea')?.focus();
}

// ---------- panel ----------
function update(fn, { rerender = false } = {}) {
  fn(quiz.questions[active]);
  markDirty();
  refreshActiveTab();
  if (rerender) renderPanel();
  else renderIssues();
}

function renderIssues() {
  const box = $('#issues');
  if (!box) return;
  const q = quiz.questions[active];
  const iss = issues(q);
  box.hidden = !iss.length;
  box.replaceChildren(...iss.map((t) => el('div', { text: '• ' + t })));
}

function optionRows(q) {
  const scored = q.type !== 'poll';
  const multi = q.type === 'multi';
  const fixed = q.type === 'truefalse';
  const rows = q.options.map((opt, i) => {
    const isCorrect = q.correct.includes(i);
    const toggle = scored ? el('label', { class: 'correct-toggle' + (isCorrect ? ' on' : ''), title: 'Mark as correct' },
      el('input', {
        type: multi ? 'checkbox' : 'radio', name: 'correct', checked: isCorrect,
        onchange: () => update((qq) => {
          if (multi) qq.correct = qq.correct.includes(i) ? qq.correct.filter((c) => c !== i) : [...qq.correct, i].sort((a, b) => a - b);
          else qq.correct = [i];
        }, { rerender: true }),
      }),
      isCorrect ? icon('check', 14) : null, isCorrect ? 'Correct' : 'Mark correct',
    ) : null;
    return el('div', { class: 'opt-row' },
      el('span', { class: `opt-badge opt-bg-${i}`, text: fixed ? (i ? 'F' : 'T') : LETTERS[i] }),
      el('input', {
        class: 'input', value: opt, maxlength: 300, placeholder: `Option ${LETTERS[i]}`, readonly: fixed, 'aria-label': `Option ${LETTERS[i]}`,
        oninput: (e) => update((qq) => { qq.options[i] = e.target.value; }),
        onkeydown: (e) => {
          if (e.key === 'Enter' && !fixed) {
            e.preventDefault();
            const next = e.target.closest('.opt-row').nextElementSibling?.querySelector('input.input');
            if (next) next.focus();
            else if (q.options.length < 10) { update((qq) => qq.options.push(''), { rerender: true }); $$last('#panel .opt-row input.input')?.focus(); }
          }
        },
      }),
      toggle,
      !fixed && q.options.length > 2 ? el('button', {
        class: 'btn ghost icon', title: 'Remove option', 'aria-label': 'Remove option',
        onclick: () => update((qq) => {
          qq.options.splice(i, 1);
          qq.correct = qq.correct.filter((c) => c !== i).map((c) => (c > i ? c - 1 : c));
        }, { rerender: true }),
      }, icon('x', 16)) : null,
    );
  });
  const box = el('div', { class: 'opts-edit' }, rows);
  if (!fixed && q.options.length < 10) {
    box.append(el('div', {}, el('button', { class: 'btn sm ghost', onclick: () => { update((qq) => qq.options.push(''), { rerender: true }); $$last('#panel .opt-row input.input')?.focus(); } }, icon('plus', 14), 'Add option')));
  }
  return box;
}

function $$last(sel) {
  const all = document.querySelectorAll(sel);
  return all[all.length - 1];
}

function acceptedEditor(q) {
  const input = el('input', { class: 'input', placeholder: 'Type an accepted answer and press Enter', maxlength: 300 });
  const add = () => {
    const v = input.value.trim();
    if (!v) return;
    if (q.accepted.length >= 10) return toast('Up to 10 accepted answers.', 'bad');
    if (!q.accepted.some((a) => a.toLowerCase() === v.toLowerCase())) update((qq) => qq.accepted.push(v), { rerender: true });
    $('#panel input[placeholder^="Type an accepted"]')?.focus();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  return el('div', { style: { margin: '16px 0' } },
    el('label', { class: 'field' }, el('span', { text: 'Accepted answers' }),
      el('div', { class: 'row' }, el('div', { class: 'grow' }, input), el('button', { class: 'btn', text: 'Add', onclick: add }))),
    el('div', { class: 'accepted-list' }, q.accepted.map((a, i) => el('span', { class: 'tag' }, a,
      el('button', { 'aria-label': `Remove ${a}`, text: '×', onclick: () => update((qq) => qq.accepted.splice(i, 1), { rerender: true }) })))),
    el('p', { class: 'small muted', style: { marginTop: '8px' }, text: 'Matching ignores capital letters, extra spaces and punctuation.' }),
  );
}

function renderPanel() {
  const panel = $('#panel');
  const q = quiz.questions[active];
  if (!q) {
    panel.replaceChildren(el('div', { class: 'empty' },
      el('div', { class: 'big' }, icon('pencil', 22)),
      el('h2', { text: 'Add your first question' }),
      el('p', { class: 'muted', text: 'Write one yourself, or import a whole question paper from a file.' }),
      el('div', { class: 'row', style: { justifyContent: 'center' } },
        el('button', { class: 'btn primary', onclick: () => addQuestion('single') }, icon('plus', 15), 'Add question'),
        el('button', { class: 'btn', onclick: openImport }, icon('upload', 15), 'Import from file'),
      ),
    ));
    return;
  }

  const typePicker = el('div', { class: 'type-picker', role: 'group', 'aria-label': 'Question type' },
    Object.entries(TYPE_INFO).map(([type, info]) => el('button', {
      class: 'type-btn' + (q.type === type ? ' active' : ''),
      title: info.label,
      onclick: () => { if (q.type !== type) update((qq) => convertType(qq, type), { rerender: true }); },
    }, icon(info.icon, 15), info.label)),
  );

  let body;
  if (['single', 'multi', 'truefalse', 'poll'].includes(q.type)) body = optionRows(q);
  else if (q.type === 'short') body = acceptedEditor(q);
  else body = el('div', { class: 'notice info', style: { margin: '16px 0' }, text: 'Participants type a short response (up to 200 characters). Responses appear live on your screen as a word cloud.' });

  const scored = ['single', 'multi', 'truefalse', 'short'].includes(q.type);
  const imgInput = el('input', { class: 'input', type: 'url', value: q.image, placeholder: 'https://… (optional image link)', oninput: (e) => update((qq) => { qq.image = e.target.value.trim(); }) });

  panel.replaceChildren(
    el('div', { class: 'q-panel-head' },
      el('h2', { text: `Question ${active + 1} of ${quiz.questions.length}` }),
      el('button', { class: 'btn ghost sm icon', title: 'Move up', 'aria-label': 'Move up', disabled: active === 0, onclick: () => move(active, active - 1) }, icon('arrow-up', 15)),
      el('button', { class: 'btn ghost sm icon', title: 'Move down', 'aria-label': 'Move down', disabled: active === quiz.questions.length - 1, onclick: () => move(active, active + 1) }, icon('arrow-down', 15)),
      el('button', {
        class: 'btn ghost sm', onclick: () => {
          const copy = { ...JSON.parse(JSON.stringify(q)), id: uid() };
          quiz.questions.splice(active + 1, 0, copy);
          active++;
          markDirty(); renderTabs(); renderPanel();
        },
      }, icon('copy', 14), 'Duplicate'),
      el('button', {
        class: 'btn ghost sm danger', onclick: () => {
          quiz.questions.splice(active, 1);
          active = Math.min(active, quiz.questions.length - 1);
          if (active < 0) active = 0;
          markDirty(); renderTabs(); renderPanel();
        },
      }, icon('trash', 14), 'Delete'),
    ),
    el('div', { id: 'issues', class: 'notice warn', hidden: true }),
    typePicker,
    el('label', { class: 'field' }, el('span', { class: 'sr-only', text: 'Question text' }),
      el('textarea', { class: 'input q-text', maxlength: 1000, placeholder: 'Type the question', oninput: (e) => update((qq) => { qq.text = e.target.value; }) }, q.text)),
    body,
    el('details', { open: !!(q.image || q.explanation) },
      el('summary', { class: 'small', style: { cursor: 'pointer', fontWeight: 550, marginBottom: '10px', color: 'var(--text-2)' }, text: 'Image and explanation' }),
      el('div', { class: 'stack' },
        el('label', { class: 'field' }, el('span', { text: 'Image link' }), imgInput),
        el('label', { class: 'field' }, el('span', { text: 'Explanation (shown after the answer is revealed)' }),
          el('textarea', { class: 'input', rows: 2, maxlength: 1000, placeholder: 'Why is this the right answer? (optional)', oninput: (e) => update((qq) => { qq.explanation = e.target.value; }) }, q.explanation)),
      ),
    ),
    el('div', { class: 'q-settings' },
      el('label', { class: 'field' }, el('span', {}, icon('clock', 14), 'Time limit'),
        el('select', { class: 'input', onchange: (e) => update((qq) => { qq.timeLimit = Number(e.target.value); }) },
          TIME_LIMITS.map((t) => el('option', { value: t, selected: q.timeLimit === t, text: t ? fmtTime(t) : 'No timer (you reveal)' })))),
      scored ? el('label', { class: 'field' }, el('span', {}, icon('trophy', 14), 'Points'),
        el('select', { class: 'input', onchange: (e) => update((qq) => { qq.points = Number(e.target.value); }) },
          [[1000, 'Standard (1000)'], [2000, 'Double (2000)'], [500, 'Half (500)'], [0, 'No points']].map(([v, t]) => el('option', { value: v, selected: q.points === v, text: t })))) : null,
      el('div', { class: 'field' }, el('span', { text: 'Apply to all' }),
        el('button', {
          class: 'btn', text: 'Use this timer and points for every question', onclick: () => {
            quiz.questions.forEach((qq) => {
              qq.timeLimit = q.timeLimit;
              if (['single', 'multi', 'truefalse', 'short'].includes(qq.type)) qq.points = q.points || qq.points;
            });
            markDirty(); renderTabs(); toast('Applied to all questions', 'good');
          },
        })),
    ),
  );
  renderIssues();
}

// ---------- sharing (private / public) ----------
let categories = [];
let minPublic = 3;

function renderShareBtn() {
  const pub = quiz.visibility === 'public';
  const btn = $('#share-btn');
  btn.replaceChildren(icon(pub ? 'globe' : 'lock', 15), pub ? 'Public' : 'Private');
  btn.classList.toggle('is-public', pub);
  btn.title = pub ? 'Listed on Explore and the home page. Click to change.' : 'Only you can see this quiz. Click to share it publicly.';
}

function openSharing() {
  const filled = () => quiz.questions.filter((q) => q.text.trim()).length;
  const status = el('div');
  const link = `${location.origin}/q/${quiz.id}`;
  const update = () => {
    renderShareBtn();
    const pub = quiz.visibility === 'public';
    if (!pub) { status.replaceChildren(); return; }
    if (filled() < minPublic) {
      status.replaceChildren(el('div', { class: 'notice warn', style: { margin: 0 } }, icon('info', 16),
        el('span', { text: `Public quizzes need at least ${minPublic} questions with text before they appear on Explore. This one has ${filled()}.` })));
    } else {
      status.replaceChildren(el('div', { class: 'notice good', style: { margin: 0 } }, icon('check', 16),
        el('span', { class: 'grow' }, 'Listed on Explore once saved. Public page: ', el('a', { href: '/q/' + quiz.id, target: '_blank', rel: 'noopener', text: link.replace(/^https?:\/\//, '') })),
        el('button', { class: 'btn sm', type: 'button', onclick: () => copyLink(link) }, icon('copy', 14), 'Copy')));
    }
  };
  const option = (value, ico, title, desc) => el('label', { class: 'vis-option' },
    el('input', { type: 'radio', name: 'vis', value, checked: (quiz.visibility || 'private') === value, onchange: () => { quiz.visibility = value; markDirty(); update(); } }),
    el('span', {}, el('b', {}, title), el('small', { text: desc })));
  const cat = el('select', { class: 'input', onchange: (e) => { quiz.category = e.target.value; markDirty(); } },
    el('option', { value: '', text: 'Choose a subject' }),
    categories.map((c) => el('option', { value: c, text: c, selected: quiz.category === c })));

  modal({
    title: 'Sharing',
    body: el('div', { class: 'stack' },
      el('div', { class: 'vis-options' },
        option('private', 'lock', 'Private', 'Only you can see it. You can still host it live.'),
        option('public', 'globe', 'Public', 'Listed on the home page and Explore. Anyone can practise it or copy it.')),
      el('label', { class: 'field' }, el('span', { text: 'Subject (helps people find it)' }), cat),
      status,
      el('p', { class: 'small muted', style: { margin: 0 }, text: 'Public quizzes show the questions, answers and explanations to everyone, with your first name as the author. Results of your live sessions always stay private. Make sure you have the right to share the questions.' }),
    ),
    foot: el('button', { class: 'btn primary', text: 'Done', onclick: (e) => e.target.closest('.modal-backdrop').querySelector('[aria-label="Close"]').click() }),
  });
  update();
}

async function copyLink(text) {
  try { await navigator.clipboard.writeText(text); toast('Link copied', 'good'); } catch { toast(text); }
}

// ---------- settings ----------
function openSettings() {
  const s = quiz.settings;
  const toggle = (key, title, desc) => el('label', { class: 'check' },
    el('input', { type: 'checkbox', checked: s[key], onchange: (e) => { s[key] = e.target.checked; markDirty(); } }),
    el('span', {}, el('b', { text: title }), el('small', { text: desc })));

  const swatches = el('div', { class: 'theme-swatches' }, Object.entries(THEMES).map(([name, [a]]) => el('button', {
    class: 'swatch' + (quiz.theme === name ? ' active' : ''), title: name, 'aria-label': `${name} theme`,
    style: { background: a },
    onclick: (e) => {
      quiz.theme = name; setTheme(name); markDirty();
      swatches.querySelectorAll('.swatch').forEach((sw) => sw.classList.remove('active'));
      e.currentTarget.classList.add('active');
    },
  })));

  modal({
    title: 'Quiz settings',
    body: el('div', { class: 'stack' },
      el('label', { class: 'field' }, el('span', { text: 'Description (optional)' }),
        el('textarea', { class: 'input', rows: 2, maxlength: 500, oninput: (e) => { quiz.description = e.target.value; markDirty(); } }, quiz.description || '')),
      el('div', { class: 'field' }, el('span', { style: { display: 'block', fontWeight: 550, fontSize: '.82rem', marginBottom: '8px' }, text: 'Colour' }), swatches),
      el('div', {},
        el('div', { class: 'eyebrow', style: { marginTop: '14px', marginBottom: '4px' }, text: 'Scoring' }),
        toggle('speedBonus', 'Speed bonus', 'Faster correct answers earn more points (down to half points at the buzzer).'),
        toggle('showLeaderboard', 'Show leaderboard between questions', 'After each scored question, show the top players.'),
        toggle('showAnswersToPlayers', 'Show correct answers on participants\' screens', 'Turn off for exams where you don\'t want answers shared.'),
        el('div', { class: 'eyebrow', style: { marginTop: '16px', marginBottom: '4px' }, text: 'Flow' }),
        toggle('autoReveal', 'Reveal early when everyone has answered', 'Skip the rest of the timer once all connected players answer.'),
        toggle('shuffleQuestions', 'Shuffle question order', 'A new random order every time you go live.'),
        toggle('shuffleOptions', 'Shuffle answer options', 'Mixes up option order (True/False stays as is).'),
        toggle('allowLateJoin', 'Allow joining after the quiz starts', 'Late players start with 0 points.'),
      ),
      el('label', { class: 'field' }, el('span', { text: 'Maximum participants' }),
        el('input', { class: 'input', type: 'number', min: 2, max: 1000, value: s.maxPlayers, onchange: (e) => { s.maxPlayers = Math.max(2, Math.min(1000, Number(e.target.value) || 300)); e.target.value = s.maxPlayers; markDirty(); } })),
    ),
    foot: el('button', { class: 'btn primary', text: 'Done', onclick: (e) => e.target.closest('.modal-backdrop').querySelector('[aria-label="Close"]').click() }),
  });
}

// ---------- import ----------
function openImport() {
  openImportDialog((found, defaults, stats) => {
    undoStack = { questions: JSON.parse(JSON.stringify(quiz.questions)), active };
    const onlyBlank = quiz.questions.length === 1 && !quiz.questions[0].text.trim() && quiz.questions[0].options.every((o) => !o.trim());
    const start = onlyBlank ? 0 : quiz.questions.length;
    if (onlyBlank) quiz.questions = [];
    for (const f of found) {
      const scored = ['single', 'multi', 'truefalse', 'short'].includes(f.type);
      quiz.questions.push({
        ...blankQuestion(f.type),
        text: f.text,
        options: f.options.length ? f.options : (f.type === 'short' ? [] : ['', '', '', '']),
        correct: f.correct,
        accepted: f.accepted,
        explanation: f.explanation,
        timeLimit: defaults.timeLimit,
        points: scored ? defaults.points : 0,
        type: f.type,
      });
    }
    if (quiz.questions.length > 300) quiz.questions.length = 300;
    if ((!quiz.title || /^Untitled/.test(quiz.title)) && found.length) {
      quiz.title = `Imported quiz (${found.length} questions)`;
      $('#title').value = quiz.title;
    }
    active = start;
    markDirty();
    renderTabs();
    renderPanel();

    let msg = `Added ${stats.total} question${stats.total === 1 ? '' : 's'}` +
      (stats.needsReview ? ` · ${stats.needsReview} need a check (marked with an orange dot)` : ' · every question has an answer');
    if (stats.usedOcr) msg += ' · text was read from images, so check the spelling';
    if (stats.errors?.length) msg += ` · skipped: ${stats.errors.join(' ')}`;
    showImportBanner(msg);
  });
}

function showImportBanner(msg) {
  document.querySelector('#import-banner')?.remove();
  const banner = el('div', { id: 'import-banner', class: 'notice info row', style: { marginBottom: '14px' } },
    icon('info', 16), el('span', { class: 'grow', text: msg }),
    el('button', {
      class: 'btn sm', text: 'Undo import', onclick: () => {
        if (!undoStack) return;
        quiz.questions = undoStack.questions;
        active = undoStack.active;
        undoStack = null;
        markDirty(); renderTabs(); renderPanel();
        banner.remove();
        toast('Import undone');
      },
    }),
    el('button', { class: 'btn ghost sm icon', 'aria-label': 'Dismiss', onclick: () => banner.remove() }, icon('x', 15)),
  );
  $('.editor').before(banner);
}

// ---------- go live ----------
async function goLive(e) {
  const btn = e.currentTarget;
  if (!quiz.questions.length) return toast('Add at least one question first.', 'bad');
  const noAnswer = quiz.questions.filter((q) => (q.type === 'short' ? !q.accepted.length : ['single', 'multi', 'truefalse'].includes(q.type) && !q.correct.length)).length;
  const empty = quiz.questions.filter((q) => !q.text.trim()).length;
  if (noAnswer || empty) {
    const parts = [];
    if (empty) parts.push(`${empty} question${empty > 1 ? 's have' : ' has'} no text`);
    if (noAnswer) parts.push(`${noAnswer} question${noAnswer > 1 ? 's have' : ' has'} no correct answer marked (nobody can score on ${noAnswer > 1 ? 'them' : 'it'})`);
    if (!(await confirmDialog(parts.join(' and ') + '. Go live anyway?', { okText: 'Go live anyway' }))) return;
  }
  btn.disabled = true;
  btn.lastChild.textContent = 'Starting…';
  try {
    dirty = true;
    await save();
    if (dirty) throw new Error('Could not save your latest changes.');
    const { code } = await api('/api/sessions', { method: 'POST', body: { quizId: quiz.id } });
    location.href = '/host/' + code;
  } catch (err) {
    toast(err.message, 'bad');
    btn.disabled = false;
    btn.lastChild.textContent = 'Go live';
  }
}

// ---------- init ----------
async function init() {
  const user = await getMe();
  if (!user) { location.href = '/?next=' + encodeURIComponent(location.pathname + location.search); return; }
  await renderHeader({ user });
  renderFooter();
  mountAds();
  if (!quizId) { location.href = '/dashboard'; return; }

  ({ quiz } = await api(`/api/quizzes/${encodeURIComponent(quizId)}`));
  quiz.questions.forEach((q) => { q.accepted ||= []; q.correct ||= []; q.options ||= []; });
  setTheme(quiz.theme);
  document.title = `${quiz.title} – Edit`;
  const title = $('#title');
  title.value = quiz.title;
  title.addEventListener('input', () => { quiz.title = title.value; markDirty(); });

  const withIcon = (sel, name) => $(sel).prepend(icon(name, 15));
  withIcon('#back-btn', 'arrow-left'); withIcon('#settings-btn', 'sliders'); withIcon('#import-btn', 'upload');
  withIcon('#live-btn', 'play'); withIcon('#add-btn', 'plus'); withIcon('#import-btn-2', 'upload');
  const cfg = await getConfig();
  categories = cfg.categories || [];
  minPublic = cfg.minPublicQuestions || 3;
  renderShareBtn();
  $('#share-btn').addEventListener('click', openSharing);
  if (params.get('copied') === '1') toast('Copied into your quizzes. It is private until you share it.', 'good');
  $('#add-btn').addEventListener('click', () => addQuestion());
  $('#import-btn').addEventListener('click', openImport);
  $('#import-btn-2').addEventListener('click', openImport);
  $('#settings-btn').addEventListener('click', openSettings);
  $('#live-btn').addEventListener('click', goLive);
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); dirty = true; save(); }
  });

  setSaveState('Saved', true);
  renderTabs();
  renderPanel();
  if (params.get('import') === '1') {
    history.replaceState(null, '', `/editor?id=${encodeURIComponent(quiz.id)}`);
    openImport();
  } else if (params.get('copied')) {
    history.replaceState(null, '', `/editor?id=${encodeURIComponent(quiz.id)}`);
  }
}

init().catch((err) => toast(err.message, 'bad'));
