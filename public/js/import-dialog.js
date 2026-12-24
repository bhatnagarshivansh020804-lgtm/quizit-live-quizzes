// "Import questions" dialog: drop any file(s), paste a screenshot, snap a photo, or paste text.
import { el, modal, TIME_LIMITS, fmtTime, icon } from './common.js';
import { parseMcqText, partsToQuestions } from './mcq-parser.js';
import { ACCEPT, Ocr, readAnyFile, readEmbeddedImages, describeKind } from './file-readers.js';

const MAX_FILE_MB = 40;
const MAX_FILES = 20;

function partsToPlainText(parts) {
  return parts.map((p) => {
    if (p.kind === 'table') return p.rows.map((r) => r.filter(Boolean).join('   ')).join('\n');
    if (p.kind === 'question') return [p.text, ...p.options.map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`), ...p.after].join('\n');
    return p.text;
  }).join('\n\n');
}

/**
 * onImport(questions, defaults, info) is called as soon as questions are found.
 */
export function openImportDialog(onImport) {
  let busy = false;
  let cancelled = false;

  const timeSel = el('select', { class: 'input' }, TIME_LIMITS.map((t) => el('option', { value: t, selected: t === 30, text: fmtTime(t) })));
  const pointsSel = el('select', { class: 'input' },
    el('option', { value: 1000, text: 'Standard (1000)', selected: true }),
    el('option', { value: 2000, text: 'Double (2000)' }),
    el('option', { value: 500, text: 'Half (500)' }),
    el('option', { value: 0, text: 'No points' }),
  );
  const langSel = el('select', { class: 'input', title: 'Language used when reading images and scanned pages' },
    el('option', { value: 'eng', text: 'English', selected: true }),
    el('option', { value: 'hin', text: 'Hindi (हिन्दी)' }),
    el('option', { value: 'eng+hin', text: 'English + Hindi' }),
  );
  const fileInput = el('input', { type: 'file', accept: ACCEPT, multiple: true, hidden: true });
  const cameraInput = el('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
  const status = el('div', { hidden: true });
  const bar = el('div');
  const progress = el('div', { class: 'progress', hidden: true, style: { marginBottom: '12px' } }, bar);
  const textArea = el('textarea', { class: 'input', rows: 12, placeholder: 'Paste your questions here, e.g.\n\n1. What is the capital of France?\nA. Berlin\nB. Paris\nC. Rome\nAnswer: B\n\nYou can also paste a screenshot (Ctrl+V) anywhere in this window.' });

  const defaults = () => ({ timeLimit: Number(timeSel.value), points: Number(pointsSel.value) });

  const showStatus = (kind, ...content) => {
    status.className = 'notice ' + kind;
    status.replaceChildren(...content);
    status.hidden = false;
  };
  const setBusy = (on) => {
    busy = on;
    progress.hidden = !on;
    drop.style.pointerEvents = on ? 'none' : '';
    drop.style.opacity = on ? '.55' : '';
    if (on) bar.style.width = '3%';
  };

  const deliver = (questions, info) => {
    if (!questions.length) return false;
    const stats = {
      total: questions.length,
      withAnswer: questions.filter((q) => q.correct.length || q.accepted.length).length,
      needsReview: questions.filter((q) => q.warnings.length).length,
      ...info,
    };
    m.close();
    onImport(questions, defaults(), stats);
    return true;
  };

  async function handleFiles(list) {
    const files = [...list].filter(Boolean).slice(0, MAX_FILES);
    if (!files.length || busy) return;
    const tooBig = files.find((f) => f.size > MAX_FILE_MB * 1024 * 1024);
    if (tooBig) return showStatus('bad', `“${tooBig.name}” is larger than ${MAX_FILE_MB} MB.`);

    cancelled = false;
    setBusy(true);
    const ocr = new Ocr(langSel.value, (t) => showStatus('info', t));
    const all = [];
    const errors = [];
    const rawTexts = [];
    let usedOcr = false;

    try {
      for (let i = 0; i < files.length && !cancelled; i++) {
        const file = files[i];
        const label = files.length > 1 ? `(${i + 1}/${files.length}) ` : '';
        const ctx = {
          ocr,
          status: (t) => showStatus('info', label + t),
          progress: (f) => { bar.style.width = Math.round(((i + Math.min(1, f)) / files.length) * 100) + '%'; },
        };
        ctx.status(`Reading “${file.name || 'pasted image'}”…`);
        try {
          const res = await readAnyFile(file, ctx);
          let found = partsToQuestions(res.parts).questions;
          // Questions stored as pictures inside Word/PowerPoint
          if (!found.length && res.images?.length) {
            const imgParts = await readEmbeddedImages(res.images, ctx);
            found = partsToQuestions(imgParts).questions;
            res.parts.push(...imgParts);
            res.usedOcr = true;
          }
          usedOcr ||= res.usedOcr;
          rawTexts.push(partsToPlainText(res.parts));
          if (!found.length) errors.push(`No questions recognised in “${file.name || 'image'}”.`);
          all.push(...found);
        } catch (err) {
          console.error(err);
          errors.push(err.message || String(err));
        }
        ctx.progress(1);
      }
    } finally {
      await ocr.close();
      setBusy(false);
    }
    if (cancelled) return;

    if (deliver(all, { usedOcr, files: files.length, errors })) return;

    const text = rawTexts.join('\n\n').trim();
    showStatus('bad',
      el('b', { text: 'No questions found. ' }),
      errors.length ? errors.join(' ') + ' ' : '',
      text
        ? 'The text we found is in the "Paste text" tab. Check that questions are numbered (1. 2. 3.) and options start with A. B. C. D. or (a) (b) (c), then press Create questions.'
        : 'We could not find any text. If it is a photo, make sure it is sharp, well lit and straight.');
    if (text) { textArea.value = text; switchTab('paste'); }
  }

  fileInput.addEventListener('change', () => { handleFiles(fileInput.files); fileInput.value = ''; });
  cameraInput.addEventListener('change', () => { handleFiles(cameraInput.files); cameraInput.value = ''; });

  const onPaste = (e) => {
    const items = [...(e.clipboardData?.items || [])];
    const images = items.filter((it) => it.kind === 'file').map((it) => it.getAsFile()).filter(Boolean);
    if (images.length) {
      e.preventDefault();
      handleFiles(images.map((f, i) => (f.name ? f : new File([f], `pasted-image-${i + 1}.png`, { type: f.type }))));
    }
  };
  document.addEventListener('paste', onPaste);

  const chip = (ico, t) => el('span', { class: 'pill' }, icon(ico, 13), t);
  const drop = el('div', {
    class: 'dropzone', tabindex: 0, role: 'button', 'aria-label': 'Choose files to import',
    onclick: () => fileInput.click(),
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } },
    ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); },
    ondragleave: () => drop.classList.remove('over'),
    ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); handleFiles(e.dataTransfer.files); },
  },
    el('div', { class: 'big' }, icon('upload', 20)),
    el('h3', { text: 'Drop files with questions here' }),
    el('p', { class: 'muted small', style: { margin: '0 0 14px' } }, 'Or click to choose. You can add several files, or press ', el('kbd', { text: 'Ctrl' }), ' ', el('kbd', { text: 'V' }), ' to paste a screenshot.'),
    el('div', { class: 'row', style: { justifyContent: 'center', gap: '6px' } },
      chip('file', 'PDF'), chip('image', 'Photos and screenshots'), chip('scan', 'Scanned pages'), chip('file', 'Word'), chip('slides', 'PowerPoint'),
      chip('table', 'Excel / CSV'), chip('globe', 'HTML'), chip('file', 'Text / RTF')),
  );

  const uploadPane = el('div', {},
    drop, fileInput, cameraInput,
    el('div', { class: 'row', style: { justifyContent: 'center', marginTop: '10px' } },
      el('button', { class: 'btn sm', type: 'button', onclick: () => cameraInput.click() }, icon('camera', 14), 'Take a photo'),
      el('span', { class: 'small muted', text: 'Files are read on your device and never uploaded.' })),
  );
  const pastePane = el('div', { hidden: true },
    textArea,
    el('div', { class: 'row', style: { marginTop: '10px' } },
      el('button', {
        class: 'btn primary', text: 'Create questions', onclick: () => {
          const { questions } = parseMcqText(textArea.value);
          if (!deliver(questions, { usedOcr: false, files: 0, errors: [] })) {
            showStatus('bad', 'No questions found. Number each question (1. 2. 3.) and start options with A. B. C. D. or (a) (b) (c) (d).');
          }
        },
      })),
  );
  const tabBtns = {
    upload: el('button', { class: 'active', text: 'Upload files', onclick: () => switchTab('upload') }),
    paste: el('button', { text: 'Paste text', onclick: () => switchTab('paste') }),
  };
  function switchTab(name) {
    uploadPane.hidden = name !== 'upload';
    pastePane.hidden = name !== 'paste';
    tabBtns.upload.classList.toggle('active', name === 'upload');
    tabBtns.paste.classList.toggle('active', name === 'paste');
  }

  const m = modal({
    title: 'Import questions',
    wide: true,
    onClose: () => { cancelled = true; document.removeEventListener('paste', onPaste); },
    body: el('div', {},
      el('div', { class: 'tabs' }, tabBtns.upload, tabBtns.paste),
      status,
      progress,
      uploadPane,
      pastePane,
      el('div', { class: 'row', style: { marginTop: '16px', alignItems: 'flex-end' } },
        el('label', { class: 'field grow' }, el('span', { text: 'Timer for imported questions' }), timeSel),
        el('label', { class: 'field grow' }, el('span', { text: 'Points' }), pointsSel),
        el('label', { class: 'field grow' }, el('span', { text: 'Language in images' }), langSel),
      ),
      el('details', { style: { marginTop: '14px' } },
        el('summary', { class: 'small', style: { cursor: 'pointer', fontWeight: 550, color: 'var(--text-2)' }, text: 'Formats that work best' }),
        el('ul', { class: 'small muted' },
          el('li', { text: 'Questions numbered 1. / Q1. / Question 1: / (1). Word and PowerPoint auto-numbering works too.' }),
          el('li', { text: 'Options as A. B. C. D. / a) b) c) d) / (a) (b) (c) (d) / (1) (2) (3) (4), one per line or all on one line.' }),
          el('li', { text: 'Answers: "Answer: B", "Ans: (c)", "Correct: A, C", a * or ✓ next to the right option, or an Answer Key at the end (1-B 2-C …).' }),
          el('li', { text: 'Spreadsheets/tables: columns Question, Option A, Option B, … , Answer, Explanation (headers are optional).' }),
          el('li', { text: 'Photos: shoot straight from above in good light, one page per photo. Text read from images can have small typos; the editor marks anything that needs a check.' }),
          el('li', { text: 'Old .doc/.ppt/.xls files: save them as .docx/.pptx/.xlsx or PDF first.' }),
        ),
      ),
    ),
  });
  return m;
}
