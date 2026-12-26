// Turns plain text of an MCQ paper into structured questions.
// Works in the browser and in Node (pure functions, no DOM).
//
// Understands, among others:
//   1. Question text            Q1) Question     Question 1: ...     (1) Question
//   A. option / A) option / (a) option / [a] option   (each on own line or all on one line)
//   (1) option (2) option ... numeric options
//   Answer: B   Ans: (c)   Correct answer: A, C   Answer: Paris   Answer: True
//   * or ✓ next to an option to mark it correct
//   Explanation: ...
//   "Answer key" section at the end: 1-B 2-C 3. A  /  rows "1 2 3" + "B C A"

const MAX_OPTIONS = 10;

function normalize(raw) {
  return String(raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\u2007\u202f\t]/g, ' ')
    .replace(/[\u2018\u2019\u201b]/g, "'")
    .replace(/[\u201c\u201d\u201f]/g, '"')
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/\uf0b7|\u2022|\u25cf|\u25aa/g, '•')
    .replace(/\u200b/g, '');
}

const NOISE = [
  /^page\s*\d+(\s*(of|\/)\s*\d+)?$/i,
  /^-?\s*\d{1,4}\s*-?$/,          // lone page number
  /^\d+\s*\/\s*\d+$/,             // 3/10
];

function isNoise(line) {
  return NOISE.some((re) => re.test(line));
}

// ---------- answer key ----------
const KEY_HEADING = /^\s*(?:answer\s*keys?|answers?|ans\.?\s*key|keys?|solutions?|correct\s+answers?|answer\s+sheet)\s*[:\-–]?\s*(.*)$/i;
const PAIR_RE = /(?:^|[\s,;|])(?:Q\.?\s*)?(\d{1,3})\s*[.):\-–=]?\s*\(?([A-Ja-j])\)?(?=$|[\s,;|.])/g;

function pairsIn(line) {
  const pairs = [];
  let leftover = line;
  PAIR_RE.lastIndex = 0;
  let m;
  while ((m = PAIR_RE.exec(line))) {
    pairs.push([Number(m[1]), m[2].toLowerCase().charCodeAt(0) - 97]);
    leftover = leftover.replace(m[0].trim(), '');
  }
  return { pairs, leftover: leftover.replace(/[\s,;|.:\-–=()]/g, '') };
}

function extractAnswerKey(lines) {
  const key = new Map();
  let cut = lines.length;

  // 1) An explicit heading near the end: everything after it is the key.
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = KEY_HEADING.exec(lines[i]);
    if (!m) continue;
    const rest = [m[1], ...lines.slice(i + 1)];
    const found = parseKeyLines(rest);
    if (found.size >= 1 && found.size * 2 >= Math.min(rest.filter(Boolean).length, 4)) {
      for (const [k, v] of found) key.set(k, v);
      cut = i;
      break;
    }
  }

  // 2) Lines that are nothing but "1-B 2-C 3-A" pairs (no heading).
  const body = lines.slice(0, cut);
  const keep = [];
  for (const line of body) {
    const { pairs, leftover } = pairsIn(line);
    const increasing = pairs.length >= 3 && pairs.every((p, i) => i === 0 || p[0] === pairs[i - 1][0] + 1);
    if (increasing && leftover.length <= 1) {
      for (const [n, l] of pairs) key.set(n, [l]);
    } else {
      keep.push(line);
    }
  }
  return { key, body: keep };
}

function parseKeyLines(lines) {
  const key = new Map();
  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] || '').trim();
    if (!line) continue;
    // table form: "1 2 3 4 5" followed by "B C A D B"
    const nums = line.split(/\s+/);
    const next = (lines[i + 1] || '').trim().split(/\s+/);
    if (nums.length >= 2 && nums.every((t) => /^\d{1,3}$/.test(t)) && next.length === nums.length && next.every((t) => /^\(?[A-Ja-j]\)?$/.test(t))) {
      nums.forEach((n, j) => key.set(Number(n), [next[j].replace(/[()]/g, '').toLowerCase().charCodeAt(0) - 97]));
      i++;
      continue;
    }
    // multi-answer form: "3. A, C"
    const multi = /^(?:Q\.?\s*)?(\d{1,3})\s*[.):\-–=]\s*\(?([A-Ja-j])\)?((?:\s*(?:,|&|and)\s*\(?[A-Ja-j]\)?)+)\s*$/i.exec(line);
    if (multi) {
      const letters = (multi[2] + multi[3]).match(/[A-Ja-j]/g).map((c) => c.toLowerCase().charCodeAt(0) - 97);
      key.set(Number(multi[1]), [...new Set(letters)]);
      continue;
    }
    for (const [n, l] of pairsIn(line).pairs) key.set(n, [l]);
  }
  return key;
}

// ---------- option markers ----------
// Finds option markers inside one line and returns the split, or null.
const MARKER_RE = /(^|\s)(?:\(([A-Ja-j])\)|\[([A-Ja-j])\]|([A-Ja-j])\)|([A-Ja-j])[.:](?=\s|$)|\((\d)\))/g;

function findMarkers(line) {
  const out = [];
  MARKER_RE.lastIndex = 0;
  let m;
  while ((m = MARKER_RE.exec(line))) {
    const start = m.index + m[1].length;
    let letter;
    let style;
    if (m[2]) { letter = m[2]; style = 'paren'; }
    else if (m[3]) { letter = m[3]; style = 'bracket'; }
    else if (m[4]) { letter = m[4]; style = 'close'; }
    else if (m[5]) { letter = m[5]; style = 'dot'; }
    else { letter = m[6]; style = 'num'; }
    const isNum = style === 'num';
    out.push({
      start,
      end: m.index + m[0].length,
      idx: isNum ? Number(letter) - 1 : letter.toLowerCase().charCodeAt(0) - 97,
      upper: isNum ? null : letter === letter.toUpperCase(),
      style,
    });
  }
  // "A.Paris" at the very start of a line (no space after the dot)
  if (!out.length || out[0].start !== 0) {
    const s = /^([A-Ja-j])[.)]\s*(?=[A-Z0-9"'(])/.exec(line);
    if (s) out.unshift({ start: 0, end: s[0].length, idx: s[1].toLowerCase().charCodeAt(0) - 97, upper: s[1] === s[1].toUpperCase(), style: s[0][1] === ')' ? 'close' : 'dot' });
  }
  return out;
}

function sameFamily(a, b) {
  return a.style === b.style && a.upper === b.upper;
}

/**
 * @param line text line
 * @param expected index of the next option we would accept at line start (0 = new set)
 * @param family marker family of current options (or null)
 */
function splitOptions(line, expected, family) {
  const marks = findMarkers(line);
  if (!marks.length) return null;

  let chain = null;
  for (let i = 0; i < marks.length && !chain; i++) {
    const first = marks[i];
    if (first.idx < 0) continue;
    const continuing = first.start === 0 && first.idx === expected && expected > 0 && (!family || sameFamily(first, family));
    const fresh = first.idx === 0;
    if (!continuing && !fresh) continue;
    if (first.style === 'num' && !(continuing || fresh)) continue;
    const seq = [first];
    for (let j = i + 1; j < marks.length; j++) {
      const last = seq[seq.length - 1];
      if (marks[j].idx === last.idx + 1 && sameFamily(marks[j], first)) seq.push(marks[j]);
    }
    // A marker in the middle of a sentence counts only if a second one follows ("(a) ... (b) ...").
    if (first.start > 0 && seq.length < 2) continue;
    // "A." style at line start alone is accepted; numeric options need a question context (checked by caller)
    chain = seq;
  }
  if (!chain) return null;

  const pre = line.slice(0, chain[0].start).trim();
  const options = chain.map((mk, i) => ({
    idx: mk.idx,
    text: line.slice(mk.end, i + 1 < chain.length ? chain[i + 1].start : undefined).trim(),
  }));
  return { pre, options, family: { style: chain[0].style, upper: chain[0].upper } };
}

// ---------- question starts ----------
function questionStart(line) {
  let m = /^Q(?:ues(?:tion)?)?\s*\.?\s*(?:No\.?\s*)?(\d{1,3})(?:\s*(?:of|out of|\/)\s*\d{1,3}\b)?\s*[.):\-–]?\s*(.*)$/i.exec(line); // also "Question 1 of 5"
  if (m) return { num: Number(m[1]), text: m[2], style: 'q' };
  m = /^\((\d{1,3})\)\s*(.*)$/.exec(line);
  if (m) return { num: Number(m[1]), text: m[2], style: 'paren' };
  m = /^(\d{1,3})\s*[.)]\s*(?![\d])(.*)$/.exec(line);
  if (m && m[2].length) return { num: Number(m[1]), text: m[2], style: 'plain' };
  m = /^(\d{1,3})\s*[:\-–]\s+(.+)$/.exec(line);
  if (m) return { num: Number(m[1]), text: m[2], style: 'plain' };
  return null;
}

// ---------- answers & explanations ----------
const ANSWER_RE = /^[([]?\s*(?:correct\s+)?(?:ans(?:wer)?s?|correct(?:\s+(?:option|answer|choice))?|right\s+answer|key)\s*[)\]]?\s*(?:is\s*)?([:.\-–=)]*)\s*(.*)$/i;
const EXPLAIN_RE = /^(?:explanation|explain|solution|sol|reason|hint|rationale)\s*[:.\-–]\s*(.*)$/i;

function parseAnswer(line) {
  const m = ANSWER_RE.exec(line);
  if (!m) return null;
  const sep = m[1];
  let rest = m[2].trim().replace(/^option\s*/i, '');
  const letters = /^\(?([A-Ja-j])\)?((?:\s*(?:,|&|\/|and)\s*\(?[A-Ja-j]\)?)*)(?=$|[\s.:\-–)])/i.exec(rest);
  if (letters) {
    const all = (letters[1] + letters[2]).match(/\b[A-Ja-j]\b|\(([A-Ja-j])\)/gi) || [letters[1]];
    const idx = [...new Set(all.map((t) => t.replace(/[()]/g, '').toLowerCase().charCodeAt(0) - 97))];
    // "Answer: A" — make sure it's not the start of a word like "Answer: Apple"
    if (letters[0].length === rest.length || /^[\s.:\-–)]/.test(rest.slice(letters[0].length)) || letters[0].includes('(')) {
      return { letters: idx, text: rest.slice(letters[0].length).replace(/^[\s.:\-–)]+/, '').trim() };
    }
  }
  const num = /^\((\d)\)/.exec(rest) || /^(\d)$/.exec(rest);
  if (num) return { numeric: Number(num[1]) - 1 };
  if (!sep) return null; // "Answer the following questions" is not an answer
  rest = rest.replace(/\.$/, '').trim();
  return rest ? { text: rest } : null;
}

function cleanOptionText(text) {
  let correct = false;
  let t = text.trim();
  const markers = [/^\*\s*/, /\s*\*$/, /\s*[✓✔☑]\s*$/, /^[✓✔☑]\s*/, /\s*\((?:correct|ans|answer|right)\)\s*$/i];
  for (const re of markers) {
    if (re.test(t)) { correct = true; t = t.replace(re, ''); }
  }
  return { text: t.trim(), correct };
}

function norm(s) {
  return String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// "A" alone on a line with its text on the next line (letter in a separate box) → "A. text"
function joinLoneLetters(lines) {
  const out = lines.slice();
  const letterAt = (i) => (/^\(?[A-J]\)?$/.test(out[i]) ? out[i].replace(/[()]/g, '').charCodeAt(0) - 65 : -1);
  const nextText = (i) => { let j = i + 1; while (j < out.length && !out[j]) j++; return j; };
  for (let i = 0; i < out.length; i++) {
    if (letterAt(i) !== 0) continue;
    const found = [];
    for (let j = i; j < out.length; j++) {
      const l = letterAt(j);
      if (l < 0) { if (questionStart(out[j])) break; continue; }
      const t = nextText(j);
      if (l !== found.length || t >= out.length || letterAt(t) >= 0 || questionStart(out[t])) break;
      found.push([j, t]);
    }
    if (found.length < 2) continue;
    for (const [j, t] of found) { out[t] = `${out[j].replace(/[()]/g, '')}. ${out[t]}`; out[j] = ''; }
  }
  return out;
}

// "A 23.44 / B. 45° / C.0°": one forgotten dot or space must not lose the whole set of options.
// Repaired only when the letters run A, B, C… and most of them are written properly.
function repairMarkers(lines) {
  const out = lines.slice();
  const LINE = /^([A-J])([.)]?)\s*(?=\S)/;
  for (let i = 0; i < out.length; i++) {
    if (!/^A[.)\s]/.test(out[i])) continue;
    const run = [];
    for (let j = i; j < out.length && run.length < 10; j++) {
      if (!out[j]) continue;
      const m = LINE.exec(out[j]);
      if (!m || m[1] !== 'ABCDEFGHIJ'[run.length] || (!m[2] && out[j][1] !== ' ')) break;
      run.push({ j, mark: m[2], rest: out[j].slice(m[0].length) });
    }
    const marked = run.filter((r) => r.mark);
    if (run.length >= 3 && marked.length * 2 > run.length && marked.every((r) => r.mark === marked[0].mark)) {
      run.forEach((r, n) => { out[r.j] = `${'ABCDEFGHIJ'[n]}${marked[0].mark} ${r.rest}`; });
      continue;
    }
    // the same thing with all options on one line
    const inline = /^A([.)]?)\s*(.+?)\sB([.)])\s*(.+?)\sC\3\s*(.+?)(?:\sD\3\s*(.+?))?(?:\sE\3\s*(.+))?$/.exec(out[i]);
    if (inline && (!inline[1] || inline[1] === inline[3])) {
      out[i] = [inline[2], ...inline.slice(4)].filter(Boolean).map((t, n) => `${'ABCDE'[n]}${inline[3]} ${t}`).join(' ');
    }
  }
  return out;
}

// ---------- main ----------
export function parseMcqText(raw) {
  const all = normalize(raw).split('\n').map((l) => l.replace(/\s+/g, ' ').trim());
  const lines = repairMarkers(joinLoneLetters(all.filter((l) => !isNoise(l))));
  const { key, body } = extractAnswerKey(lines);

  const questions = [];
  let cur = null;
  let phase = 'none';     // q | opts | after | expl
  let pending = [];       // text seen outside a question (title, instructions, unnumbered question text)
  let lastBlank = false;
  let lastNum = 0;

  const push = () => {
    if (cur) questions.push(cur);
    cur = null;
  };
  const start = (num, text, style) => {
    push();
    cur = { num, numStyle: style, text: text || '', options: [], optFlags: [], family: null, answer: null, explanation: '' };
    if (num) lastNum = num;
    phase = 'q';
    pending = [];
  };
  const addOptions = (res) => {
    if (!cur.family) cur.family = res.family;
    for (const o of res.options) {
      if (cur.options.length >= MAX_OPTIONS) break;
      const c = cleanOptionText(o.text);
      cur.options.push(c.text);
      cur.optFlags.push(c.correct);
    }
    phase = 'opts';
  };
  const appendText = (target, line) => {
    if (!target) return line;
    const lastLine = target.slice(target.lastIndexOf('\n') + 1);
    const listItem = /^(\d{1,2}|[ivx]{1,4})[.)]\s|^[•\-–]\s/i;
    const newline = /:$/.test(target) || listItem.test(line) ||
      (listItem.test(lastLine) && /[.?!]$/.test(lastLine) && /^[A-Z]/.test(line));
    return target + (newline ? '\n' : ' ') + line;
  };

  for (const line of body) {
    if (!line) { lastBlank = true; continue; }

    // Answer line
    const ans = cur ? parseAnswer(line) : null;
    if (ans) {
      cur.answer = ans;
      phase = 'after';
      lastBlank = false;
      continue;
    }

    // Explanation line
    const ex = cur ? EXPLAIN_RE.exec(line) : null;
    if (ex) {
      cur.explanation = ex[1];
      phase = 'expl';
      lastBlank = false;
      continue;
    }

    // New numbered question?
    const qs = questionStart(line);
    if (qs) {
      let accept = true;
      if (cur) {
        const expectsOption = cur.family && cur.family.style === 'num' && qs.style === 'paren' && qs.num - 1 === cur.options.length;
        const isStatement = phase === 'q' && !cur.options.length && cur.num && qs.num !== cur.num + 1;
        const firstNumOption = qs.style === 'paren' && qs.num === 1 && phase === 'q' && cur.text && cur.numStyle !== 'paren';
        if (expectsOption || isStatement || firstNumOption) accept = false;
      }
      if (accept) {
        start(qs.num, '', qs.style);
        const inline = splitOptions(qs.text, 0, null);
        if (inline && inline.options.length >= 2) {
          cur.text = inline.pre;
          addOptions(inline);
        } else {
          cur.text = qs.text;
        }
        lastBlank = false;
        continue;
      }
    }

    // Options?
    const expected = cur && phase === 'opts' ? cur.options.length : 0;
    const res = splitOptions(line, expected, cur && cur.family);
    const numOk = res && res.family.style === 'num' ? cur && (phase === 'q' || phase === 'opts') && cur.numStyle !== 'paren' : true;
    if (res && numOk) {
      const continuing = cur && phase === 'opts' && res.options[0].idx === expected && expected > 0 && !res.pre;
      if (continuing) {
        addOptions(res);
      } else if (cur && phase === 'q' && !cur.options.length) {
        if (res.pre) cur.text = appendText(cur.text, res.pre);
        addOptions(res);
      } else {
        // a fresh set of options without a numbered question: unnumbered question
        const text = res.pre || pending.slice(-3).join(' ') || '';
        start(null, text, 'none');
        addOptions(res);
      }
      lastBlank = false;
      continue;
    }

    // Plain text: continuation
    if (!cur) {
      if (lastBlank) pending = [];
      pending.push(line);
    } else if (phase === 'q') {
      cur.text = appendText(cur.text, line);
    } else if (phase === 'opts') {
      const looksLikeQuestion = /\?$/.test(line) && line.length > 12;
      if (looksLikeQuestion || (lastBlank && line.length > 30)) {
        start(null, line, 'none');
      } else {
        const i = cur.options.length - 1;
        const c = cleanOptionText(cur.options[i] + ' ' + line);
        cur.options[i] = c.text;
        cur.optFlags[i] ||= c.correct;
      }
    } else {
      // after an answer: explanation text, unless it looks like a new unnumbered question
      // or a section heading such as "More questions:" / "Section B:"
      if (/\?$/.test(line) && line.length > 12 && phase === 'after') start(null, line, 'none');
      else if (/:$/.test(line) && line.length < 60) { push(); phase = 'none'; pending = [line]; }
      else cur.explanation = appendText(cur.explanation, line);
    }
    lastBlank = false;
  }
  push();

  return { ...finalize(questions, key), key };
}

function finalize(raw, key) {
  const out = [];
  for (const q of raw) {
    const text = q.text.replace(/\s+\n/g, '\n').trim();
    let options = q.options.map((o) => o.trim());
    if (!text && !options.length) continue;

    let correct = q.optFlags.map((f, i) => (f ? i : -1)).filter((i) => i >= 0);
    let answerText = '';
    if (q.answer) {
      if (q.answer.letters) correct = q.answer.letters.filter((i) => i < Math.max(options.length, 1) || !options.length);
      else if (q.answer.numeric !== undefined) correct = [q.answer.numeric];
      else if (q.answer.text) {
        answerText = q.answer.text;
        const hit = options.findIndex((o) => norm(o) === norm(answerText));
        const loose = hit >= 0 ? hit : options.findIndex((o) => norm(o) && (norm(answerText).startsWith(norm(o)) || norm(o).startsWith(norm(answerText))));
        if (loose >= 0) correct = [loose];
      }
    }
    if (!correct.length && q.num && key.has(q.num)) correct = key.get(q.num);
    correct = [...new Set(correct)].filter((i) => i >= 0 && i < options.length);

    const warnings = [];
    let type = 'single';
    let accepted = [];
    const tf = options.length === 2 && /^true$/i.test(options[0]) && /^false$/i.test(options[1]);
    if (!options.length) {
      if (/^(true|false|t|f)$/i.test(answerText)) {
        type = 'truefalse';
        options = ['True', 'False'];
        correct = [/^t/i.test(answerText) ? 0 : 1];
      } else if (answerText) {
        type = 'short';
        accepted = [answerText.slice(0, 300)];
      } else {
        type = 'short';
        warnings.push('No options found. Add options or accepted answers.');
      }
    } else if (tf) {
      type = 'truefalse';
      options = ['True', 'False'];
    } else if (correct.length > 1) {
      type = 'multi';
    }
    if (options.length === 1) warnings.push('Only one option was found.');
    if ((type === 'single' || type === 'multi' || type === 'truefalse') && !correct.length) warnings.push('No correct answer found. Please pick one.');
    if (!text) warnings.push('Question text is empty.');

    out.push({
      number: q.num,
      type,
      text: text.slice(0, 1000),
      options: options.slice(0, MAX_OPTIONS).map((o) => o.slice(0, 300)),
      correct,
      accepted,
      explanation: q.explanation.trim().slice(0, 1000),
      warnings,
    });
  }
  return {
    questions: out,
    stats: {
      total: out.length,
      withAnswer: out.filter((q) => q.correct.length || q.accepted.length).length,
      needsReview: out.filter((q) => q.warnings.length).length,
      answerKeyEntries: key.size,
    },
  };
}

// ---------- tables (Excel, CSV, Word/PowerPoint tables) ----------
// Rows like:  Question | Option A | Option B | Option C | Option D | Answer | Explanation
const H_NUMBER = /^(s\.?\s*no\.?|sr\.?\s*no\.?|sl\.?\s*no\.?|no\.?|#|q\.?\s*no\.?|question\s*(no\.?|number|#|id))$/i;
const H_ANSWER = /^(correct\s*)?(answer|ans|key|answer\s*key|correct(\s*(option|choice))?|right\s*answer)\.?(\s*\(.*\))?$/i;
const H_EXPLAIN = /explanation|solution|reason|rationale|hint|description/i;
const H_OPTION = /^(?:option|opt|choice|alternative)?\s*[-_ ]?\(?([a-j]|\d{1,2})\)?\.?$/i;
const H_QUESTION = /question|prompt|statement|query/i;

function cell(v) {
  return String(v ?? '').replace(/\s+/g, ' ').trim();
}

function optionIndexFromHeader(h) {
  const m = H_OPTION.exec(h);
  if (!m) return null;
  return /\d/.test(m[1]) ? Number(m[1]) - 1 : m[1].toLowerCase().charCodeAt(0) - 97;
}

// Answer cell → indexes into the option columns (or text for typed answers)
function answerFromCell(value, options) {
  const v = cell(value).replace(/^option\s*/i, '');
  if (!v) return { correct: [] };
  const letters = /^\(?[A-Ja-j]\)?(\s*(,|&|\/|and|\s)\s*\(?[A-Ja-j]\)?)*$/.test(v) ? v.match(/[A-Ja-j]/g) : null;
  if (letters && options.length) return { correct: [...new Set(letters.map((c) => c.toLowerCase().charCodeAt(0) - 97))] };
  const nums = /^\d{1,2}(\s*[,&/]\s*\d{1,2})*$/.test(v) ? v.match(/\d{1,2}/g).map(Number) : null;
  if (nums && options.length && nums.every((n) => n >= 1 && n <= options.length)) return { correct: [...new Set(nums.map((n) => n - 1))] };
  const hit = options.findIndex((o) => norm(o) && norm(o) === norm(v));
  if (hit >= 0) return { correct: [hit] };
  return { correct: [], text: v };
}

function looksLikeAnswer(v, optionCount) {
  const s = cell(v);
  return /^\(?[A-Ja-j]\)?$/.test(s) || (/^\d$/.test(s) && Number(s) <= optionCount && Number(s) >= 1) || /^(true|false)$/i.test(s);
}

export function tableToQuestions(rows) {
  rows = (rows || []).map((r) => (r || []).map(cell)).filter((r) => r.some(Boolean));
  if (rows.length < 1) return null;

  let cols = null;
  let start = 0;
  // 1) header row somewhere in the first 3 rows
  for (let h = 0; h < Math.min(3, rows.length) && !cols; h++) {
    const header = rows[h];
    if (!header.some((c) => H_QUESTION.test(c) && !H_NUMBER.test(c))) continue;
    const c = { number: -1, question: -1, answer: -1, explain: -1, options: [] };
    header.forEach((name, i) => {
      if (!name) return;
      if (H_NUMBER.test(name)) { if (c.number < 0) c.number = i; return; }
      if (H_ANSWER.test(name)) { if (c.answer < 0) c.answer = i; return; }
      if (H_EXPLAIN.test(name)) { if (c.explain < 0) c.explain = i; return; }
      const oi = optionIndexFromHeader(name);
      if (oi !== null) { c.options.push({ col: i, idx: oi }); return; }
      if (H_QUESTION.test(name) && c.question < 0) c.question = i;
    });
    if (c.question >= 0) { cols = c; start = h + 1; }
  }

  // 2) no header: [number] | question | options… | answer
  if (!cols) {
    const wide = rows.filter((r) => r.filter(Boolean).length >= 3);
    if (rows.length < 2 || wide.length < rows.length * 0.7) return null;
    const width = Math.max(...rows.map((r) => r.length));
    const c = { number: -1, question: 0, answer: -1, explain: -1, options: [] };
    if (rows.every((r) => /^\d{1,3}[.)]?$/.test(r[0] || ''))) { c.number = 0; c.question = 1; }
    const last = width - 1;
    const optCount = last - c.question - 1;
    if (rows.filter((r) => looksLikeAnswer(r[last], optCount)).length >= rows.length * 0.6) c.answer = last;
    const end = c.answer >= 0 ? last : width;
    for (let i = c.question + 1, k = 0; i < end; i++, k++) c.options.push({ col: i, idx: k });
    if (c.options.length < 2) return null;
    cols = c;
  }

  cols.options.sort((a, b) => a.col - b.col);
  const raw = [];
  for (const r of rows.slice(start)) {
    const text = r[cols.question] || '';
    let options = cols.options.map((o) => r[o.col] || '');
    if (!text && !options.some(Boolean)) continue;
    const ans = cols.answer >= 0 ? answerFromCell(r[cols.answer], options) : { correct: [] };
    // drop empty option cells, keeping answers pointing at the right option
    const keep = options.map((o, i) => (o ? i : -1)).filter((i) => i >= 0);
    const correct = ans.correct.filter((i) => keep.includes(i)).map((i) => keep.indexOf(i));
    options = keep.map((i) => options[i]);
    const cleaned = options.map(cleanOptionText);
    cleaned.forEach((c, i) => { if (c.correct && !correct.includes(i)) correct.push(i); });
    raw.push({
      num: cols.number >= 0 ? Number(String(r[cols.number]).replace(/\D/g, '')) || null : null,
      text,
      options: cleaned.map((c) => c.text),
      optFlags: cleaned.map((_, i) => correct.includes(i)),
      answer: ans.text ? { text: ans.text } : null,
      explanation: cols.explain >= 0 ? r[cols.explain] || '' : '',
    });
  }
  if (!raw.length) return null;
  return finalize(raw, new Map());
}

// A question already recognised by its place on a slide (see slide-layout.js).
function slideToRaw(part) {
  const start = questionStart(part.text.split('\n')[0]);
  const text = start ? [start.text, ...part.text.split('\n').slice(1)].join('\n').trim() : part.text;
  const cleaned = part.options.map(cleanOptionText);
  const raw = {
    num: part.num ?? (start ? start.num : null),
    text: text || part.text,
    options: cleaned.map((c) => c.text),
    optFlags: cleaned.map((c) => c.correct),
    answer: null,
    explanation: '',
  };
  readAnswerLines(raw, part.after || []);
  return raw;
}

function readAnswerLines(raw, lines) {
  for (const line of lines) {
    const ex = EXPLAIN_RE.exec(line);
    if (ex) raw.explanation = ex[1];
    else raw.answer ||= parseAnswer(line);
  }
}

// Combine ordered parts from a document: free text, tables, and questions read from slides.
export function partsToQuestions(parts) {
  const questions = [];
  const slides = [];      // questions from slides, kept raw until the answer key is known
  const key = new Map();
  let buffer = [];
  let count = 0;
  const flush = () => {
    const text = buffer.join('\n');
    buffer = [];
    if (!text.trim()) return;
    const res = parseMcqText(text);
    for (const [k, v] of res.key) key.set(k, v);
    questions.push(...res.questions);
  };
  for (const part of parts) {
    if (part.kind === 'question') {
      flush();
      const raw = slideToRaw(part);
      const prev = slides[slides.length - 1];
      // the same slide again, usually to reveal the answer
      if (prev && prev.at === questions.length - 1 && norm(prev.raw.text) === norm(raw.text)
        && raw.options.map(norm).join('|') === prev.raw.options.map(norm).join('|')) {
        prev.raw.answer ||= raw.answer;
        prev.raw.optFlags = prev.raw.optFlags.map((f, i) => f || raw.optFlags[i]);
        prev.raw.explanation ||= raw.explanation;
        continue;
      }
      count++;
      raw.num ??= count;
      slides.push({ raw, at: questions.length });
      questions.push(null);
      continue;
    }
    if (part.kind === 'table') {
      const res = tableToQuestions(part.rows);
      if (res && res.questions.length) {
        flush();
        questions.push(...res.questions);
        continue;
      }
      buffer.push(part.rows.map((r) => r.map(cell).filter(Boolean).join('   ')).join('\n'));
      continue;
    }
    // "Answer: B" on the slide right after its question
    const prev = slides[slides.length - 1];
    if (prev && !prev.raw.answer && prev.at === questions.length - 1 && !buffer.join('').trim()) {
      const lines = part.text.split('\n').map((l) => l.trim()).filter(Boolean);
      if (lines.length && lines.length <= 4 && parseAnswer(lines[0])) { readAnswerLines(prev.raw, lines); continue; }
    }
    buffer.push(part.text);
  }
  flush();
  for (const { raw, at } of slides) questions[at] = finalize([raw], key).questions[0];
  const list = questions.filter(Boolean);
  return {
    questions: list,
    stats: {
      total: list.length,
      withAnswer: list.filter((q) => q.correct.length || q.accepted.length).length,
      needsReview: list.filter((q) => q.warnings.length).length,
    },
  };
}
