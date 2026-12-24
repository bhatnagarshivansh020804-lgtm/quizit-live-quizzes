// Shared helpers for every page. All user text is inserted with textContent (never innerHTML).

export const LETTERS = 'ABCDEFGHIJ';
export const TYPE_INFO = {
  single: { label: 'Single choice', short: 'Single', icon: 'single' },
  multi: { label: 'Multiple correct', short: 'Multiple', icon: 'multi' },
  truefalse: { label: 'True / False', short: 'True/False', icon: 'swap' },
  poll: { label: 'Poll', short: 'Poll', icon: 'chart' },
  short: { label: 'Type answer', short: 'Typed', icon: 'keyboard' },
  open: { label: 'Word cloud', short: 'Word cloud', icon: 'cloud' },
};
// Theme accent colours (first value is used; the second is kept for older saved quizzes)
export const THEMES = {
  violet: ['#5b4bd1', '#5b4bd1'],
  ocean: ['#1f6fb8', '#1f6fb8'],
  sunset: ['#c4532a', '#c4532a'],
  forest: ['#2a7a4b', '#2a7a4b'],
  rose: ['#b8386f', '#b8386f'],
  slate: ['#3d4655', '#3d4655'],
};

// ---------- icons (24×24 line icons, drawn for this app) ----------
const ICONS = {
  upload: '<path d="M12 15V4"/><path d="m7 9 5-5 5 5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  download: '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  'arrow-left': '<path d="M19 12H5"/><path d="m11 6-6 6 6 6"/>',
  'arrow-right': '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  'arrow-up': '<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>',
  'arrow-down': '<path d="M12 5v14"/><path d="m6 13 6 6 6-6"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  play: '<path d="M8 5.5v13l10-6.5z"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5v1a3 3 0 0 0 3 3M16 6h3v1a3 3 0 0 1-3 3"/><path d="M12 13v4M8.5 20h7M10 17h4"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="m8.2 10.8 7.6-4.1M8.2 13.2l7.6 4.1"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  chart: '<path d="M4 20h16"/><path d="M7 16v-5M12 16V6M17 16v-8"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
  slides: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v3M8 20h8M7 9h6M7 12h10"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.5 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.5-3.5-8.5s1-5.9 3.5-8.5z"/>',
  scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  single: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none"/>',
  multi: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  swap: '<path d="M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7.5 14h9"/>',
  cloud: '<path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5a4.25 4.25 0 0 1-.5 8.5z"/>',
  flame: '<path d="M12 21a6 6 0 0 0 6-6c0-4-3-6-4-10-2 2-3 4-3 6-1-1-1.5-2-1.5-3C7 10 6 12.5 6 15a6 6 0 0 0 6 6z"/>',
  hourglass: '<path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/>',
  'eye-off': '<path d="M3 3l18 18"/><path d="M10.6 6.1A9.5 9.5 0 0 1 12 6c5 0 8.5 4.5 9.5 6a17 17 0 0 1-2.8 3.2M6.6 7.6C4.6 8.9 3.2 10.8 2.5 12c1 1.5 4.5 6 9.5 6 1.6 0 3-.4 4.3-1.1"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  dots: '<circle cx="5" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="19" cy="12" r="1.2" fill="currentColor"/>',
};
const SVG_NS = 'http://www.w3.org/2000/svg';
export function icon(name, size = 16) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'i');
  svg.innerHTML = ICONS[name] || ''; // constant strings defined above, never user input
  return svg;
}
export function logoMark(size = 26) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 32 32');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'logo-mark');
  // rounded tile with the brand "!" (constant markup)
  svg.innerHTML = '<defs><linearGradient id="qz-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6a5cff"/><stop offset="1" stop-color="#e0459b"/></linearGradient></defs>'
    + '<rect width="32" height="32" rx="9" fill="url(#qz-g)"/>'
    + '<g class="logo-bang"><rect x="13.4" y="6.5" width="5.2" height="13" rx="2.6" fill="#fff"/><circle cx="16" cy="24.4" r="2.7" fill="#ffd166"/></g>';
  return svg;
}

// The name with its "!" drawn as a glyph that can flip into an "i" (Quiz!t ↔ Quizit)
export function wordmark(name, { spin = false } = {}) {
  const wrap = el('span', { class: 'wordmark' + (spin ? ' spin' : ''), 'aria-label': name, role: 'img' });
  String(name).split('!').forEach((part, i, parts) => {
    if (part) wrap.append(el('span', { 'aria-hidden': 'true', text: part }));
    if (i < parts.length - 1) wrap.append(el('span', { class: 'bang', 'aria-hidden': 'true' }));
  });
  return wrap;
}

// Brand loader: the "!" keeps turning into an "i" and back
export function loader(text = '') {
  return el('div', { class: 'qz-loader', role: 'status' },
    el('span', { class: 'wordmark spin', 'aria-hidden': 'true' }, el('span', { text: 'Quiz' }), el('span', { class: 'bang' }), el('span', { text: 't' })),
    el('span', { class: 'qz-loader-text', text: text || 'Loading…' }));
}

// Replace a container's content with a short fade-in (used between quiz phases)
export function swap(container, ...nodes) {
  container.replaceChildren(...nodes);
  for (const n of nodes) {
    if (!(n instanceof Element)) continue;
    n.classList.remove('view-enter');
    void n.offsetWidth; // restart the animation
    n.classList.add('view-enter');
  }
}
export const TIME_LIMITS = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 300];

export function fmtTime(sec) {
  if (!sec) return 'No timer';
  return sec < 60 ? `${sec} sec` : `${sec / 60} min`;
}

// ---------- DOM ----------
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === undefined || c === null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------- API ----------
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401 && !path.startsWith('/api/auth')) {
    location.href = '/?next=' + encodeURIComponent(location.pathname + location.search);
    throw new Error('Please sign in.');
  }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

let configPromise;
export function getConfig() {
  configPromise ||= window.QZ_CONFIG ? Promise.resolve(window.QZ_CONFIG) : api('/api/config');
  return configPromise;
}

export async function getMe() {
  const { user } = await api('/api/me');
  return user;
}

// ---------- toasts ----------
export function toast(msg, kind = '') {
  let box = $('.toasts');
  if (!box) { box = el('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(box); }
  const t = el('div', { class: 'toast ' + kind },
    kind === 'good' ? icon('check') : kind === 'bad' ? icon('info') : null, el('span', { text: msg }));
  box.append(t);
  setTimeout(() => { t.classList.add('leaving'); setTimeout(() => t.remove(), 220); }, kind === 'bad' ? 5000 : 3000);
}

// ---------- modal ----------
export function modal({ title, body, foot, wide = false, onClose } = {}) {
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    backdrop.classList.add('leaving');
    setTimeout(() => backdrop.remove(), 180);
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const box = el('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    el('div', { class: 'modal-head' }, el('h2', { text: title }), el('button', { class: 'btn ghost icon', 'aria-label': 'Close', onclick: close }, icon('x', 18))),
    el('div', { class: 'modal-body' }, body),
    foot ? el('div', { class: 'modal-foot' }, foot) : null,
  );
  const backdrop = el('div', { class: 'modal-backdrop', onmousedown: (e) => { if (e.target === backdrop) close(); } }, box);
  document.body.append(backdrop);
  document.addEventListener('keydown', onKey);
  return { close, box };
}

export function confirmDialog(message, { okText = 'OK', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; m.close(); resolve(v); } };
    const m = modal({
      title: 'Please confirm',
      body: el('p', { text: message }),
      foot: [
        el('button', { class: 'btn', text: 'Cancel', onclick: () => finish(false) }),
        el('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), text: okText, onclick: () => finish(true) }),
      ],
      onClose: () => { if (!done) { done = true; resolve(false); } },
    });
  });
}

// ---------- header / footer ----------
function initials(name) {
  return (name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
}

export function avatar(user) {
  const a = el('span', { class: 'avatar', title: user.name });
  if (user.picture) a.append(el('img', { src: user.picture, alt: '', referrerpolicy: 'no-referrer' }));
  else a.textContent = initials(user.name);
  return a;
}

export async function renderHeader({ user, extra } = {}) {
  const cfg = await getConfig();
  document.title = document.title.replace('{app}', cfg.appName);
  $$('[data-app-name]').forEach((n) => { n.textContent = cfg.appName; });
  const host = $('#app-header');
  if (!host) return;
  const right = el('div', { class: 'row', style: { marginLeft: 'auto' } });
  if (extra) right.append(...[].concat(extra));
  if (user) {
    const here = location.pathname;
    right.append(
      el('nav', { class: 'top-nav', 'aria-label': 'Main' },
        el('a', { href: '/dashboard', class: here === '/dashboard' ? 'active' : '', text: 'My quizzes' }),
        el('a', { href: '/explore', class: here === '/explore' ? 'active' : '', text: 'Explore' }),
        el('a', { href: '/join', text: 'Join' }),
        user.isAdmin ? el('a', { href: '/admin/feedback', class: here === '/admin/feedback' ? 'active' : '', text: 'Inbox' }) : null),
      el('div', { class: 'user-chip' }, avatar(user), el('span', { class: 'user-name', text: user.name })),
      el('button', { class: 'btn ghost icon sm', title: 'Sign out', 'aria-label': 'Sign out', onclick: logout }, icon('logout', 17)),
    );
  } else {
    right.append(
      el('nav', { class: 'top-nav', 'aria-label': 'Main' }, el('a', { href: '/explore', class: location.pathname === '/explore' ? 'active' : '', text: 'Explore quizzes' })),
      el('a', { class: 'btn sm', href: '/join', text: 'Join a session' }));
  }
  host.replaceChildren(el('header', { class: 'app-header' },
    el('div', { class: 'inner' },
      el('a', { class: 'logo', href: '/' }, logoMark(), wordmark(cfg.appName)),
      right,
    ),
  ));
}

export async function renderFooter() {
  const cfg = await getConfig();
  const host = $('#app-footer');
  if (!host) return;
  host.replaceChildren(el('footer', { class: 'app-footer' },
    el('div', { class: 'inner' },
      el('span', { class: 'logo sm' }, logoMark(18), wordmark(cfg.appName)),
      el('span', { class: 'grow' }),
      el('a', { href: '/explore', text: 'Explore quizzes' }),
      el('a', { href: '/join', text: 'Join a session' }),
      el('a', { href: '#feedback', onclick: (e) => { e.preventDefault(); import('./feedback.js').then((m) => m.openFeedback()); }, text: 'Feedback' }),
      el('a', { href: '/privacy', text: 'Privacy' }),
      el('a', { href: '/terms', text: 'Terms' }),
      el('span', { text: `© ${new Date().getFullYear()}` }),
    ),
  ));
}

export async function logout() {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  try { window.google?.accounts?.id?.disableAutoSelect(); } catch { /* ignore */ }
  location.href = '/';
}

// ---------- ads ----------
// Ads only ever go into elements with class "ad-slot": the side rail, the page bottom, and
// "content" spots between sections of browsing pages (home, Explore, results screens).
// Never inside a question, next to answer buttons, or on the projector.
//   side:    300×600 on tall screens, else 300×250 (wide screens only)
//   bottom:  728×90 on wide screens, 468×60 on tablets, 320×100 on phones
//   content: 336×280, or 300×250 on phones
let adScriptLoaded = false;
const mq = (q) => window.matchMedia(q).matches;
// sizes are picked from the room the slot actually has, so an ad is never cut off
function adSize(kind, slot) {
  const room = (slot.parentElement?.clientWidth || window.innerWidth) || 320;
  if (kind === 'side') return mq('(min-height: 820px)') ? [300, 600] : [300, 250];
  if (kind === 'content') return room >= 336 ? [336, 280] : [300, 250];
  if (room >= 728) return [728, 90];
  if (room >= 468 && !mq('(max-width: 520px)')) return [468, 60];
  return [320, 100];
}
export async function mountAds(root = document) {
  const cfg = await getConfig();
  const slots = $$('.ad-slot:not([data-mounted])', root);
  for (const slot of slots) {
    slot.dataset.mounted = '1';
    const kind = slot.dataset.slot; // "side" | "bottom" | "content"
    const slotId = kind === 'side' ? cfg.ads.slotSide : kind === 'content' ? (cfg.ads.slotContent || cfg.ads.slotBottom) : cfg.ads.slotBottom;
    const [w, h] = adSize(kind, slot);
    if (!cfg.ads.client || !slotId) {
      if (cfg.devLogin) {
        slot.append(el('span', { class: 'ad-label', text: 'Advertisement' }),
          el('div', { class: 'ad-placeholder', style: { width: w + 'px', height: h + 'px' }, title: 'Shown only in developer mode. Set ADSENSE_CLIENT and slot IDs in .env to show Google ads here.' },
            el('span', { text: `Ad ${w}×${h}` })));
      } else {
        slot.closest('.ad-bottom-wrap')?.setAttribute('hidden', '');
        slot.hidden = true;
      }
      continue;
    }
    if (!adScriptLoaded) {
      adScriptLoaded = true;
      const s = document.createElement('script');
      s.async = true;
      s.crossOrigin = 'anonymous';
      s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(cfg.ads.client)}`;
      document.head.append(s);
    }
    slot.append(el('span', { class: 'ad-label', text: 'Advertisement' }));
    const ins = el('ins', {
      class: 'adsbygoogle',
      style: { display: 'inline-block', width: w + 'px', height: h + 'px' },
      'data-ad-client': cfg.ads.client,
      'data-ad-slot': slotId,
    });
    slot.append(ins);
    try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch { /* ad blockers */ }
  }
}

// ---------- misc ----------
export function fmtDate(ts) {
  const d = new Date(ts);
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} h ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function setTheme(theme) {
  document.body.dataset.theme = THEMES[theme] ? theme : 'violet';
}

export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Link copied', 'good');
  } catch {
    prompt('Copy this:', text);
  }
}

export function qrCanvas(text, size = 220) {
  // qrcode-generator is loaded as a global from /vendor/qrcode.js
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const margin = 2;
  const canvas = el('canvas', { width: (n + margin * 2) * 4, height: (n + margin * 2) * 4, 'aria-label': 'QR code for the join link', role: 'img' });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#111';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect((c + margin) * 4, (r + margin) * 4, 4, 4);
  canvas.style.width = size + 'px';
  canvas.style.height = size + 'px';
  return canvas;
}

// Server clock offset, so countdowns match on every screen.
export function makeClock() {
  let offset = 0;
  return {
    sync(serverNow) { if (serverNow) offset = serverNow - Date.now(); },
    now() { return Date.now() + offset; },
  };
}

export function timerRing() {
  const R = 33;
  const C = 2 * Math.PI * R;
  const wrap = el('div', { class: 'timer', role: 'timer', 'aria-label': 'Time left' });
  wrap.innerHTML = `<svg viewBox="0 0 76 76"><circle class="track" cx="38" cy="38" r="${R}"/><circle class="bar" cx="38" cy="38" r="${R}" stroke-dasharray="${C}" stroke-dashoffset="0"/></svg><div class="val"></div>`;
  const bar = wrap.querySelector('.bar');
  const val = wrap.querySelector('.val');
  return {
    el: wrap,
    set(remainingMs, totalMs) {
      const secs = Math.max(0, Math.ceil(remainingMs / 1000));
      val.textContent = secs;
      const frac = totalMs ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;
      bar.style.strokeDashoffset = String(C * (1 - frac));
      wrap.classList.toggle('low', secs <= 5);
    },
  };
}
