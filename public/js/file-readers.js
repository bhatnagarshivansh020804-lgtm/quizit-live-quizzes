// Reads questions out of almost any file, entirely in the browser (nothing is uploaded).
//
//   PDF (text or scanned)   → pdf.js, scanned pages go through OCR
//   Images (photo/screenshot) → OCR with Tesseract.js (English, Hindi)
//   Word .docx / .dotx / .odt, PowerPoint .pptx / .odp → unzipped XML, keeps auto-numbering
//   Excel .xlsx / .ods, .csv / .tsv → tables (Question | A | B | C | D | Answer)
//   .html, .rtf, .md, .txt, .json and other text files
//
// Every reader returns ordered "parts": { kind: 'text', text }, { kind: 'table', rows }
// or { kind: 'question', … } for a quiz slide recognised by its layout (slide-layout.js).

import { slidePageQuestion, slideQuestion } from './slide-layout.js';

const ORIGIN = location.origin;
const MAX_OCR_PAGES = 60;

export const ACCEPT = [
  '.pdf', '.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif', '.tif', '.tiff', '.heic',
  '.docx', '.dotx', '.docm', '.odt', '.pptx', '.ppsx', '.odp', '.xlsx', '.xlsm', '.ods', '.csv', '.tsv',
  '.txt', '.md', '.html', '.htm', '.rtf', '.json', '.doc', '.ppt', '.xls',
  'image/*', 'application/pdf', 'text/*',
].join(',');

// ---------- loading libraries on demand ----------
const scripts = new Map();
function loadScript(src) {
  if (!scripts.has(src)) {
    scripts.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Could not load ' + src));
      document.head.append(s);
    }));
  }
  return scripts.get(src);
}

let pdfjsPromise;
function loadPdfJs() {
  pdfjsPromise ||= import('/vendor/pdfjs/pdf.min.mjs').then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
    return lib;
  });
  return pdfjsPromise;
}

async function loadZip(file) {
  await loadScript('/vendor/jszip.min.js');
  return window.JSZip.loadAsync(await file.arrayBuffer());
}

// ---------- OCR ----------
export class Ocr {
  constructor(lang = 'eng', onStatus = () => {}) {
    this.lang = lang;
    this.onStatus = onStatus;
    this.worker = null;
    this.progress = () => {};
  }

  async init() {
    if (this.worker) return this.worker;
    this.onStatus('Loading the text-recognition engine (first time takes a few seconds)…');
    await loadScript('/vendor/tesseract/tesseract.min.js');
    this.worker = await window.Tesseract.createWorker(this.lang, 1, {
      workerPath: ORIGIN + '/vendor/tesseract/worker.min.js',
      corePath: ORIGIN + '/vendor/tesseract-core',
      langPath: ORIGIN + '/vendor/tessdata',
      logger: (m) => { if (m.status === 'recognizing text') this.progress(m.progress); },
    });
    await this.worker.setParameters({ preserve_interword_spaces: '1' });
    return this.worker;
  }

  async read(canvas, onProgress) {
    const worker = await this.init();
    this.progress = onProgress || (() => {});
    const { data } = await worker.recognize(canvas);
    return data.text || '';
  }

  async close() {
    if (this.worker) await this.worker.terminate().catch(() => {});
    this.worker = null;
  }
}

// Scale and clean up an image so OCR reads it well.
async function imageToCanvas(source) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(source);
  } catch {
    throw new Error('This image format can\'t be opened in the browser. Please use JPG, PNG or WEBP (iPhone photos: set Camera → Formats → Most Compatible, or take a screenshot).');
  }
  const longest = Math.max(bitmap.width, bitmap.height);
  let scale = 1;
  if (longest < 1600) scale = Math.min(2.5, 2000 / longest);
  if (longest > 4000) scale = 4000 / longest;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.filter = 'grayscale(1) contrast(1.25)';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas;
}

// ---------- PDF ----------
function pageToText(items, pageWidth) {
  const words = items
    .filter((i) => typeof i.str === 'string' && i.str.length)
    .map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width || 0, h: Math.abs(i.transform[3]) || i.height || 10 }));
  if (!words.length) return '';
  // Exam papers that print options as "A   Paris", with no dot after the letter
  const lone = (w) => /^[A-J]$/.test(w.s.trim()) && words.some((o) => o !== w && o.s.trim() && Math.abs(o.y - w.y) < w.h * 0.5 && o.x - (w.x + w.w) > w.h * 0.5 && o.x > w.x);
  const letters = words.filter(lone);
  if (['A', 'B', 'C'].every((l) => letters.some((w) => w.s.trim() === l))) for (const w of letters) w.s = w.s.trim() + '.';
  const mid = pageWidth / 2;
  let left = 0; let right = 0; let cross = 0;
  for (const w of words) {
    if (!w.s.trim()) continue;
    if (w.x + w.w < mid - 2) left++;
    else if (w.x > mid + 2) right++;
    else cross++;
  }
  const total = left + right + cross;
  const twoCol = left > 15 && right > 15 && cross <= Math.max(2, total * 0.05);
  const groups = twoCol ? [words.filter((w) => w.x + w.w / 2 < mid), words.filter((w) => w.x + w.w / 2 >= mid)] : [words];
  return groups.map(linesFrom).join('\n\n');
}

function linesFrom(words) {
  const sorted = words.slice().sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const w of sorted) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line.y - w.y) <= Math.max(2, Math.min(line.h, w.h) * 0.55)) line.items.push(w);
    else lines.push({ y: w.y, h: w.h, items: [w] });
  }
  const out = [];
  let prev = null;
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    let text = '';
    let end = null;
    for (const it of line.items) {
      if (end !== null && it.x - end > it.h * 0.18 && !text.endsWith(' ') && !it.s.startsWith(' ')) text += ' ';
      text += it.s;
      end = it.x + it.w;
    }
    if (prev && prev.y - line.y > Math.max(prev.h, line.h) * 1.9) out.push('');
    out.push(text.replace(/\s+/g, ' ').trim());
    prev = line;
  }
  return out.join('\n');
}

// A landscape page is usually a slide: read it by layout when its options are in separate boxes.
function pdfSlide(items, vp) {
  if (vp.width <= vp.height) return null;
  const words = items.filter((i) => typeof i.str === 'string' && i.str.trim()).map((i) => {
    const h = Math.abs(i.transform[3]) || i.height || 10;
    return { text: i.str, x: i.transform[4], y: vp.height - i.transform[5] - h, w: i.width || 0, h };
  });
  const toLines = (ws) => linesFrom(ws.map((w) => ({ s: w.text, x: w.x, y: -w.y - w.h, w: w.w, h: w.h }))).split('\n');
  return slidePageQuestion(words, toLines);
}

async function readPdf(file, ctx) {
  const pdfjs = await loadPdfJs();
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  } catch (err) {
    if (err?.name === 'PasswordException') throw new Error('This PDF is password-protected. Remove the password and try again.');
    throw new Error('Could not open this PDF: ' + (err.message || err));
  }
  const parts = [];
  let texts = [];
  const flush = () => { if (texts.length) parts.push({ kind: 'text', text: texts.join('\n\n') }); texts = []; };
  let ocrPages = 0;
  for (let p = 1; p <= doc.numPages; p++) {
    ctx.status(`Reading page ${p} of ${doc.numPages}…`);
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const slide = pdfSlide(content.items, vp);
    if (slide) {
      flush();
      parts.push(slide);
      ctx.progress(p / doc.numPages);
      page.cleanup();
      continue;
    }
    let text = pageToText(content.items, vp.width);
    // Scanned page (no real text layer) → render it and use OCR
    if (text.replace(/\s/g, '').length < 40 && ocrPages < MAX_OCR_PAGES) {
      ocrPages++;
      ctx.status(`Page ${p} of ${doc.numPages} is a scan — recognising text…`);
      const scale = Math.min(3, 2200 / vp.width);
      const view = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(view.width);
      canvas.height = Math.round(view.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: view }).promise;
      text = await ctx.ocr.read(canvas, (f) => ctx.progress((p - 1 + f) / doc.numPages));
      ctx.usedOcr = true;
    }
    texts.push(text);
    ctx.progress(p / doc.numPages);
    page.cleanup();
  }
  doc.destroy();
  flush();
  return parts;
}

// ---------- images ----------
async function readImage(file, ctx) {
  ctx.status(`Recognising text in “${file.name || 'image'}”…`);
  const canvas = await imageToCanvas(file);
  const text = await ctx.ocr.read(canvas, ctx.progress);
  ctx.usedOcr = true;
  return [{ kind: 'text', text }];
}

// ---------- XML helpers ----------
function xml(str) {
  const doc = new DOMParser().parseFromString(str, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('The file looks damaged.');
  return doc;
}
const kids = (el) => [...el.children];
const attr = (el, name) => el?.getAttribute(name) ?? null;
function firstChild(el, name) {
  return kids(el).find((c) => c.tagName === name) || null;
}

const ROMAN = [['m', 1000], ['cm', 900], ['d', 500], ['cd', 400], ['c', 100], ['xc', 90], ['l', 50], ['xl', 40], ['x', 10], ['ix', 9], ['v', 5], ['iv', 4], ['i', 1]];
function roman(n) {
  let out = '';
  for (const [s, v] of ROMAN) while (n >= v) { out += s; n -= v; }
  return out;
}
function letters(n) {
  let s = '';
  while (n > 0) { n--; s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26); }
  return s;
}
function formatNumber(n, fmt) {
  switch (fmt) {
    case 'lowerLetter': return letters(n);
    case 'upperLetter': return letters(n).toUpperCase();
    case 'lowerRoman': return roman(n);
    case 'upperRoman': return roman(n).toUpperCase();
    case 'bullet': return '•';
    case 'none': return '';
    default: return String(n);
  }
}

// ---------- Word .docx ----------
function docxNumbering(numXml) {
  const abstracts = new Map();
  const nums = new Map();
  if (!numXml) return { abstracts, nums };
  const doc = xml(numXml);
  for (const a of doc.getElementsByTagName('w:abstractNum')) {
    const levels = new Map();
    for (const lvl of a.getElementsByTagName('w:lvl')) {
      levels.set(Number(attr(lvl, 'w:ilvl')), {
        start: Number(attr(firstChild(lvl, 'w:start'), 'w:val') ?? 1),
        fmt: attr(firstChild(lvl, 'w:numFmt'), 'w:val') || 'decimal',
        text: attr(firstChild(lvl, 'w:lvlText'), 'w:val') ?? '%1.',
      });
    }
    abstracts.set(attr(a, 'w:abstractNumId'), levels);
  }
  for (const n of doc.getElementsByTagName('w:num')) {
    const overrides = new Map();
    for (const o of n.getElementsByTagName('w:lvlOverride')) {
      const so = firstChild(o, 'w:startOverride');
      if (so) overrides.set(Number(attr(o, 'w:ilvl')), Number(attr(so, 'w:val')));
    }
    nums.set(attr(n, 'w:numId'), { abstract: attr(firstChild(n, 'w:abstractNumId'), 'w:val'), overrides });
  }
  return { abstracts, nums };
}

function docxParagraphText(p) {
  let out = '';
  const walk = (el) => {
    for (const c of kids(el)) {
      switch (c.tagName) {
        case 'w:t': case 'm:t': out += c.textContent; break;
        case 'w:tab': case 'w:ptab': out += ' '; break;
        case 'w:br': case 'w:cr': out += '\n'; break;
        case 'w:noBreakHyphen': out += '-'; break;
        case 'w:pPr': case 'w:rPr': case 'w:del': case 'w:instrText': break;
        default: walk(c);
      }
    }
  };
  walk(p);
  return out;
}

async function readDocx(file, ctx) {
  const zip = await loadZip(file);
  const main = zip.file('word/document.xml');
  if (!main) throw new Error('This does not look like a Word document.');
  const numbering = docxNumbering(await zip.file('word/numbering.xml')?.async('string'));
  const counters = new Map(); // numId → array of counters per level
  const doc = xml(await main.async('string'));

  // numbering that comes from a paragraph style ("List Number" etc.)
  const styleNum = new Map();
  const stylesXml = await zip.file('word/styles.xml')?.async('string');
  if (stylesXml) {
    for (const st of xml(stylesXml).getElementsByTagName('w:style')) {
      const np = st.getElementsByTagName('w:numPr')[0];
      if (np) styleNum.set(attr(st, 'w:styleId'), { numId: attr(np.getElementsByTagName('w:numId')[0], 'w:val'), ilvl: attr(np.getElementsByTagName('w:ilvl')[0], 'w:val') });
    }
  }

  const label = (p) => {
    const pPr = firstChild(p, 'w:pPr');
    if (!pPr) return '';
    const numPr = firstChild(pPr, 'w:numPr');
    const fromStyle = styleNum.get(attr(firstChild(pPr, 'w:pStyle'), 'w:val'));
    if (!numPr && !fromStyle) return '';
    const numId = (numPr && attr(numPr.getElementsByTagName('w:numId')[0], 'w:val')) ?? fromStyle?.numId;
    const ilvl = Number((numPr && attr(numPr.getElementsByTagName('w:ilvl')[0], 'w:val')) ?? fromStyle?.ilvl ?? 0);
    const num = numbering.nums.get(numId);
    if (!num || numId === '0') return '';
    const levels = numbering.abstracts.get(num.abstract) || new Map();
    const lvl = levels.get(ilvl) || { start: 1, fmt: 'decimal', text: '%1.' };
    let c = counters.get(numId);
    if (!c) { c = []; counters.set(numId, c); }
    const startOf = (l) => num.overrides.get(l) ?? (levels.get(l)?.start ?? 1);
    c[ilvl] = c[ilvl] === undefined ? startOf(ilvl) : c[ilvl] + 1;
    c.length = ilvl + 1; // deeper levels restart
    const text = lvl.text.replace(/%(\d)/g, (_, k) => {
      const l = Number(k) - 1;
      return formatNumber(c[l] ?? startOf(l), (levels.get(l) || lvl).fmt);
    });
    return lvl.fmt === 'bullet' ? '' : text + ' ';
  };

  const parts = [];
  let lines = [];
  const flush = () => { if (lines.length) parts.push({ kind: 'text', text: lines.join('\n') }); lines = []; };
  const walk = (el) => {
    for (const c of kids(el)) {
      if (c.tagName === 'w:p') {
        lines.push((label(c) + docxParagraphText(c)).trim());
      } else if (c.tagName === 'w:tbl') {
        const rows = [];
        for (const tr of kids(c).filter((x) => x.tagName === 'w:tr')) {
          rows.push(kids(tr).filter((x) => x.tagName === 'w:tc').map((tc) =>
            [...tc.getElementsByTagName('w:p')].map((p) => (label(p) + docxParagraphText(p)).trim()).filter(Boolean).join(' ')));
        }
        flush();
        parts.push({ kind: 'table', rows });
      } else if (c.tagName !== 'w:sectPr') {
        walk(c);
      }
    }
  };
  walk(doc.getElementsByTagName('w:body')[0] || doc.documentElement);
  flush();
  ctx.images = Object.keys(zip.files).filter((n) => /^word\/media\/.+\.(png|jpe?g|gif|bmp|webp)$/i.test(n)).map((n) => () => zip.file(n).async('blob'));
  return parts;
}

// ---------- PowerPoint .pptx ----------
const AUTONUM = {
  arabicPeriod: (n) => `${n}.`, arabicParenR: (n) => `${n})`, arabicParenBoth: (n) => `(${n})`, arabicPlain: (n) => `${n}`,
  alphaLcPeriod: (n) => `${letters(n)}.`, alphaUcPeriod: (n) => `${letters(n).toUpperCase()}.`,
  alphaLcParenR: (n) => `${letters(n)})`, alphaUcParenR: (n) => `${letters(n).toUpperCase()})`,
  alphaLcParenBoth: (n) => `(${letters(n)})`, alphaUcParenBoth: (n) => `(${letters(n).toUpperCase()})`,
  romanLcPeriod: (n) => `${roman(n)}.`, romanUcPeriod: (n) => `${roman(n).toUpperCase()}.`,
  romanLcParenR: (n) => `${roman(n)})`, romanUcParenR: (n) => `${roman(n).toUpperCase()})`,
};

function pptxLines(body) {
  const lines = [];
  const counters = [];
  for (const p of body.getElementsByTagName('a:p')) {
    let text = '';
    for (const c of p.getElementsByTagName('*')) {
      if (c.tagName === 'a:t') text += c.textContent;
      else if (c.tagName === 'a:br') text += '\n';
    }
    const pPr = firstChild(p, 'a:pPr');
    const lvl = Number(attr(pPr, 'lvl') ?? 0);
    const auto = pPr && firstChild(pPr, 'a:buAutoNum');
    if (auto && text.trim()) {
      counters.length = lvl + 1;
      counters[lvl] = counters[lvl] === undefined ? Number(attr(auto, 'startAt') ?? 1) : counters[lvl] + 1;
      const fmt = AUTONUM[attr(auto, 'type')] || AUTONUM.arabicPeriod;
      text = fmt(counters[lvl]) + ' ' + text;
    }
    lines.push(text.trim());
  }
  return lines;
}

const placeholderOf = (sp) => sp.getElementsByTagName('p:ph')[0] || null;
const isTitle = (type) => type === 'title' || type === 'ctrTitle';

function pptxFrame(el) {
  const off = el?.getElementsByTagName('a:off')[0];
  const ext = el?.getElementsByTagName('a:ext');
  const size = ext && [...ext].find((e) => e.hasAttribute('cx'));
  if (!off || !size) return null;
  return { x: Number(attr(off, 'x')), y: Number(attr(off, 'y')), w: Number(attr(size, 'cx')), h: Number(attr(size, 'cy')) };
}

// Text boxes of a slide with their real position (groups can move and scale what is inside them).
function pptxBlocks(doc, inherited) {
  const blocks = [];
  const walk = (el, map) => {
    for (const c of kids(el)) {
      if (c.tagName === 'p:grpSp') {
        const xfrm = firstChild(firstChild(c, 'p:grpSpPr') || c, 'a:xfrm');
        const f = pptxFrame(xfrm);
        const chOff = xfrm && firstChild(xfrm, 'a:chOff');
        const chExt = xfrm && firstChild(xfrm, 'a:chExt');
        if (!f || !chOff || !chExt) return false;
        const sx = f.w / (Number(attr(chExt, 'cx')) || f.w || 1);
        const sy = f.h / (Number(attr(chExt, 'cy')) || f.h || 1);
        const ox = Number(attr(chOff, 'x'));
        const oy = Number(attr(chOff, 'y'));
        const inside = walk(c, (b) => map({ x: f.x + (b.x - ox) * sx, y: f.y + (b.y - oy) * sy, w: b.w * sx, h: b.h * sy }));
        if (!inside) return false;
      } else if (c.tagName === 'mc:AlternateContent') {
        const choice = firstChild(c, 'mc:Choice');
        if (choice && !walk(choice, map)) return false;
      } else if (c.tagName === 'p:sp') {
        const body = firstChild(c, 'p:txBody');
        const ph = placeholderOf(c);
        if (!body || /^(sldNum|dt|ftr|hdr)$/.test(attr(ph, 'type') || '')) continue;
        const text = pptxLines(body).join('\n').trim();
        if (!text) continue;
        const own = pptxFrame(firstChild(firstChild(c, 'p:spPr') || c, 'a:xfrm'));
        const frame = own || (ph && inherited(ph));
        if (!frame) return false;
        blocks.push({ ...map(frame), text });
      }
    }
    return true;
  };
  const tree = doc.getElementsByTagName('p:spTree')[0];
  return tree && walk(tree, (b) => b) ? blocks : [];
}

async function readPptx(file, ctx) {
  const zip = await loadZip(file);
  const slides = Object.keys(zip.files)
    .map((n) => /^ppt\/slides\/slide(\d+)\.xml$/.exec(n))
    .filter(Boolean)
    .sort((a, b) => Number(a[1]) - Number(b[1]));
  if (!slides.length) throw new Error('No slides found in this presentation.');

  const docs = new Map();
  const load = async (name) => {
    if (!docs.has(name)) docs.set(name, xml(await zip.file(name).async('string')));
    return docs.get(name);
  };
  // file that a slide or layout points to: its layout, master or speaker notes
  const related = async (name, type) => {
    const rels = zip.file(name.replace(/([^/]+)$/, '_rels/$1.rels'));
    if (!rels) return null;
    const rel = [...xml(await rels.async('string')).getElementsByTagName('Relationship')].find((r) => (attr(r, 'Type') || '').endsWith('/' + type));
    const target = rel && new URL(attr(rel, 'Target'), 'http://x/' + name).pathname.slice(1);
    return target && zip.file(target) ? target : null;
  };

  // Order as presented, which can differ from the numbers in the file names
  let order = slides.map(([name]) => name);
  try {
    const rels = xml(await zip.file('ppt/_rels/presentation.xml.rels').async('string'));
    const targets = new Map([...rels.getElementsByTagName('Relationship')].map((r) => [attr(r, 'Id'), new URL(attr(r, 'Target'), 'http://x/ppt/').pathname.slice(1)]));
    const ids = [...xml(await zip.file('ppt/presentation.xml').async('string')).getElementsByTagName('p:sldId')].map((s) => targets.get(attr(s, 'r:id')));
    if (ids.length && ids.every((n) => n && zip.file(n))) order = ids;
  } catch { /* keep the file order */ }

  const parts = [];
  for (const name of order) {
    const doc = await load(name);

    const layoutName = await related(name, 'slideLayout');
    const masterName = layoutName && await related(layoutName, 'slideMaster');
    const parents = [];
    for (const n of [layoutName, masterName]) if (n) parents.push(await load(n));
    const inherited = (ph) => {
      const type = attr(ph, 'type') || 'body';
      const idx = attr(ph, 'idx');
      for (const parent of parents) {
        const all = [...parent.getElementsByTagName('p:sp')].filter(placeholderOf);
        const typeOf = (sp) => attr(placeholderOf(sp), 'type') || 'body';
        const match = (idx !== null && all.find((sp) => attr(placeholderOf(sp), 'idx') === idx))
          || all.find((sp) => typeOf(sp) === type || (isTitle(typeOf(sp)) && isTitle(type)));
        const frame = match && pptxFrame(firstChild(firstChild(match, 'p:spPr') || match, 'a:xfrm'));
        if (frame) return frame;
      }
      return null;
    };

    // Speaker notes are where many teachers keep the answer
    const notesName = await related(name, 'notesSlide');
    const notes = [];
    if (notesName) {
      for (const sp of (await load(notesName)).getElementsByTagName('p:sp')) {
        const body = firstChild(sp, 'p:txBody');
        if (body && attr(placeholderOf(sp), 'type') === 'body') notes.push(...pptxLines(body));
      }
    }
    const noteAnswers = notes.filter((l) => /^\s*(correct|right\s+answer|ans(wer)?\b|key\b|explanation|solution|reason)/i.test(l));

    const hasTable = doc.getElementsByTagName('a:tbl').length > 0;
    const question = hasTable ? null : slideQuestion(pptxBlocks(doc, inherited));
    if (question) {
      question.after.push(...noteAnswers);
      parts.push(question);
      continue;
    }

    const lines = [];
    for (const body of [...doc.getElementsByTagName('p:txBody'), ...doc.getElementsByTagName('a:tbl')]) {
      if (body.tagName === 'a:tbl') {
        const rows = [...body.getElementsByTagName('a:tr')].map((tr) => [...tr.getElementsByTagName('a:tc')].map((tc) => [...tc.getElementsByTagName('a:t')].map((t) => t.textContent).join(' ')));
        if (lines.length) { parts.push({ kind: 'text', text: lines.splice(0).join('\n') }); }
        parts.push({ kind: 'table', rows });
        continue;
      }
      lines.push(...pptxLines(body), '');
    }
    lines.push(...noteAnswers);
    parts.push({ kind: 'text', text: lines.join('\n') + '\n' });
  }
  ctx.images = Object.keys(zip.files).filter((n) => /^ppt\/media\/.+\.(png|jpe?g|gif|bmp|webp)$/i.test(n)).map((n) => () => zip.file(n).async('blob'));
  return parts;
}

// ---------- Excel .xlsx ----------
function colIndex(ref) {
  const letters2 = /^[A-Z]+/.exec(ref || '')?.[0] || 'A';
  let n = 0;
  for (const ch of letters2) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

async function readXlsx(file) {
  const zip = await loadZip(file);
  const shared = [];
  const ss = zip.file('xl/sharedStrings.xml');
  if (ss) {
    const doc = xml(await ss.async('string'));
    for (const si of doc.getElementsByTagName('si')) shared.push([...si.getElementsByTagName('t')].map((t) => t.textContent).join(''));
  }
  const sheets = Object.keys(zip.files)
    .map((n) => /^xl\/worksheets\/sheet(\d+)\.xml$/.exec(n))
    .filter(Boolean)
    .sort((a, b) => Number(a[1]) - Number(b[1]));
  const parts = [];
  for (const [name] of sheets) {
    const doc = xml(await zip.file(name).async('string'));
    const rows = [];
    for (const row of doc.getElementsByTagName('row')) {
      const r = [];
      for (const c of row.getElementsByTagName('c')) {
        const t = attr(c, 't');
        let v = '';
        if (t === 'inlineStr') v = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
        else {
          const raw = c.getElementsByTagName('v')[0]?.textContent ?? '';
          v = t === 's' ? shared[Number(raw)] ?? '' : t === 'b' ? (raw === '1' ? 'TRUE' : 'FALSE') : raw;
        }
        r[colIndex(attr(c, 'r'))] = v;
      }
      rows.push(Array.from(r, (x) => x ?? ''));
    }
    if (rows.length) parts.push({ kind: 'table', rows });
  }
  return parts;
}

// ---------- OpenDocument (.odt, .odp, .ods) ----------
async function readOdf(file) {
  const zip = await loadZip(file);
  const content = zip.file('content.xml');
  if (!content) throw new Error('This OpenDocument file has no content.');
  const doc = xml(await content.async('string'));
  const parts = [];
  let lines = [];
  const flush = () => { if (lines.length) parts.push({ kind: 'text', text: lines.join('\n') }); lines = []; };
  const inline = (el) => {
    let s = '';
    for (const n of el.childNodes) {
      if (n.nodeType === 3) s += n.textContent;
      else if (n.tagName === 'text:s') s += ' '.repeat(Number(attr(n, 'text:c') || 1));
      else if (n.tagName === 'text:tab') s += ' ';
      else if (n.tagName === 'text:line-break') s += '\n';
      else if (n.nodeType === 1) s += inline(n);
    }
    return s;
  };
  const length = (v) => { // "2.5cm", "1in", "12pt" → millimetres
    const m = /^(-?[\d.]+)(cm|mm|in|pt|px)?$/.exec(v || '');
    return m ? Number(m[1]) * ({ cm: 10, mm: 1, in: 25.4, pt: 0.3528, px: 0.2646 }[m[2]] || 1) : NaN;
  };
  const odpBlocks = (page) => {
    const blocks = [];
    for (const tag of ['draw:frame', 'draw:custom-shape', 'draw:rect', 'draw:ellipse', 'draw:circle']) {
      for (const s of page.getElementsByTagName(tag)) {
        if (s.closest('presentation\\:notes') || /^(page-number|footer|date-time)$/.test(attr(s, 'presentation:class') || '')) continue;
        const text = [...s.getElementsByTagName('text:p')].map((p) => inline(p).trim()).join('\n').trim();
        const [x, y, w, h] = ['svg:x', 'svg:y', 'svg:width', 'svg:height'].map((n) => length(attr(s, n)));
        if (!text) continue;
        if (![x, y, w, h].every(Number.isFinite)) return [];
        blocks.push({ x, y, w, h, text });
      }
    }
    return blocks;
  };
  const walk = (el) => {
    for (const c of kids(el)) {
      if (c.tagName === 'text:p' || c.tagName === 'text:h') lines.push(inline(c).trim());
      else if (c.tagName === 'table:table') {
        flush();
        const rows = [...c.getElementsByTagName('table:table-row')].map((tr) => {
          const cells = [];
          for (const tc of kids(tr).filter((x) => x.tagName === 'table:table-cell' || x.tagName === 'table:covered-table-cell')) {
            const text = [...tc.getElementsByTagName('text:p')].map(inline).join(' ').trim();
            const repeat = Math.min(Number(attr(tc, 'table:number-columns-repeated') || 1), text ? 50 : 1);
            for (let i = 0; i < repeat; i++) cells.push(text);
          }
          return cells;
        });
        parts.push({ kind: 'table', rows });
      } else if (c.tagName === 'presentation:notes') {
        continue;
      } else if (c.tagName === 'draw:page') {
        const question = slideQuestion(odpBlocks(c));
        if (question) { flush(); parts.push(question); continue; }
        walk(c);
        lines.push('');
      } else walk(c);
    }
  };
  walk(doc.getElementsByTagName('office:body')[0] || doc.documentElement);
  flush();
  return parts;
}

// ---------- CSV / TSV ----------
export function parseCsv(text) {
  const first = text.split(/\r?\n/, 1)[0] || '';
  const delim = ['\t', ';', ','].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && !field) quoted = true;
    else if (ch === delim) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// ---------- HTML / RTF ----------
function htmlToText(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, noscript, template').forEach((n) => n.remove());
  const BLOCK = /^(P|DIV|H[1-6]|LI|TR|BR|SECTION|ARTICLE|HEADER|FOOTER|BLOCKQUOTE|PRE|TABLE|UL|OL|DT|DD|FIGCAPTION)$/;
  let out = '';
  const walk = (node, listInfo) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { out += n.textContent.replace(/\s+/g, ' '); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName;
      if (tag === 'BR') { out += '\n'; continue; }
      if (tag === 'OL') {
        const type = (n.getAttribute('type') || '1');
        walk(n, { type, i: Number(n.getAttribute('start') || 1) });
        out += '\n';
        continue;
      }
      if (tag === 'LI' && listInfo) {
        const k = listInfo.i++;
        const mark = listInfo.type === 'a' ? letters(k) + '.' : listInfo.type === 'A' ? letters(k).toUpperCase() + '.' : listInfo.type === 'i' ? roman(k) + '.' : `${k}.`;
        out += '\n' + mark + ' ';
        walk(n, null);
        out += '\n';
        continue;
      }
      if (tag === 'TD' || tag === 'TH') { walk(n, null); out += '   '; continue; }
      if (BLOCK.test(tag)) out += '\n';
      walk(n, tag === 'UL' ? null : listInfo);
      if (BLOCK.test(tag)) out += '\n';
    }
  };
  walk(doc.body || doc.documentElement, null);
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
}

function rtfToText(rtf) {
  return rtf
    .replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u(-?\d+)\??/g, (_, n) => String.fromCharCode(Number(n) < 0 ? Number(n) + 65536 : Number(n)))
    .replace(/\{\\\*[^{}]*\}/g, '')
    .replace(/\{\\(fonttbl|colortbl|stylesheet|info)[\s\S]*?\}\}/g, '')
    .replace(/\\(par|line|row)\b ?/g, '\n')
    .replace(/\\(tab|cell)\b ?/g, ' ')
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '')
    .replace(/\n{3,}/g, '\n\n');
}

// JSON: an array of {question, options, answer} objects, or anything else as text
function jsonToParts(text) {
  try {
    const data = JSON.parse(text);
    const list = Array.isArray(data) ? data : Array.isArray(data.questions) ? data.questions : null;
    if (list && list.length && typeof list[0] === 'object') {
      const rows = [['Question', 'A', 'B', 'C', 'D', 'E', 'F', 'Answer', 'Explanation']];
      for (const q of list) {
        const opts = q.options || q.choices || q.answers || [];
        const optTexts = (Array.isArray(opts) ? opts : Object.values(opts)).map((o) => (typeof o === 'object' ? o.text ?? o.label ?? '' : o));
        let ans = q.answer ?? q.correct ?? q.correctAnswer ?? q.correct_answer ?? '';
        if (typeof ans === 'number') ans = String.fromCharCode(65 + ans);
        if (Array.isArray(ans)) ans = ans.map((a) => (typeof a === 'number' ? String.fromCharCode(65 + a) : a)).join(', ');
        const row = [q.question ?? q.text ?? q.title ?? '', ...optTexts.slice(0, 6)];
        while (row.length < 7) row.push('');
        rows.push([...row, String(ans), q.explanation ?? '']);
      }
      return [{ kind: 'table', rows }];
    }
  } catch { /* not JSON */ }
  return [{ kind: 'text', text }];
}

// ---------- dispatcher ----------
function extOf(file) {
  return (/\.([a-z0-9]+)$/i.exec(file.name || '')?.[1] || '').toLowerCase();
}

export function describeKind(file) {
  const ext = extOf(file);
  if (ext === 'pdf' || file.type === 'application/pdf') return 'PDF';
  if (file.type.startsWith('image/') || /^(png|jpe?g|webp|bmp|gif|tiff?|heic)$/.test(ext)) return 'image';
  if (/^(docx|dotx|docm|odt)$/.test(ext)) return 'document';
  if (/^(pptx|ppsx|odp)$/.test(ext)) return 'presentation';
  if (/^(xlsx|xlsm|ods|csv|tsv)$/.test(ext)) return 'spreadsheet';
  return 'file';
}

/**
 * @returns {Promise<{parts, usedOcr, images}>}
 * ctx: { ocr: Ocr, status(text), progress(fraction) }
 */
export async function readAnyFile(file, ctx) {
  ctx.usedOcr = false;
  ctx.images = [];
  const ext = extOf(file);
  let parts;

  if (/^(doc|ppt|xls)$/.test(ext)) {
    throw new Error(`Old .${ext} files can't be read in the browser. Open it in Word/PowerPoint/Excel (or Google Docs) and save it as .${ext}x or PDF, then try again.`);
  }
  if (ext === 'pdf' || file.type === 'application/pdf') parts = await readPdf(file, ctx);
  else if (file.type.startsWith('image/') || /^(png|jpe?g|webp|bmp|gif|tiff?|heic)$/.test(ext)) parts = await readImage(file, ctx);
  else if (/^(docx|dotx|docm)$/.test(ext)) parts = await readDocx(file, ctx);
  else if (/^(pptx|ppsx)$/.test(ext)) parts = await readPptx(file, ctx);
  else if (/^(xlsx|xlsm)$/.test(ext)) parts = await readXlsx(file, ctx);
  else if (/^(odt|odp|ods)$/.test(ext)) parts = await readOdf(file, ctx);
  else {
    // anything else: try it as text
    const text = await file.text();
    const printable = text.slice(0, 4000).replace(/[\x00-\x08\x0e-\x1f\ufffd]/g, '');
    if (printable.length < text.slice(0, 4000).length * 0.9) {
      throw new Error(`“${file.name}” isn't a format we can read. Try PDF, Word, PowerPoint, Excel, CSV, text or an image.`);
    }
    if (/^(csv|tsv)$/.test(ext) || file.type === 'text/csv') parts = [{ kind: 'table', rows: parseCsv(text) }];
    else if (/^html?$/.test(ext) || /^\s*<(!doctype|html)/i.test(text)) parts = [{ kind: 'text', text: htmlToText(text) }];
    else if (ext === 'rtf' || text.startsWith('{\\rtf')) parts = [{ kind: 'text', text: rtfToText(text) }];
    else if (ext === 'json') parts = jsonToParts(text);
    else parts = [{ kind: 'text', text }];
  }
  return { parts, usedOcr: ctx.usedOcr, images: ctx.images };
}

// When a Word/PowerPoint file holds its questions as pictures, read those pictures too.
export async function readEmbeddedImages(images, ctx) {
  const texts = [];
  for (let i = 0; i < images.length && i < MAX_OCR_PAGES; i++) {
    ctx.status(`Recognising text in picture ${i + 1} of ${images.length}…`);
    const blob = await images[i]();
    try {
      const canvas = await imageToCanvas(blob);
      if (canvas.width < 200 || canvas.height < 60) continue; // icons, logos
      texts.push(await ctx.ocr.read(canvas, (f) => ctx.progress((i + f) / images.length)));
    } catch { /* skip unreadable picture */ }
  }
  return [{ kind: 'text', text: texts.join('\n\n') }];
}
