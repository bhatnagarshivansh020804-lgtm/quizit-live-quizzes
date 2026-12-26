// The pieces every quiz screen is built from: participant, host, projector and practice.
// Screens are built once per question and then updated in place, so options change state
// smoothly instead of the whole page being redrawn.
import { el, icon, LETTERS } from './common.js';

export const KIND = {
  single: 'Choose one', multi: 'Choose all that apply', truefalse: 'True or false',
  poll: 'Poll', short: 'Type the answer', open: 'Your response',
};
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
export function ordinal(n) {
  const t = n % 100;
  return n + (t > 10 && t < 14 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
}

// ---------- movement ----------
// Moves to a new screen: forwards slides in from the right, backwards from the left.
export function slide(host, node, dir = 1) {
  host.classList.add('slides');
  for (const old of [...host.children]) {
    if (calm() || old.classList.contains('slide-out') || !old.offsetHeight) { old.remove(); continue; }
    old.classList.remove('slide-in');
    old.classList.add('slide-out');
    old.style.setProperty('--dir', dir);
    old.inert = true;
    setTimeout(() => old.remove(), 260);
  }
  node.classList.remove('slide-out');
  node.classList.add('slide-in');
  node.style.setProperty('--dir', dir);
  host.append(node);
}

// Counts a number up (or down) to its new value
export function countTo(node, to, { from, ms = 800, delay = 0, format = (n) => n.toLocaleString() } = {}) {
  const start = from ?? node.countValue ?? to;
  node.countValue = to;
  const run = (node.countRun || 0) + 1;
  node.countRun = run;
  node.textContent = format(calm() ? to : start);
  if (start === to || calm()) return;
  const t0 = performance.now() + delay;
  const step = (t) => {
    if (node.countRun !== run) return;
    const k = Math.min(1, Math.max(0, (t - t0) / ms));
    node.textContent = format(Math.round(start + (to - start) * (1 - (1 - k) ** 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  // a page in the background gets no animation frames, but must still end on the right number
  setTimeout(() => { if (node.countRun === run) node.textContent = format(to); }, delay + ms + 80);
}

// ---------- timer ----------
// A bar that drains along the top of the question card, with the seconds beside the question number
export function questionTimer(now) {
  const num = el('b');
  const fill = el('i');
  const badge = el('span', { class: 'qtime', role: 'timer', 'aria-label': 'Seconds left' }, icon('clock', 15), num);
  const bar = el('span', { class: 'qtime-bar', 'aria-hidden': 'true' }, fill);
  let tick = 0;
  const stop = () => { clearInterval(tick); tick = 0; };
  return {
    badge,
    bar,
    start(end, totalMs) {
      stop();
      const update = () => {
        const left = Math.max(0, end - now());
        const secs = String(Math.ceil(left / 1000));
        const low = left <= 5000;
        fill.style.transform = `scaleX(${Math.min(1, left / totalMs)})`;
        badge.classList.toggle('low', low);
        bar.classList.toggle('low', low);
        if (num.textContent !== secs) {
          num.textContent = secs;
          if (low && !calm()) num.animate([{ transform: 'scale(1.35)' }, { transform: 'none' }], { duration: 350, easing: 'ease-out' });
        }
        if (!left) stop();
      };
      badge.hidden = false;
      bar.hidden = false;
      update();
      tick = setInterval(() => { if (badge.isConnected) update(); else stop(); }, 200);
    },
    stop() { stop(); badge.hidden = true; bar.hidden = true; },
  };
}

// ---------- question ----------
export function questionCard(q, { timer = null, tag = null } = {}) {
  const long = q.text.length > 160;
  return el('section', { class: 'qcard' },
    timer?.bar,
    el('div', { class: 'qcard-top' },
      el('span', { class: 'qcard-no' }, `Question ${q.index + 1}`, el('span', { text: ` of ${q.total}` })),
      el('span', { class: 'qcard-kind', text: q.type === 'multi' && q.selectCount > 1 ? `Choose ${q.selectCount}` : KIND[q.type] || '' }),
      tag,
      timer?.badge),
    el('h2', { class: 'qcard-text' + (long ? ' long' : ''), text: q.text }),
    q.image ? el('img', { class: 'qcard-img', src: q.image, alt: '', onerror: (e) => e.target.remove() }) : null);
}

// The options. update() moves them between states:
//   picked: chosen options · locked: no more choosing · key: the right ones (after the reveal)
//   counts: how many people chose each · mine: false on screens that belong to nobody (host, projector)
export function optionList(q, { onPick = null } = {}) {
  const rows = q.options.map((text, i) => {
    const fill = el('span', { class: 'opt-fill' });
    const letter = el('span', { class: 'opt-key', text: q.type === 'truefalse' ? text[0] : LETTERS[i] });
    const note = el('span', { class: 'opt-note' });
    const share = el('span', { class: 'opt-share' });
    const mark = el('span', { class: 'opt-mark' });
    const node = el(onPick ? 'button' : 'div', { class: 'opt', type: onPick ? 'button' : null, 'data-key': LETTERS[i], onclick: onPick ? () => onPick(i) : null },
      fill, letter, el('span', { class: 'opt-body' }, el('span', { class: 'opt-text', text }), note), share, mark);
    node.style.setProperty('--c', `var(--opt-${i % 10})`);
    node.style.setProperty('--i', i);
    return { node, fill, note, share, mark, state: '' };
  });
  const longest = Math.max(0, ...q.options.map((o) => o.length));
  const root = el('div', { class: 'opts' + (longest > 70 ? ' long' : '') }, rows.map((r) => r.node));
  return {
    el: root,
    update({ picked = [], locked = false, key = null, counts = null, showCounts = false }) {
      const keyed = !!key?.length;
      const total = counts ? Math.max(1, counts.reduce((a, b) => a + b, 0)) : 0;
      root.classList.toggle('locked', locked);
      rows.forEach((r, i) => {
        const mine = picked.includes(i);
        const right = keyed && key.includes(i);
        const wrong = keyed && mine && !right;
        const c = r.node.classList;
        c.toggle('picked', mine);
        c.toggle('right', right);
        c.toggle('wrong', wrong);
        c.toggle('faded', keyed ? !right && !wrong : locked && !mine && picked.length > 0 && !counts);
        if (onPick) { r.node.disabled = locked; r.node.setAttribute('aria-pressed', String(mine)); }
        const state = right ? 'check' : wrong ? 'x' : '';
        if (state !== r.state) { r.state = state; r.mark.replaceChildren(...(state ? [icon(state, 20)] : [])); }
        r.note.textContent = keyed && mine ? 'Your answer' : '';
        const pct = counts ? Math.round((counts[i] / total) * 100) : 0;
        r.fill.style.transform = `scaleX(${counts ? counts[i] / total : 0})`;
        r.share.textContent = !counts ? '' : showCounts ? `${counts[i]} · ${pct}%` : `${pct}%`;
      });
    },
  };
}

// ---------- typed answers ----------
export function wordCloud(responses) {
  if (!responses?.length) return el('p', { class: 'muted center', text: 'No responses yet.' });
  const max = Math.max(...responses.map((r) => r.count));
  return el('div', { class: 'word-cloud card' }, responses.map((r, i) => el('span', {
    text: r.text + (r.count > 1 ? ` ×${r.count}` : ''),
    style: { fontSize: `${1 + (r.count / max) * 1.6}em`, color: `var(--opt-${i % 8})`, animationDelay: `${Math.min(i, 20) * 0.03}s` },
  })));
}

export function typedAnswers(responses) {
  if (!responses?.length) return el('p', { class: 'muted center', text: 'Nobody answered this one.' });
  const total = responses.reduce((n, r) => n + r.count, 0);
  return el('div', { class: 'opts' }, responses.slice(0, 12).map((r, i) => {
    const node = el('div', { class: 'opt' + (r.correct ? ' right' : '') },
      el('span', { class: 'opt-fill', style: { transform: `scaleX(${r.count / total})` } }),
      el('span', { class: 'opt-body' }, el('span', { class: 'opt-text', text: r.text })),
      el('span', { class: 'opt-share', text: r.count }),
      el('span', { class: 'opt-mark' }, r.correct ? icon('check', 20) : null));
    node.style.setProperty('--i', i);
    return node;
  }));
}

export function acceptedAnswer(list) {
  return el('div', { class: 'accepted' }, el('span', { text: 'Correct answer' }), el('b', { text: list.join('  /  ') }));
}

export function explanation(text) {
  return el('div', { class: 'explain' }, icon('bulb', 18), el('span', { text }));
}

// ---------- result ----------
const MARKS = { good: 'M15 25.5l6.5 6.5L34 18.5', bad: 'M17 17l14 14M31 17L17 31', neutral: 'M15 25.5l6.5 6.5L34 18.5', late: 'M24 15v10l6 4' };
export function resultBanner({ kind, title, detail, points = 0 }) {
  const ic = el('span', { class: 'rb-icon', 'aria-hidden': 'true' });
  // constant shapes defined above, never user input
  ic.innerHTML = `<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21"/><path pathLength="1" d="${MARKS[kind] || MARKS.neutral}"/></svg>`;
  const pts = points > 0 ? el('span', { class: 'rb-points' }) : null;
  if (pts) countTo(pts, points, { from: 0, delay: 250, format: (n) => `+${n.toLocaleString()}` });
  return el('div', { class: `result-banner ${kind}`, role: 'status' }, ic,
    el('div', { class: 'rb-body' }, el('b', { text: title }), detail ? el('span', { text: detail }) : null), pts);
}

// ---------- progress ----------
// One small segment per question. Finished ones can be opened again; with many questions it is a plain bar.
export function steps(onPick = null) {
  const root = el('div', { class: 'steps' });
  let cells = [];
  return {
    el: root,
    update({ total, current, done = 0, marks = '', canPick = false, pickable = done }) {
      if (total > 25) {
        root.classList.add('plain');
        if (!root.firstChild) root.append(el('i'));
        root.firstChild.style.transform = `scaleX(${(current + 1) / total})`;
        return;
      }
      if (cells.length !== total) {
        cells = Array.from({ length: total }, (_, i) => el(onPick ? 'button' : 'span', { type: onPick ? 'button' : null, onclick: onPick ? () => onPick(i) : null }, el('i')));
        root.replaceChildren(...cells);
      }
      const word = { c: 'correct', w: 'wrong', m: 'not answered', n: 'answered' };
      cells.forEach((cell, i) => {
        cell.className = `step ${i < done ? 'done' : ''} ${i === current ? 'now' : ''} ${marks[i] && marks[i] !== '-' ? 'm-' + marks[i] : ''}`;
        if (!onPick) return;
        cell.disabled = !(canPick && i < pickable);
        cell.setAttribute('aria-label', `Question ${i + 1}${word[marks[i]] ? ', ' + word[marks[i]] : ''}`);
        cell.title = cell.disabled ? '' : `Go to question ${i + 1}`;
      });
    },
  };
}

// ---------- leaderboard ----------
export function withRanks(rows) {
  let rank = 0;
  let prev = null;
  return rows.map((p, i) => {
    if (p.score !== prev) { rank = i + 1; prev = p.score; } // equal scores share a rank
    return { ...p, rank };
  });
}

// move: start from the places before the last question, then let everyone travel to the new ones
export function board(rows, { me = null, move = false, streaks = true, from = 0, to = Infinity } = {}) {
  if (!rows?.length) return el('p', { class: 'muted center', text: 'No players yet.' });
  const list = withRanks(rows).slice(from, to);
  const root = el('div', { class: 'board' });
  list.forEach((p, i) => {
    const climbed = move && p.was !== undefined ? p.was - (from + i) : 0;
    const score = el('span', { class: 'bd-score' });
    const row = el('div', { class: 'bd-row' + (me && p.id === me.id ? ' me' : '') },
      el('span', { class: 'bd-rank', 'data-rank': p.score > 0 ? p.rank : null, text: p.rank }),
      el('span', { class: 'bd-name', text: p.name + (me && p.id === me.id ? ' (you)' : '') }),
      streaks && p.streak >= 3 ? el('span', { class: 'pill warn', title: 'Correct answers in a row' }, icon('flame', 13), p.streak) : null,
      climbed > 0 ? el('span', { class: 'bd-up' }, icon('arrow-up', 13), climbed) : null,
      move && p.gain ? el('span', { class: 'bd-gain', text: `+${p.gain.toLocaleString()}` }) : null,
      score);
    countTo(score, p.score, move && p.gain ? { from: p.score - p.gain, delay: 550, ms: 750 } : {});
    row.style.setProperty('--i', i);
    root.append(row);
    if (climbed && !calm()) {
      const start = Math.min(p.was - from, list.length); // someone new to the list comes up from below it
      if (climbed > 0) row.style.zIndex = 1;
      row.classList.add('moving');
      row.animate([{ transform: `translateY(${(start - i) * 100}%)` }, { transform: 'none' }], { duration: 750, delay: 550, easing: 'cubic-bezier(.3, .8, .2, 1)', fill: 'backwards' });
    }
  });
  if (me && !rows.some((p) => p.id === me.id)) {
    root.append(el('div', { class: 'bd-row me apart' }, el('span', { class: 'bd-rank', text: me.rank }), el('span', { class: 'bd-name', text: `${me.name} (you)` }), el('span', { class: 'bd-score', text: me.score.toLocaleString() })));
  }
  return root;
}

export function podium(top) {
  const place = (p, n) => (p ? el('div', { class: `place p${n}` },
    el('div', { class: 'who', text: p.name }),
    el('div', { class: 'pts', text: `${p.score.toLocaleString()} pts` }),
    el('div', { class: 'block', text: n })) : el('div', { class: 'place' }));
  return top.length ? el('div', { class: 'podium' }, place(top[1], 2), place(top[0], 1), place(top[2], 3)) : null;
}

// ---------- lobby names ----------
// Adds and removes single names, so the ones already there stay still
export function nameChips(make) {
  const root = el('div', { class: 'players-cloud' });
  const empty = el('p', { class: 'muted', text: 'Waiting for people to join.' });
  const chips = new Map();
  return {
    el: root,
    update(players) {
      const ids = new Set(players.map((p) => p.id));
      for (const [id, chip] of chips) if (!ids.has(id)) { chip.remove(); chips.delete(id); }
      for (const p of players) {
        if (!chips.has(p.id)) { chips.set(p.id, make(p)); root.append(chips.get(p.id)); }
        chips.get(p.id).classList.toggle('off', !p.connected);
      }
      if (players.length) empty.remove(); else root.append(empty);
    },
  };
}
