import { api, getMe, renderHeader, renderFooter, mountAds, toast, el, $, modal, confirmDialog, fmtDate, THEMES, uid, icon } from './common.js';

const PHASE_LABEL = { lobby: 'In lobby', question: 'Question open', reveal: 'Showing answer', leaderboard: 'Leaderboard', ended: 'Ended' };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

async function goLive(quizId, btn) {
  if (btn) { btn.disabled = true; btn.lastChild.textContent = 'Starting…'; }
  try {
    const { code } = await api('/api/sessions', { method: 'POST', body: { quizId } });
    location.href = '/host/' + code;
  } catch (err) {
    toast(err.message, 'bad');
    if (btn) { btn.disabled = false; btn.lastChild.textContent = 'Go live'; }
  }
}

async function createQuiz(kind) {
  const base = { title: 'Untitled quiz', questions: [] };
  if (kind === 'poll') {
    Object.assign(base, {
      title: 'Untitled poll',
      settings: { showLeaderboard: false, speedBonus: false },
      questions: [{ id: uid(), type: 'poll', text: '', options: ['', ''], timeLimit: 0 }],
    });
  } else if (kind === 'blank') {
    base.questions = [{ id: uid(), type: 'single', text: '', options: ['', '', '', ''], correct: [], timeLimit: 30, points: 1000 }];
  }
  const { quiz } = await api('/api/quizzes', { method: 'POST', body: base });
  location.href = `/editor?id=${quiz.id}${kind === 'pdf' ? '&import=1' : ''}`;
}
const create = (kind) => () => createQuiz(kind).catch((e) => toast(e.message, 'bad'));

function openCreate() {
  const option = (ico, title, desc, kind) => el('button', {
    class: 'create-option',
    onclick: async (e) => {
      e.currentTarget.disabled = true;
      try { await createQuiz(kind); } catch (err) { toast(err.message, 'bad'); e.currentTarget.disabled = false; }
    },
  }, el('span', { class: 'ico' }, icon(ico, 18)), el('b', { text: title }), el('span', { class: 'muted small', text: desc }));

  modal({
    title: 'New',
    wide: true,
    body: el('div', { class: 'create-options' },
      option('upload', 'Quiz from a file', 'PDF, photo, screenshot, Word, PowerPoint or Excel. The questions are read for you and can be edited after.', 'pdf'),
      option('pencil', 'Blank quiz', 'Write your own questions, options and answers.', 'blank'),
      option('chart', 'Live poll', 'Ask for opinions. No right answers or scores, just live results.', 'poll'),
    ),
  });
}

function quizCard(q) {
  const [color] = THEMES[q.theme] || THEMES.violet;
  const liveBtn = el('button', {
    class: 'btn primary sm', disabled: !q.questionCount, title: q.questionCount ? 'Start a live session' : 'Add questions first',
    onclick: (e) => goLive(q.id, e.currentTarget),
  }, icon('play', 14), el('span', { text: 'Go live' }));
  return el('div', { class: 'card quiz-card' },
    el('div', { class: 'body' },
      el('div', { class: 'top' },
        el('span', { class: 'dot', style: { background: color } }),
        el('span', { class: 'small muted', text: plural(q.questionCount, 'question') }),
        el('span', { class: 'grow' }),
        q.visibility === 'public'
          ? (q.hidden
            ? el('span', { class: 'pill warn', title: 'Taken off Explore after reports. Contact the site owner.', text: 'Under review' })
            : el('a', { class: 'pill public', href: `/q/${encodeURIComponent(q.id)}`, title: `Public · ${q.attempts} plays · ${q.copies} uses` }, icon('globe', 12), 'Public'))
          : null),
      el('h3', { text: q.title }),
      q.description ? el('p', { class: 'muted small', style: { margin: '0 0 6px' }, text: q.description.slice(0, 120) }) : null,
      el('div', { class: 'meta' }, `Edited ${fmtDate(q.updatedAt)}`, q.timesHosted ? ` · run ${q.timesHosted} time${q.timesHosted === 1 ? '' : 's'}` : ''),
    ),
    el('div', { class: 'actions' },
      liveBtn,
      el('a', { class: 'btn sm', href: `/editor?id=${encodeURIComponent(q.id)}`, text: 'Edit' }),
      el('span', { class: 'grow' }),
      el('button', {
        class: 'btn sm ghost icon', title: 'Duplicate', 'aria-label': `Duplicate ${q.title}`, onclick: async () => {
          try { await api(`/api/quizzes/${q.id}/duplicate`, { method: 'POST' }); toast('Copy created', 'good'); load(); } catch (err) { toast(err.message, 'bad'); }
        },
      }, icon('copy', 15)),
      el('button', {
        class: 'btn sm ghost icon danger', title: 'Delete', 'aria-label': `Delete ${q.title}`, onclick: async () => {
          if (!(await confirmDialog(`Delete "${q.title}"? This can't be undone.`, { okText: 'Delete', danger: true }))) return;
          try { await api(`/api/quizzes/${q.id}`, { method: 'DELETE' }); toast('Deleted'); load(); } catch (err) { toast(err.message, 'bad'); }
        },
      }, icon('trash', 15)),
    ),
  );
}

async function openResult(id) {
  const { result: r } = await api(`/api/results/${encodeURIComponent(id)}`);
  const scored = r.questions.filter((q) => q.scored).length;
  modal({
    title: r.title,
    wide: true,
    body: el('div', {},
      el('p', { class: 'muted small', text: `${new Date(r.endedAt).toLocaleString()} · ${plural(r.playerCount, 'participant')} · ${plural(r.questionCount, 'question')} · code ${r.code}` }),
      el('div', { class: 'leaderboard', style: { maxWidth: 'none' } }, r.leaderboard.map((p, i) => el('div', { class: 'lb-row', style: { animationDelay: `${Math.min(i, 15) * 0.025}s` } },
        el('span', { class: 'rk', 'data-rank': p.rank, text: p.rank }),
        el('span', { class: 'nm', text: p.name }),
        scored ? el('span', { class: 'small muted', text: `${p.correct}/${scored} correct` }) : null,
        el('span', { class: 'sc', text: p.score.toLocaleString() })))),
      r.questions.length ? el('details', { style: { marginTop: '18px' } },
        el('summary', { style: { cursor: 'pointer', fontWeight: 550 }, text: 'Question breakdown' }),
        el('ol', { class: 'small', style: { marginTop: '10px' } }, r.questions.map((q) => el('li', { style: { marginBottom: '6px' } },
          q.text || '(no text)', ' ',
          el('span', { class: 'muted', text: q.scored ? `· ${q.correctCount} of ${q.answered} correct` : `· ${plural(q.answered, 'response')}` }))))) : null,
    ),
    foot: [
      el('a', { class: 'btn primary', href: `/api/results/${encodeURIComponent(r.id)}/results.csv` }, icon('download', 15), 'Download CSV'),
    ],
  });
}

function resultItem(r) {
  return el('div', { class: 'result-item' },
    el('div', { class: 'grow', style: { minWidth: '200px' } },
      el('div', { style: { fontWeight: 550 }, text: r.title }),
      el('div', { class: 'small muted', text: `${fmtDate(r.endedAt)} · ${plural(r.playerCount, 'player')} · ${plural(r.questionCount, 'question')}` }),
    ),
    el('div', { class: 'winners' }, r.winners.map((w, i) => el('span', { class: 'pill', title: `${w.score.toLocaleString()} points` }, el('b', { text: `${i + 1}.` }), w.name))),
    el('button', { class: 'btn sm', onclick: () => openResult(r.id).catch((e) => toast(e.message, 'bad')) }, icon('trophy', 14), 'Standings'),
    el('a', { class: 'btn sm ghost icon', href: `/api/results/${encodeURIComponent(r.id)}/results.csv`, title: 'Download CSV', 'aria-label': `Download CSV of ${r.title}` }, icon('download', 15)),
    el('button', {
      class: 'btn sm ghost icon danger', title: 'Delete', 'aria-label': `Delete results of ${r.title}`, onclick: async () => {
        if (!(await confirmDialog(`Delete the saved results of "${r.title}" (${fmtDate(r.endedAt)})? This can't be undone.`, { okText: 'Delete', danger: true }))) return;
        try { await api(`/api/results/${encodeURIComponent(r.id)}`, { method: 'DELETE' }); load(); } catch (err) { toast(err.message, 'bad'); }
      },
    }, icon('trash', 15)),
  );
}

async function load() {
  const [{ quizzes, live }, { results }] = await Promise.all([api('/api/quizzes'), api('/api/results')]);
  $('#results-wrap').hidden = !results.length;
  $('#results-list').replaceChildren(...results.map(resultItem));

  $('#live-wrap').hidden = !live.length;
  $('#live-list').replaceChildren(...live.map((s) => el('div', { class: 'card live-item' },
    el('span', { class: s.phase === 'ended' ? 'pill' : 'pill live', text: PHASE_LABEL[s.phase] || s.phase }),
    el('b', { style: { fontWeight: 600 }, text: s.title }),
    el('span', { class: 'muted small', text: `Code ${s.code} · ${plural(s.players, 'player')}` }),
    el('span', { class: 'grow' }),
    el('a', { class: 'btn sm primary', href: '/host/' + s.code, text: s.phase === 'ended' ? 'View results' : 'Open host screen' }),
  )));

  const list = $('#quiz-list');
  if (!quizzes.length) {
    list.replaceChildren(el('div', { class: 'card empty view-enter' },
      el('div', { class: 'big' }, icon('file', 22)),
      el('h2', { text: 'Create your first quiz' }),
      el('p', { class: 'muted', text: 'Upload a question paper (PDF, photo, Word, PowerPoint or Excel) and the questions are filled in for you. Or start from a blank quiz.' }),
      el('div', { class: 'row', style: { justifyContent: 'center' } },
        el('button', { class: 'btn primary', onclick: create('pdf') }, icon('upload', 15), 'Import a file'),
        el('button', { class: 'btn', onclick: create('blank') }, icon('pencil', 15), 'Start blank'),
      ),
    ));
    return;
  }
  list.replaceChildren(el('div', { class: 'quiz-grid' }, quizzes.map(quizCard)));
}

async function init() {
  const user = await getMe();
  if (!user) { location.href = '/?next=/dashboard'; return; }
  await renderHeader({ user });
  renderFooter();
  mountAds();
  $('#head-actions').replaceChildren(
    el('button', { class: 'btn', onclick: create('pdf') }, icon('upload', 15), 'Import file'),
    el('button', { class: 'btn primary', onclick: openCreate }, icon('plus', 15), 'New'),
  );
  await load();
}

init().catch((err) => toast(err.message, 'bad'));
