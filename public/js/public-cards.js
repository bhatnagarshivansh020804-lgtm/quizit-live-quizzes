// Cards for public quizzes (home page and Explore page) and the "use this quiz" action.
import { api, el, icon, toast, THEMES, getMe } from './common.js';

const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;

export function pubCard(q, i = 0) {
  const [color] = THEMES[q.theme] || THEMES.violet;
  const url = `/q/${encodeURIComponent(q.id)}`;
  return el('article', { class: 'pub-card', style: { '--c': color, animationDelay: `${Math.min(i, 12) * 0.03}s` } },
    el('a', { href: url, style: { color: 'inherit', display: 'contents' } },
      el('div', { class: 'band' },
        el('span', { class: 'tag', text: q.category || 'Quiz' }),
        el('span', { class: 'qn', text: `${q.questionCount} Qs` })),
      el('div', { class: 'body' },
        el('h3', { text: q.title }),
        q.description ? el('p', { class: 'desc', text: q.description }) : null),
      el('div', { class: 'meta' },
        q.author ? el('span', { text: `by ${q.author}` }) : null,
        el('span', {}, icon('play', 13), plural(q.attempts, 'play')),
        q.copies ? el('span', {}, icon('copy', 13), plural(q.copies, 'use')) : null)),
    el('div', { class: 'acts' },
      el('a', { class: 'btn sm primary', href: url + '#practice' }, icon('play', 14), 'Practice'),
      el('button', { class: 'btn sm', title: 'Copy into your quizzes to edit or host live', onclick: (e) => useQuiz(q.id, e.currentTarget) }, icon('copy', 14), 'Use')),
  );
}

// Copy a public quiz into the signed-in host's account, then open it (or go live straight away)
export async function useQuiz(id, btn, { live = false } = {}) {
  const user = await getMe();
  if (!user) {
    location.href = '/?next=' + encodeURIComponent(`/q/${id}?${live ? 'live' : 'use'}=1`);
    return;
  }
  if (btn) btn.disabled = true;
  try {
    const { quiz } = await api(`/api/public/quizzes/${encodeURIComponent(id)}/copy`, { method: 'POST' });
    if (live) {
      const { code } = await api('/api/sessions', { method: 'POST', body: { quizId: quiz.id } });
      location.href = '/host/' + code;
    } else {
      location.href = `/editor?id=${encodeURIComponent(quiz.id)}&copied=1`;
    }
  } catch (err) {
    toast(err.message, 'bad');
    if (btn) btn.disabled = false;
  }
}

export function emptyExplore(text) {
  return el('div', { class: 'card empty', style: { gridColumn: '1 / -1' } },
    el('div', { class: 'big' }, icon('search', 22)),
    el('h2', { text: 'Nothing here yet' }),
    el('p', { class: 'muted', text }));
}
