import { api, getConfig, getMe, renderHeader, renderFooter, mountAds, toast, el, $, icon, loader } from './common.js';
import { pubCard, emptyExplore } from './public-cards.js';

const params = new URLSearchParams(location.search);
const PAGE = 24;
const state = { q: params.get('q') || '', category: params.get('category') || '', sort: params.get('sort') === 'new' ? 'new' : 'popular', offset: 0 };
let seq = 0;

async function load(append = false) {
  const my = ++seq;
  if (!append) { state.offset = 0; $('#grid').replaceChildren(loader('Finding quizzes…')); }
  const qs = new URLSearchParams({ q: state.q, category: state.category, sort: state.sort, limit: PAGE, offset: state.offset });
  const { quizzes, total } = await api('/api/public/quizzes?' + qs);
  if (my !== seq) return; // a newer search started
  const start = state.offset;
  // one ad spot after the 8th card, then after every 12 more (only between cards, never inside one)
  const cards = quizzes.flatMap((q, i) => {
    const n = start + i + 1;
    const card = pubCard(q, i);
    return n % 12 === 8 ? [card, el('div', { class: 'ad-infeed' }, el('div', { class: 'ad-slot content', 'data-slot': 'content' }))] : [card];
  });
  if (append) $('#grid').append(...cards); else $('#grid').replaceChildren(...cards);
  if (!total) $('#grid').replaceChildren(emptyExplore(state.q || state.category ? 'No public quizzes match. Try another word or subject.' : 'No one has shared a quiz yet. Make yours public from its settings and it will show up here.'));
  state.offset += quizzes.length;
  mountAds($('#grid'));
  $('#more').hidden = state.offset >= total;
  $('#total').textContent = total ? `${total.toLocaleString()} quiz${total === 1 ? '' : 'zes'}` : '';
  const url = new URLSearchParams();
  if (state.q) url.set('q', state.q);
  if (state.category) url.set('category', state.category);
  if (state.sort !== 'popular') url.set('sort', state.sort);
  history.replaceState(null, '', '/explore' + (url.size ? '?' + url : ''));
}

function renderChips(categories) {
  const chip = (label, value) => el('button', {
    class: 'chip', type: 'button', 'aria-pressed': String(state.category === value), text: label,
    onclick: (e) => {
      state.category = value;
      const me = e.currentTarget;
      $('#chips').querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === me)));
      load().catch((err) => toast(err.message, 'bad'));
    },
  });
  $('#chips').replaceChildren(chip('All', ''), ...categories.map((c) => chip(c, c)));
}

async function loadAdmin() {
  const { quizzes } = await api('/api/admin/reported');
  $('#admin-wrap').hidden = !quizzes.length;
  $('#admin-list').replaceChildren(...quizzes.map((q) => el('div', { class: 'result-item' },
    el('div', { class: 'grow' },
      el('a', { href: `/q/${q.id}`, style: { fontWeight: 600 }, text: q.title }),
      el('div', { class: 'small muted', text: `${q.reports.length} report${q.reports.length === 1 ? '' : 's'}${q.reports.length ? ': ' + q.reports.slice(0, 3).join(' · ') : ''}` })),
    el('span', { class: q.hidden ? 'pill warn' : 'pill', text: q.hidden ? 'Hidden' : 'Listed' }),
    el('button', {
      class: 'btn sm', text: q.hidden ? 'Restore' : 'Hide', onclick: async () => {
        await api(`/api/admin/quizzes/${q.id}/hidden`, { method: 'POST', body: { hidden: !q.hidden } });
        loadAdmin(); load();
      },
    }))));
}

async function init() {
  const [cfg, user] = await Promise.all([getConfig(), getMe()]);
  await renderHeader({ user });
  renderFooter();
  mountAds();
  $('#search-form').prepend(icon('search', 16));
  $('#search').value = state.q;
  $('#sort').value = state.sort;
  renderChips(cfg.categories);

  let t;
  $('#search').addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => { state.q = $('#search').value.trim(); load().catch((e) => toast(e.message, 'bad')); }, 250);
  });
  $('#search-form').addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(t); state.q = $('#search').value.trim(); load(); });
  $('#sort').addEventListener('change', () => { state.sort = $('#sort').value; load(); });
  $('#more').addEventListener('click', () => load(true).catch((e) => toast(e.message, 'bad')));
  await load();
  if (user?.isAdmin) loadAdmin().catch(() => {});
}

init().catch((err) => toast(err.message, 'bad'));
