// The student page packed into one small compressed response, for lecture mode.
// The free temporary link limits simultaneous requests, so 100 phones each fetching ten files get
// refused; with this each phone needs one page, one status check and one live connection.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

function buildJoinPage(config) {
  const names = [];
  const common = read('public', 'js', 'common.js')
    .replace(/^export ((?:async )?function\*?|const|class) ([\w$]+)/gm, (_, kind, name) => { names.push(name); return `${kind} ${name}`; });
  if (/^export /m.test(common)) throw new Error('join-page: unsupported export in common.js');
  const play = read('public', 'js', 'play.js')
    .replace(/^import (\{[^}]+\}) from '\.\/common\.js';/m, 'const $1 = QZ_COMMON;');
  if (/^import /m.test(play)) throw new Error('join-page: unsupported import in play.js');
  const js = `const QZ_COMMON = (() => {\n${common}\nreturn { ${names.join(', ')} };\n})();\n${play}`
    .replaceAll("import('./feedback.js')", "import('/js/feedback.js')");
  const io = read('node_modules', 'socket.io', 'client-dist', 'socket.io.min.js').replace(/\/\/# sourceMappingURL=.*/, '');
  // phones use their own system font here; skipping the web font saves 48 KB each
  const css = read('public', 'css', 'style.css').replace(/@font-face\s*\{[^}]*\}/, '');
  const icon = 'data:image/svg+xml,' + encodeURIComponent(read('public', 'favicon.svg'));
  const safe = (s) => s.replace(/<\/(script|style)/gi, '<\\/$1');

  const swap = (html, a, b) => {
    if (!html.includes(a)) throw new Error('join-page: play.html changed, missing ' + a);
    return html.replace(a, () => b);
  };
  let html = read('public', 'play.html');
  html = swap(html, 'href="/favicon.svg"', `href="${icon}"`);
  html = html.replace(/\s*<link rel="preload"[^>]*>/, '');
  html = swap(html, '<link rel="stylesheet" href="/css/style.css">', `<style>${safe(css)}</style>`);
  html = swap(html, '<script src="/socket.io/socket.io.min.js"></script>',
    `<script>window.QZ_CONFIG=${JSON.stringify(config).replace(/</g, '\\u003c')}</script>\n  <script>${safe(io)}</script>`);
  html = swap(html, '<script type="module" src="/js/play.js"></script>', `<script type="module">${safe(js)}</script>`);
  return { plain: Buffer.from(html), gzip: zlib.gzipSync(html, { level: 9 }) };
}

module.exports = { buildJoinPage };
