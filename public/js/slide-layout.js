// Understands quiz slides by where things sit, not by the order they were drawn in.
// Works in the browser and in Node (pure functions, no DOM).
//
// A "block" is a piece of text with its place on the slide: { x, y, w, h, text }, y growing downwards.
// Results are { kind: 'question', num, text, options, after }, or null when the slide is not a clear
// question (the caller then falls back to plain text).

const LABEL = /^(?:option\s*)?[([]?([A-Ja-j])[)\].:]*$/i;
const NUM_LABEL = /^[([]?([1-8])[)\].:]*$/;
const MARKED_LINE = /^(?:[([]?[A-Ja-j][)\].:]|\(\d\))\s*\S/;
const EXTRA = /^[([]?\s*(?:correct|right\s+answer|ans(?:wer)?|key|expl|solution|sol\b|reason|rationale|hint)/i;
const CLUTTER = /^(?:\d{1,4}|\d+\s*(?:s|secs?|seconds?|min|minutes?|points?|pts|marks?)|\d+\s*\/\s*\d+)$/i;
const HEADING = /^Q(?:ues(?:tion)?)?\s*\.?\s*(?:No\.?\s*)?(\d{1,3})(?:\s*(?:of|out of|\/)\s*\d{1,3})?\s*[.:)\-–]?$/i;

const clean = (s) => String(s || '').replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').trim();
const oneLine = (s) => clean(s).replace(/\s*\n\s*/g, ' ');
const right = (b) => b.x + b.w;
const bottom = (b) => b.y + b.h;
const cx = (b) => b.x + b.w / 2;
const cy = (b) => b.y + b.h / 2;
const overlap = (a1, a2, b1, b2) => Math.min(a2, b2) - Math.max(a1, b1);
const sameRow = (a, b) => overlap(a.y, bottom(a), b.y, bottom(b)) > 0.3 * Math.min(a.h, b.h);
const sameColumn = (a, b) => overlap(a.x, right(a), b.x, right(b)) > 0.3 * Math.min(a.w, b.w);

function readingOrder(blocks) {
  const rows = [];
  for (const b of blocks.slice().sort((p, q) => cy(p) - cy(q))) {
    const row = rows[rows.length - 1];
    if (row && sameRow(row[0], b)) row.push(b);
    else rows.push([b]);
  }
  return rows.flatMap((r) => r.sort((p, q) => p.x - q.x));
}

// Lone A, B, C… (or 1, 2, 3…) boxes: every letter once and none missing, otherwise null.
function findLabels(blocks) {
  for (const [re, min] of [[LABEL, 2], [NUM_LABEL, 3]]) {
    const labels = [];
    for (const b of blocks) {
      const m = re.exec(oneLine(b.text));
      if (m) labels.push({ block: b, idx: re === LABEL ? m[1].toUpperCase().charCodeAt(0) - 65 : Number(m[1]) - 1 });
    }
    labels.sort((p, q) => p.idx - q.idx);
    if (labels.length >= min && labels.every((l, i) => l.idx === i)) return labels.map((l) => l.block);
  }
  return null;
}

// Give each label the closest text on its right, or, for cards with the letter on top, below it.
function pair(labels, texts) {
  const right_ = (l, t) => (sameRow(l, t) && cx(t) > cx(l)
    && !labels.some((o) => o !== l && sameRow(o, l) && cx(o) > cx(l) && cx(o) < cx(t)) ? Math.max(0, t.x - right(l)) : null);
  const below = (l, t) => (sameColumn(l, t) && cy(t) > cy(l)
    && !labels.some((o) => o !== l && sameColumn(o, l) && cy(o) > cy(l) && cy(o) < cy(t)) ? Math.max(0, t.y - bottom(l)) : null);
  for (const distance of [right_, below]) {
    const picked = labels.map((l) => {
      let best = null;
      for (const t of texts) {
        const d = distance(l, t);
        if (d !== null && (!best || d < best.d)) best = { d, t };
      }
      return best && best.t;
    });
    if (picked.every(Boolean) && new Set(picked).size === picked.length) return picked;
  }
  return null;
}

/** Build the question from its text lines, options, and whatever stood below the options. */
export function composeQuestion(lines, options, below = []) {
  let num = null;
  const text = [];
  for (const line of lines.map(clean).filter(Boolean)) {
    const h = HEADING.exec(line);
    if (h && num === null) num = Number(h[1]);
    else if (!CLUTTER.test(line)) text.push(line);
  }
  const extra = below.map(clean).filter((l) => l && !CLUTTER.test(l));
  // Anything else under the options is a footer, unless the slide has its question down there.
  const after = extra.filter((l) => EXTRA.test(l));
  if (!text.length) text.push(...extra.filter((l) => !EXTRA.test(l)));
  const opts = options.map(oneLine);
  if (!text.length || opts.filter(Boolean).length < 2) return null;
  return { kind: 'question', num, text: text.join('\n'), options: opts, after };
}

const splitLines = (blocks) => readingOrder(blocks).flatMap((b) => clean(b.text).split('\n'));

/** @param blocks text boxes of one slide */
export function slideQuestion(blocks) {
  const all = blocks.filter((b) => clean(b.text));
  const labels = findLabels(all);

  if (labels) {
    const rest = all.filter((b) => !labels.includes(b));
    const picked = pair(labels, rest);
    if (!picked) return null;
    const others = rest.filter((b) => !picked.includes(b));
    const end = Math.max(...picked.map(cy), ...labels.map(cy));
    return composeQuestion(
      splitLines(others.filter((b) => cy(b) <= end)),
      picked.map((b) => b.text),
      splitLines(others.filter((b) => cy(b) > end)),
    );
  }

  // No letters on the slide: a question ending in "?" followed by equal boxes, or by one short list.
  if (all.some((b) => clean(b.text).split('\n').some((l) => MARKED_LINE.test(l)))) return null;
  const asks = all.filter((b) => /\?$/.test(clean(b.text)));
  if (asks.length !== 1) return null;
  const ask = asks[0];
  const short = (t) => t.length > 0 && t.length <= 100;
  const under = all.filter((b) => b !== ask && cy(b) > cy(ask));
  const above = all.filter((b) => b !== ask && cy(b) <= cy(ask));
  const extras = under.filter((b) => EXTRA.test(clean(b.text)));
  const cards = under.filter((b) => !extras.includes(b) && !CLUTTER.test(clean(b.text)));
  const headings = splitLines(above).filter((l) => HEADING.test(l));
  const question = [...headings, ...clean(ask.text).split('\n')];

  const first = cards[0];
  const equal = cards.length >= 2 && cards.length <= 6 && cards.every((c) => short(oneLine(c.text))
    && Math.abs(c.w - first.w) <= first.w * 0.05 && Math.abs(c.h - first.h) <= first.h * 0.05);
  if (equal) return composeQuestion(question, readingOrder(cards).map((c) => c.text), splitLines(extras));

  if (cards.length === 1) {
    const lines = clean(cards[0].text).split('\n').filter(Boolean);
    const list = lines.filter((l) => !EXTRA.test(l));
    if (list.length >= 2 && list.length <= 6 && list.every(short)) {
      return composeQuestion(question, list, [...lines.filter((l) => EXTRA.test(l)), ...splitLines(extras)]);
    }
  }
  return null;
}

/**
 * The same for a PDF page made from a slide, where a text box arrives as loose pieces of text.
 * @param words pieces of text { x, y, w, h, text }
 * @param toLines turns pieces of text into an array of lines
 */
export function slidePageQuestion(words, toLines) {
  const all = words.filter((w) => w.text.trim());
  const labels = findLabels(all);
  if (!labels) return null;
  const size = Math.max(...labels.map((l) => l.h));
  const rows = [...new Set(labels.map((l) => Math.round(cy(l) / size)))].map((r) => r * size).sort((a, b) => a - b);
  let reach = size * 4;
  for (let i = 1; i < rows.length; i++) if (rows[i] - rows[i - 1] > size) reach = Math.min(reach, (rows[i] - rows[i - 1]) / 2);

  const cells = labels.map(() => []);
  const others = [];
  for (const w of all) {
    if (labels.includes(w)) continue;
    let owner = -1;
    labels.forEach((l, i) => {
      if (w.x < cx(l) || Math.abs(cy(w) - cy(l)) >= reach) return;
      if (owner < 0 || l.x > labels[owner].x + size || (Math.abs(l.x - labels[owner].x) <= size
        && Math.abs(cy(w) - cy(l)) < Math.abs(cy(w) - cy(labels[owner])))) owner = i;
    });
    if (owner >= 0) cells[owner].push(w); else others.push(w);
  }
  if (cells.some((c) => !c.length)) return null;
  const end = Math.max(...labels.map(cy));
  const question = composeQuestion(
    toLines(others.filter((w) => cy(w) <= end)),
    cells.map((c) => toLines(c).filter(Boolean).join(' ')),
    toLines(others.filter((w) => cy(w) > end)),
  );
  // a PDF breaks long questions wherever the line was full
  if (question) question.text = question.text.replace(/\n(?!\s*(?:[(\[]?(?:\d{1,2}|[ivx]{1,4})[.)\]]|[•\-–])\s)/gi, ' ');
  return question;
}
