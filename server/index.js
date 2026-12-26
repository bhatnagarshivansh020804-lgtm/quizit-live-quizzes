const path = require('path');
const crypto = require('crypto');
const http = require('http');
const express = require('express');
const compression = require('compression');
const { Server } = require('socket.io');

const dbFromHost = !!process.env.DATABASE_URL;
// .env.local is written by the Neon tool; neither file overrides real environment variables
for (const f of ['.env.local', '.env']) {
  try { process.loadEnvFile(path.join(__dirname, '..', f)); } catch { /* no such file */ }
}
// These files on a developer's computer may hold the live site's database address. Test runs and
// lecture mode must not write there by accident, so it takes USE_DATABASE=1 to use it locally.
if (!dbFromHost && process.env.NODE_ENV !== 'production' && process.env.USE_DATABASE !== '1') delete process.env.DATABASE_URL;

const store = require('./store');
const { createAuth } = require('./auth');
const { createLive } = require('./live');
const { cleanQuiz, cleanQuestion, CATEGORIES } = require('./validate');

const PORT = Number(process.env.PORT) || 3000;
// Lecture mode (scripts/lecture.js): a second port for the temporary join link. Requests arriving
// there can only join and play. Hosting works only on PORT, which is then bound to this computer.
const JOIN_PORT = Number(process.env.JOIN_PORT) || 0;
const isOutside = (req) => JOIN_PORT > 0 && req.socket.localPort === JOIN_PORT;
const isProd = process.env.NODE_ENV === 'production';
const config = {
  appName: process.env.APP_NAME || 'Quiz!t',
  publicUrl: process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`,
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  sessionSecret: process.env.SESSION_SECRET || '',
  secureCookies: isProd,
  // Dev login lets you try everything locally without Google. Never on in production.
  devLogin: !isProd && (process.env.DEV_LOGIN === '1' || !process.env.GOOGLE_CLIENT_ID),
  adsenseClient: process.env.ADSENSE_CLIENT || '',
  adsenseSlotSide: process.env.ADSENSE_SLOT_SIDE || '',
  adsenseSlotBottom: process.env.ADSENSE_SLOT_BOTTOM || '',
  adsenseSlotContent: process.env.ADSENSE_SLOT_CONTENT || '',
  maxQuizzesPerUser: Number(process.env.MAX_QUIZZES_PER_USER) || 200,
  // Google accounts (comma-separated emails) that can review reported public quizzes
  adminEmails: String(process.env.ADMIN_EMAILS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean),
};
// In local developer mode every test login is an admin, so the inbox can be tried out.
const isAdmin = (user) => !!user && (config.devLogin || config.adminEmails.includes(String(user.email || '').toLowerCase()));

// Optional: email each new feedback message to the owner (SMTP_* and FEEDBACK_TO in .env)
const mail = {
  to: process.env.FEEDBACK_TO || '',
  transport: null,
};
if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && mail.to) {
  const port = Number(process.env.SMTP_PORT) || 465;
  mail.transport = require('nodemailer').createTransport({
    host: process.env.SMTP_HOST, port, secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
}

if (!config.sessionSecret) {
  if (isProd) {
    console.error('SESSION_SECRET must be set in production.');
    process.exit(1);
  }
  // Dev only: keep a generated secret on disk so logins survive restarts.
  const fs = require('fs');
  const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  const file = path.join(dir, '.dev-secret');
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'));
  config.sessionSecret = fs.readFileSync(file, 'utf8').trim();
}

if (process.env.RENDER && !process.env.DATABASE_URL) {
  console.error('DATABASE_URL must be set on Render: files saved there are wiped at every restart.');
  process.exit(1);
}

const auth = createAuth(config);
const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 64 * 1024 });
const live = createLive(io, { store, auth, getPublicUrl: () => config.publicUrl, isOutside });

// Render puts more than one proxy in front, and the visitor's address comes first in the list
app.set('trust proxy', process.env.RENDER ? true : 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Google Sign-In popup needs same-origin-allow-popups
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  next();
});
app.get('/healthz', (req, res) => res.type('text').send('ok'));
app.use(compression());
const OUTSIDE_OK = /^\/(join(\/[^/]*)?|api\/config|api\/me|api\/sessions\/[^/]+|(v\/\w+\/)?(css|js)\/.*|vendor\/fonts\/.*|favicon[^/]*|privacy|terms)$/;
app.use((req, res, next) => {
  if (!isOutside(req)) return next();
  delete req.headers.cookie; // never signed in through the join link
  if (req.path === '/') return res.redirect('/join');
  const read = req.method === 'GET' || req.method === 'HEAD';
  if ((read && OUTSIDE_OK.test(req.path) && !/%|\.\./.test(req.path)) || (req.method === 'POST' && req.path === '/api/feedback')) return next();
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found.' });
  return res.status(404).type('html').send(html('404.html'));
});
app.use(express.json({ limit: '2mb' }));
app.use(auth.attachUser);

const PUB = path.join(__dirname, '..', 'public');
// Scripts and styles are linked as /v/<fingerprint>/js/… so browsers can keep them for good, and
// every update is picked up at once: a changed file changes the fingerprint and with it the address.
const VERSION = (() => {
  const fs = require('fs');
  const hash = crypto.createHash('sha256');
  for (const dir of ['css', 'js']) for (const f of fs.readdirSync(path.join(PUB, dir)).sort()) hash.update(f).update(fs.readFileSync(path.join(PUB, dir, f)));
  return hash.digest('hex').slice(0, 10);
})();
const versioned = (html) => (isProd ? html.replace(/(href|src)="\/(css|js)\//g, `$1="/v/${VERSION}/$2/`) : html);
const htmlCache = new Map();
function html(name) {
  if (!isProd || !htmlCache.has(name)) htmlCache.set(name, versioned(require('fs').readFileSync(path.join(PUB, name), 'utf8')));
  return htmlCache.get(name);
}
const page = (name) => (req, res) => res.type('html').set('Cache-Control', 'no-cache').send(html(name));
app.use('/v/:version', (req, res, next) => (/^\/(css|js)\//.test(req.path) ? next() : res.status(404).end()),
  express.static(PUB, { maxAge: '365d', immutable: true, index: false }));

// ---------- public config ----------
function publicConfig(req) {
  return {
    appName: config.appName,
    googleClientId: config.googleClientId,
    devLogin: config.devLogin && !isOutside(req),
    categories: CATEGORIES,
    minPublicQuestions: store.MIN_PUBLIC_QUESTIONS,
    ads: {
      client: config.adsenseClient,
      slotSide: config.adsenseSlotSide,
      slotBottom: config.adsenseSlotBottom,
      slotContent: config.adsenseSlotContent,
    },
  };
}
app.get('/api/config', (req, res) => res.json(publicConfig(req)));

app.get('/ads.txt', (req, res) => {
  if (!config.adsenseClient) return res.status(404).type('text').send('');
  const pub = config.adsenseClient.replace(/^ca-/, '');
  res.type('text').send(`google.com, ${pub}, DIRECT, f08c47fec0942fa0\n`);
});

// ---------- auth ----------
app.get('/api/me', (req, res) => {
  if (!req.user) return res.json({ user: null });
  const { id, name, email, picture } = req.user;
  res.json({ user: { id, name, email, picture, isAdmin: isAdmin(req.user) } });
});

app.post('/api/auth/google', async (req, res) => {
  try {
    const profile = await auth.verifyGoogleCredential(String(req.body.credential || ''));
    const user = store.upsertUser(profile);
    auth.setSession(res, user);
    res.json({ ok: true });
  } catch (err) {
    res.status(401).json({ error: err.message || 'Google sign-in failed.' });
  }
});

app.post('/api/auth/dev', (req, res) => {
  if (!config.devLogin) return res.status(404).json({ error: 'Not available.' });
  const name = String(req.body.name || 'Test Host').trim().slice(0, 40) || 'Test Host';
  const sub = 'dev-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const user = store.upsertUser({ sub, name, email: `${sub}@example.test` });
  auth.setSession(res, user);
  res.json({ ok: true });
});

app.post('/api/auth/logout', (req, res) => {
  auth.clearSession(res);
  res.json({ ok: true });
});

// ---------- quizzes ----------
app.get('/api/quizzes', auth.requireUser, (req, res) => {
  res.json({ quizzes: store.listQuizzes(req.user.id), live: live.hostSessions(req.user.id) });
});

app.post('/api/quizzes', auth.requireUser, (req, res) => {
  if (store.countQuizzes(req.user.id) >= config.maxQuizzesPerUser) {
    return res.status(400).json({ error: `You can keep up to ${config.maxQuizzesPerUser} quizzes. Delete some old ones first.` });
  }
  const quiz = store.createQuiz(req.user.id, cleanQuiz(req.body));
  res.json({ quiz });
});

app.get('/api/quizzes/:id', auth.requireUser, (req, res) => {
  const quiz = store.getQuiz(req.params.id, req.user.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
  res.json({ quiz });
});

app.put('/api/quizzes/:id', auth.requireUser, (req, res) => {
  const quiz = store.updateQuiz(req.params.id, req.user.id, cleanQuiz(req.body));
  if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
  res.json({ quiz });
});

app.delete('/api/quizzes/:id', auth.requireUser, (req, res) => {
  if (!store.deleteQuiz(req.params.id, req.user.id)) return res.status(404).json({ error: 'Quiz not found.' });
  res.json({ ok: true });
});

app.post('/api/quizzes/:id/duplicate', auth.requireUser, (req, res) => {
  const quiz = store.getQuiz(req.params.id, req.user.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
  if (store.countQuizzes(req.user.id) >= config.maxQuizzesPerUser) {
    return res.status(400).json({ error: `You can keep up to ${config.maxQuizzesPerUser} quizzes.` });
  }
  const data = cleanQuiz({ ...quiz, title: (quiz.title + ' (copy)').slice(0, 120), visibility: 'private' });
  data.questions = data.questions.map((q) => cleanQuestion({ ...q, id: undefined }));
  res.json({ quiz: store.createQuiz(req.user.id, data) });
});

// ---------- public quizzes ----------
// Anyone can browse and practise public quizzes; signed-in hosts can copy one into their account.
const recentHits = new Map(); // `${ip}:${id}:${kind}` -> time, so refreshing doesn't inflate counts
function firstHitIn(key, ms) {
  const now = Date.now();
  const last = recentHits.get(key);
  if (last && now - last < ms) return false;
  recentHits.set(key, now);
  if (recentHits.size > 50000) for (const [k, t] of recentHits) if (now - t > ms) recentHits.delete(k);
  return true;
}
const ipKey = (req) => crypto.createHash('sha256').update(String(req.ip) + config.sessionSecret).digest('base64url').slice(0, 16);

function publicQuizBody(q) {
  return {
    id: q.id,
    title: q.title,
    description: q.description,
    category: q.category || '',
    theme: q.theme,
    author: store.getUser(q.ownerId)?.name.split(/\s+/)[0] || '',
    attempts: q.attempts || 0,
    copies: q.copies || 0,
    hidden: !!q.hidden,
    questions: q.questions.filter((x) => x.text).map(({ id, type, text, image, options, correct, accepted, points, explanation }) =>
      ({ id, type, text, image, options, correct, accepted, points, explanation })),
  };
}

app.get('/api/public/quizzes', (req, res) => {
  const limit = Math.min(48, Math.max(1, Number(req.query.limit) || 24));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  res.json(store.listPublicQuizzes({
    search: String(req.query.q || '').slice(0, 100),
    category: CATEGORIES.includes(req.query.category) ? req.query.category : '',
    sort: req.query.sort === 'new' ? 'new' : 'popular',
    limit, offset,
  }));
});

app.get('/api/public/quizzes/:id', (req, res) => {
  const admin = isAdmin(req.user);
  const q = store.getPublicQuiz(req.params.id, { admin });
  if (!q) return res.status(404).json({ error: 'This quiz is not public (or no longer exists).' });
  res.json({ quiz: publicQuizBody(q), isOwner: !!req.user && req.user.id === q.ownerId, isAdmin: admin });
});

app.post('/api/public/quizzes/:id/attempt', (req, res) => {
  const q = store.getPublicQuiz(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quiz not found.' });
  if (firstHitIn(`${ipKey(req)}:${q.id}:a`, 30 * 60 * 1000)) store.bumpStat(q.id, 'attempts');
  res.json({ ok: true });
});

app.post('/api/public/quizzes/:id/copy', auth.requireUser, (req, res) => {
  const q = store.getPublicQuiz(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quiz not found.' });
  if (store.countQuizzes(req.user.id) >= config.maxQuizzesPerUser) {
    return res.status(400).json({ error: `You can keep up to ${config.maxQuizzesPerUser} quizzes. Delete some old ones first.` });
  }
  const data = cleanQuiz({ ...q, visibility: 'private' });
  data.questions = data.questions.map((x) => cleanQuestion({ ...x, id: undefined }));
  const copy = store.createQuiz(req.user.id, { ...data, copiedFrom: q.id });
  if (q.ownerId !== req.user.id) store.bumpStat(q.id, 'copies');
  res.json({ quiz: { id: copy.id } });
});

app.post('/api/public/quizzes/:id/report', (req, res) => {
  const q = store.getPublicQuiz(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quiz not found.' });
  store.reportQuiz(q.id, ipKey(req), String(req.body.reason || ''));
  res.json({ ok: true });
});

// ---------- feedback ----------
const FEEDBACK_KINDS = ['Idea', 'Problem', 'Praise', 'Question', 'Other'];
const feedbackHits = new Map(); // ip -> [times]
app.post('/api/feedback', (req, res) => {
  const b = req.body || {};
  if (b.website) return res.json({ ok: true }); // hidden field: only bots fill it
  const message = String(b.message || '').replace(/\u0000/g, '').trim().slice(0, 2000);
  if (message.length < 3) return res.status(400).json({ error: 'Please write a little more.' });
  const key = ipKey(req);
  const now = Date.now();
  const recent = (feedbackHits.get(key) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (recent.length >= 5) return res.status(429).json({ error: 'Thanks! You have sent several messages already. Please try again a bit later.' });
  feedbackHits.set(key, [...recent, now]);
  const email = String(b.email || '').trim().slice(0, 120);
  const item = store.addFeedback({
    kind: FEEDBACK_KINDS.includes(b.kind) ? b.kind : 'Other',
    message,
    name: String(b.name || '').trim().slice(0, 60) || (req.user ? req.user.name : ''),
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : (req.user ? req.user.email : ''),
    page: String(b.page || '').slice(0, 200),
    signedIn: !!req.user,
  });
  if (mail.transport) {
    mail.transport.sendMail({
      from: `"${config.appName} feedback" <${process.env.SMTP_USER}>`,
      to: mail.to,
      replyTo: item.email || undefined,
      subject: `[${config.appName}] ${item.kind}: ${message.slice(0, 60).replace(/\s+/g, ' ')}`,
      text: `${message}\n\nFrom: ${item.name || 'anonymous'}${item.email ? ` <${item.email}>` : ''}\nPage: ${item.page || '-'}\n\nAll feedback: ${config.publicUrl}/admin/feedback`,
    }).catch((err) => console.error('Feedback email failed:', err.message));
  }
  res.json({ ok: true });
});

app.get('/api/admin/feedback', auth.requireUser, (req, res) => {
  if (!isAdmin(req.user)) return res.status(403).json({ error: 'Admins only.' });
  res.json({ feedback: store.listFeedback(), emailOn: !!mail.transport });
});
app.post('/api/admin/feedback/:id', auth.requireUser, (req, res) => {
  if (!isAdmin(req.user)) return res.status(403).json({ error: 'Admins only.' });
  if (!store.updateFeedback(req.params.id, req.body || {})) return res.status(404).json({ error: 'Not found.' });
  res.json({ ok: true });
});
app.delete('/api/admin/feedback/:id', auth.requireUser, (req, res) => {
  if (!isAdmin(req.user)) return res.status(403).json({ error: 'Admins only.' });
  if (!store.deleteFeedback(req.params.id)) return res.status(404).json({ error: 'Not found.' });
  res.json({ ok: true });
});

// admins (ADMIN_EMAILS) review reported quizzes
app.get('/api/admin/reported', auth.requireUser, (req, res) => {
  if (!isAdmin(req.user)) return res.status(403).json({ error: 'Admins only.' });
  res.json({ quizzes: store.listReported() });
});
app.post('/api/admin/quizzes/:id/hidden', auth.requireUser, (req, res) => {
  if (!isAdmin(req.user)) return res.status(403).json({ error: 'Admins only.' });
  if (!store.setHidden(req.params.id, !!req.body.hidden)) return res.status(404).json({ error: 'Quiz not found.' });
  res.json({ ok: true });
});

// ---------- live sessions ----------
app.post('/api/sessions', auth.requireUser, (req, res) => {
  const quiz = store.getQuiz(String(req.body.quizId || ''), req.user.id);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
  try {
    const s = live.createSession(req.user, quiz);
    res.json({ code: s.code, joinUrl: live.joinUrl(s.code) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/sessions/:code', (req, res) => {
  res.json(live.sessionStatus(req.params.code));
});

app.get('/api/sessions/:code/results.csv', auth.requireUser, (req, res) => {
  const s = live.getSession(req.params.code);
  if (!s || s.hostId !== req.user.id) return res.status(404).send('Session not found.');
  const safe = s.title.replace(/[^\w\- ]+/g, '').trim().slice(0, 40) || 'results';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safe} - ${s.code}.csv"`);
  res.send(live.resultsCsv(s));
});

// ---------- saved results (final leaderboards of past sessions) ----------
app.get('/api/results', auth.requireUser, (req, res) => {
  res.json({ results: store.listResults(req.user.id) });
});

app.get('/api/results/:id', auth.requireUser, (req, res) => {
  const r = store.getResult(req.params.id, req.user.id);
  if (!r) return res.status(404).json({ error: 'Result not found.' });
  const { csv, ...rest } = r;
  res.json({ result: rest });
});

app.get('/api/results/:id/results.csv', auth.requireUser, (req, res) => {
  const r = store.getResult(req.params.id, req.user.id);
  if (!r) return res.status(404).send('Result not found.');
  const safe = r.title.replace(/[^\w\- ]+/g, '').trim().slice(0, 40) || 'results';
  const day = new Date(r.endedAt).toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safe} - ${day}.csv"`);
  res.send(r.csv);
});

app.delete('/api/results/:id', auth.requireUser, (req, res) => {
  if (!store.deleteResult(req.params.id, req.user.id)) return res.status(404).json({ error: 'Result not found.' });
  res.json({ ok: true });
});

// ---------- pages ----------
app.get('/', page('index.html'));
app.get('/dashboard', auth.requirePage, page('dashboard.html'));
app.get('/editor', auth.requirePage, page('editor.html'));
app.get('/host/:code', auth.requirePage, page('host.html'));
app.get('/present/:code', auth.requirePage, page('host.html')); // projector window (host only)
let joinPage = null;
app.get(['/join', '/join/:code'], (req, res, next) => {
  if (!isOutside(req) && !isProd) return next();
  try {
    joinPage ||= require('./join-page').buildJoinPage(publicConfig(req));
  } catch (err) {
    console.error(err.message);
    return next(); // the normal page still works, just with more requests
  }
  const gzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.type('html').set('Vary', 'Accept-Encoding').set('Cache-Control', 'private, no-cache');
  if (gzip) res.set('Content-Encoding', 'gzip');
  return res.send(gzip ? joinPage.gzip : joinPage.plain);
}, page('play.html'));
app.get('/explore', page('explore.html'));
app.get('/admin/feedback', auth.requirePage, page('admin.html'));
// Public quiz page: the title and description go into the HTML so link previews and search engines see them
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
app.get('/q/:id', (req, res) => {
  const q = store.getPublicQuiz(req.params.id, { admin: isAdmin(req.user) });
  if (!q) return res.status(404).type('html').send(html('404.html'));
  const desc = q.description || `A free ${q.questions.length}-question ${q.category ? q.category.toLowerCase() + ' ' : ''}quiz. Practise it online or host it live.`;
  res.type('html').send(html('quiz.html')
    .replaceAll('{qtitle}', escHtml(q.title))
    .replaceAll('{qdesc}', escHtml(desc.slice(0, 200)))
    .replaceAll('{app}', escHtml(config.appName)));
});
app.get('/robots.txt', (req, res) => {
  res.type('text').send(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /dashboard\nDisallow: /editor\nDisallow: /host/\nDisallow: /present/\nDisallow: /admin/\nSitemap: ${config.publicUrl}/sitemap.xml\n`);
});
app.get('/sitemap.xml', (req, res) => {
  const urls = ['/', '/explore', '/join', '/privacy', '/terms']
    .concat(store.listPublicQuizzes({ limit: 5000 }).quizzes.map((q) => `/q/${q.id}`));
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${escHtml(config.publicUrl + u)}</loc></url>`).join('\n')}\n</urlset>\n`);
});
app.get('/privacy', page('privacy.html'));
app.get('/terms', page('terms.html'));

// Large library files are compressed once, by "npm run build", instead of on every request
const GZ_DIR = path.join(__dirname, '..', '.cache', 'gz');
app.use('/vendor', (req, res, next) => {
  const name = req.path.slice(1).replaceAll('/', '__');
  const file = path.join(GZ_DIR, name + '.gz');
  if (!/^[\w.-]+$/.test(name) || !/\bgzip\b/.test(req.headers['accept-encoding'] || '') || !require('fs').existsSync(file)) return next();
  res.type(path.extname(name));
  return res.sendFile(file, { dotfiles: 'allow', maxAge: '30d', headers: { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } });
});
// pdf.js is served straight from node_modules so the browser can read PDFs locally
app.use('/vendor/pdfjs', express.static(path.join(__dirname, '..', 'node_modules', 'pdfjs-dist', 'build'), { maxAge: '7d' }));
app.get('/vendor/qrcode.js', (req, res) => res.sendFile(path.join(__dirname, '..', 'node_modules', 'qrcode-generator', 'qrcode.js'), { maxAge: '7d' }));
app.get('/vendor/fonts/inter.woff2', (req, res) => res.sendFile(path.join(__dirname, '..', 'node_modules', '@fontsource-variable', 'inter', 'files', 'inter-latin-wght-normal.woff2'), { maxAge: '30d' }));
app.get('/vendor/jszip.min.js', (req, res) => res.sendFile(path.join(__dirname, '..', 'node_modules', 'jszip', 'dist', 'jszip.min.js'), { maxAge: '7d' }));
// OCR (reading text from images and scanned PDFs) runs in the browser with Tesseract.js
const NM = path.join(__dirname, '..', 'node_modules');
app.use('/vendor/tesseract', express.static(path.join(NM, 'tesseract.js', 'dist'), { maxAge: '7d' }));
app.use('/vendor/tesseract-core', express.static(path.join(NM, 'tesseract.js-core'), { maxAge: '7d' }));
const OCR_LANGS = { eng: 'eng', hin: 'hin' };
app.get('/vendor/tessdata/:file', (req, res) => {
  const m = /^(\w+)\.traineddata\.gz$/.exec(req.params.file);
  if (!m || !OCR_LANGS[m[1]]) return res.status(404).end();
  res.sendFile(path.join(NM, '@tesseract.js-data', m[1], '4.0.0_best_int', `${m[1]}.traineddata.gz`), {
    maxAge: '30d',
    headers: { 'Content-Type': 'application/octet-stream' },
  });
});
app.use(express.static(PUB, { extensions: ['html'], maxAge: 0 }));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((req, res) => res.status(404).type('html').send(html('404.html')));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That quiz is too large to save.' });
  res.status(500).json({ error: 'Something went wrong.' });
});

if (JOIN_PORT) {
  const joinServer = http.createServer(app);
  io.attach(joinServer);
  joinServer.listen(JOIN_PORT, '127.0.0.1');
}

const ready = store.load().then(() => server.listen(PORT, JOIN_PORT ? '127.0.0.1' : undefined, () => {
  console.log(`${config.appName} running at ${config.publicUrl}`);
  if (config.devLogin) console.log('Dev login is ON (no GOOGLE_CLIENT_ID set). Set GOOGLE_CLIENT_ID for real Google sign-in.');
})).catch((err) => {
  console.error('Could not start:', err.message);
  process.exit(1);
});

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    if (stopping) return;
    stopping = true;
    live.archiveAll();
    setTimeout(() => process.exit(1), 20_000).unref(); // hosts allow about 30 seconds
    // a brief database problem is worth a few tries before giving up
    for (let i = 0; i < 5; i++) {
      try { await store.flush(); break; } catch { await new Promise((r) => setTimeout(r, 1500)); }
    }
    process.exit(0);
  });
}

module.exports = {
  ready,
  live,
  setPublicUrl(url) {
    config.publicUrl = url;
    live.refreshHosts();
  },
};
