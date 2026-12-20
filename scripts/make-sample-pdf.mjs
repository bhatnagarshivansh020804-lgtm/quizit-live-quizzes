// Writes samples/sample-mcq.pdf — a small text PDF to try the PDF import with.
// Run: node scripts/make-sample-pdf.mjs
import fs from 'node:fs';
import path from 'node:path';

const pages = [
  [
    ['General Science Quiz', 18],
    ['Class 8 - Practice Test', 11],
    ['', 11],
    ['1. Which planet is known as the Red Planet?', 12],
    ['(a) Venus (b) Mars (c) Jupiter (d) Saturn', 12],
    ['', 11],
    ['2. What is the chemical formula of water?', 12],
    ['A. CO2', 12], ['B. H2O', 12], ['C. O2', 12], ['D. NaCl', 12],
    ['', 11],
    ['3. Which of the following are mammals?', 12],
    ['a) Dolphin', 12], ['b) Shark', 12], ['c) Bat', 12], ['d) Penguin', 12],
    ['Answer: a, c', 12],
    ['Explanation: Dolphins and bats feed their young with milk.', 12],
    ['', 11],
    ['4. The Sun is a star.', 12],
    ['A. True', 12], ['B. False', 12],
    ['', 11],
    ['5. What part of the plant carries out photosynthesis', 12],
    ['mainly?', 12],
    ['(a) Root (b) Stem', 12],
    ['(c) Leaf (d) Flower', 12],
  ],
  [
    ['6. Which gas do humans breathe out the most of?', 12],
    ['A) Oxygen', 12], ['B) Nitrogen', 12], ['C) Carbon dioxide', 12], ['D) Helium', 12],
    ['', 11],
    ['7. Who proposed the theory of relativity?', 12],
    ['Answer: Albert Einstein', 12],
    ['', 11],
    ['8. How many bones are in the adult human body?', 12],
    ['(a) 106 (b) 206 (c) 306 (d) 406', 12],
    ['', 11],
    ['Answer Key', 14],
    ['1. b 2. B 4. A 5. c 6. B 8. b', 12],
  ],
];

const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const objects = [];
const add = (body) => { objects.push(body); return objects.length; };

const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
const pagesId = objects.length + 1 + pages.length * 2; // reserve
const pageIds = [];
for (const lines of pages) {
  let y = 790;
  let stream = 'BT\n';
  for (const [text, size] of lines) {
    if (text) stream += `/F1 ${size} Tf 1 0 0 1 60 ${y} Tm (${esc(text)}) Tj\n`;
    y -= size + 8;
  }
  stream += 'ET';
  const contentId = add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  pageIds.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`));
}
add(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`);
const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

let pdf = '%PDF-1.4\n';
const offsets = [];
objects.forEach((body, i) => {
  offsets.push(Buffer.byteLength(pdf));
  pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
});
const xref = Buffer.byteLength(pdf);
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
pdf += offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

const out = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', 'samples', 'sample-mcq.pdf');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, pdf, 'latin1');
console.log('Wrote', out);
