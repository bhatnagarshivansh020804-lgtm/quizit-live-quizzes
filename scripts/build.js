// Compresses the big library files once, so visitors download less and the small server stays free.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const NM = path.join(__dirname, '..', 'node_modules');
const OUT = path.join(__dirname, '..', '.cache', 'gz');
const FOLDERS = { pdfjs: 'pdfjs-dist/build', tesseract: 'tesseract.js/dist', 'tesseract-core': 'tesseract.js-core' };
const FILES = { 'jszip.min.js': 'jszip/dist/jszip.min.js', 'qrcode.js': 'qrcode-generator/qrcode.js' };

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
let before = 0;
let after = 0;
function pack(url, file) {
  const raw = fs.readFileSync(file);
  const gz = zlib.gzipSync(raw, { level: 9 });
  before += raw.length;
  after += gz.length;
  fs.writeFileSync(path.join(OUT, url.replaceAll('/', '__') + '.gz'), gz);
}
for (const [url, dir] of Object.entries(FOLDERS)) {
  for (const f of fs.readdirSync(path.join(NM, dir))) {
    if (/\.min\.(mjs|js)$|^tesseract-core.*\.(js|wasm)$/.test(f)) pack(`${url}/${f}`, path.join(NM, dir, f));
  }
}
for (const [url, f] of Object.entries(FILES)) pack(url, path.join(NM, f));
console.log(`Compressed library files: ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB`);
