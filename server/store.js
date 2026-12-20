// Tiny JSON-file database. Good for a single server instance.
// For heavy traffic, swap these functions for a real database (Postgres, MongoDB, Firestore...).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

let db = { users: {}, quizzes: {}, results: {} };
const MAX_RESULTS_PER_HOST = 100;
let saveTimer = null;

function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    try {
      db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      db.users ||= {};
      db.quizzes ||= {};
      db.results ||= {};
      db.feedback ||= {};
    } catch (err) {
      console.error('Could not read database file, starting empty:', err.message);
      fs.copyFileSync(DB_FILE, DB_FILE + '.broken-' + Date.now());
    }
  }
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 300);
}

function flush() {
  clearTimeout(saveTimer);
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}

function newId() {
  return crypto.randomBytes(9).toString('base64url');
}

// ---- users ----
function upsertUser({ sub, email, name, picture }) {
  const id = 'g_' + sub;
  const now = Date.now();
  const existing = db.users[id];
  db.users[id] = {
    id,
    email: email || '',
    name: name || (email ? email.split('@')[0] : 'Host'),
    picture: picture || '',
    createdAt: existing ? existing.createdAt : now,
    lastLoginAt: now,
  };
  save();
  return db.users[id];
}

function getUser(id) {
  return db.users[id] || null;
}

// ---- quizzes ----
function listQuizzes(ownerId) {
  return Object.values(db.quizzes)
    .filter((q) => q.ownerId === ownerId)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((q) => ({
      id: q.id,
      title: q.title,
      description: q.description,
      questionCount: q.questions.length,
      theme: q.theme,
      updatedAt: q.updatedAt,
      createdAt: q.createdAt,
      timesHosted: q.timesHosted || 0,
      visibility: q.visibility || 'private',
      hidden: !!q.hidden,
      attempts: q.attempts || 0,
      copies: q.copies || 0,
    }));
}

// ---- public quizzes (listed on the home and Explore pages) ----
const MIN_PUBLIC_QUESTIONS = 3;

function isListed(q) {
  return q && q.visibility === 'public' && !q.hidden && q.questions.filter((x) => x.text).length >= MIN_PUBLIC_QUESTIONS;
}

function authorName(ownerId) {
  const u = db.users[ownerId];
  return u ? String(u.name || '').trim().split(/\s+/)[0].slice(0, 30) : '';
}

function publicSummary(q) {
  return {
    id: q.id,
    title: q.title,
    description: (q.description || '').slice(0, 160),
    category: q.category || '',
    theme: q.theme,
    questionCount: q.questions.length,
    author: authorName(q.ownerId),
    attempts: q.attempts || 0,
    copies: q.copies || 0,
    publishedAt: q.publishedAt || q.updatedAt,
  };
}

function listPublicQuizzes({ search = '', category = '', sort = 'popular', limit = 24, offset = 0 } = {}) {
  const words = String(search).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  let list = Object.values(db.quizzes).filter(isListed);
  if (category) list = list.filter((q) => q.category === category);
  if (words.length) {
    list = list.filter((q) => {
      const hay = `${q.title} ${q.description} ${q.category}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }
  const score = (q) => (q.attempts || 0) + (q.copies || 0) * 4 + (q.timesHosted || 0) * 3;
  list.sort(sort === 'new'
    ? (a, b) => (b.publishedAt || 0) - (a.publishedAt || 0)
    : (a, b) => score(b) - score(a) || (b.publishedAt || 0) - (a.publishedAt || 0));
  return { total: list.length, quizzes: list.slice(offset, offset + limit).map(publicSummary) };
}

// A public quiz, or any quiz for an admin (so they can review hidden ones)
function getPublicQuiz(id, { admin = false } = {}) {
  const q = db.quizzes[id];
  if (!q) return null;
  if (admin ? q.visibility !== 'public' : !isListed(q)) return null;
  return q;
}

function bumpStat(id, key) {
  const q = db.quizzes[id];
  if (!q) return;
  q[key] = (q[key] || 0) + 1;
  save();
}

// Visitors can flag a public quiz. After enough separate reports it is taken off the public list
// until an admin reviews it.
const HIDE_AFTER_REPORTS = 5;
function reportQuiz(id, reporterKey, reason) {
  const q = db.quizzes[id];
  if (!q) return false;
  q.reports ||= [];
  if (q.reports.some((r) => r.by === reporterKey)) return true;
  q.reports.push({ by: reporterKey, reason: String(reason || '').slice(0, 300), at: Date.now() });
  if (q.reports.length >= HIDE_AFTER_REPORTS) q.hidden = true;
  save();
  return true;
}

function setHidden(id, hidden) {
  const q = db.quizzes[id];
  if (!q) return false;
  q.hidden = !!hidden;
  if (!hidden) q.reports = [];
  save();
  return true;
}

function listReported() {
  return Object.values(db.quizzes)
    .filter((q) => q.visibility === 'public' && (q.hidden || q.reports?.length))
    .map((q) => ({ ...publicSummary(q), hidden: !!q.hidden, reports: (q.reports || []).map((r) => r.reason).filter(Boolean) }));
}

function getQuiz(id, ownerId) {
  const q = db.quizzes[id];
  if (!q || q.ownerId !== ownerId) return null;
  return q;
}

function createQuiz(ownerId, data) {
  const id = newId();
  const now = Date.now();
  db.quizzes[id] = {
    ...data, id, ownerId, createdAt: now, updatedAt: now, timesHosted: 0,
    publishedAt: data.visibility === 'public' ? now : undefined,
  };
  save();
  return db.quizzes[id];
}

function updateQuiz(id, ownerId, data) {
  const q = getQuiz(id, ownerId);
  if (!q) return null;
  const now = Date.now();
  const publishedAt = data.visibility === 'public' && q.visibility !== 'public' ? now : q.publishedAt;
  db.quizzes[id] = { ...q, ...data, id, ownerId, updatedAt: now, publishedAt };
  save();
  return db.quizzes[id];
}

function deleteQuiz(id, ownerId) {
  if (!getQuiz(id, ownerId)) return false;
  delete db.quizzes[id];
  save();
  return true;
}

function markHosted(id) {
  if (db.quizzes[id]) {
    db.quizzes[id].timesHosted = (db.quizzes[id].timesHosted || 0) + 1;
    save();
  }
}

function countQuizzes(ownerId) {
  let n = 0;
  for (const q of Object.values(db.quizzes)) if (q.ownerId === ownerId) n++;
  return n;
}

// ---- saved session results (final leaderboards) ----
function saveResult(result) {
  const id = newId();
  db.results[id] = { ...result, id };
  const mine = Object.values(db.results).filter((r) => r.hostId === result.hostId).sort((a, b) => b.endedAt - a.endedAt);
  for (const old of mine.slice(MAX_RESULTS_PER_HOST)) delete db.results[old.id];
  save();
  return db.results[id];
}

function listResults(hostId) {
  return Object.values(db.results)
    .filter((r) => r.hostId === hostId)
    .sort((a, b) => b.endedAt - a.endedAt)
    .map(({ csv, leaderboard, questions, ...rest }) => ({
      ...rest,
      winners: leaderboard.slice(0, 3).map((p) => ({ name: p.name, score: p.score })),
    }));
}

function getResult(id, hostId) {
  const r = db.results[id];
  return r && r.hostId === hostId ? r : null;
}

function deleteResult(id, hostId) {
  if (!getResult(id, hostId)) return false;
  delete db.results[id];
  save();
  return true;
}

// ---- feedback from visitors (read by the site owner) ----
const MAX_FEEDBACK = 5000;
function addFeedback(item) {
  db.feedback ||= {};
  const id = newId();
  db.feedback[id] = { ...item, id, at: Date.now(), read: false };
  const all = Object.values(db.feedback).sort((a, b) => b.at - a.at);
  for (const old of all.slice(MAX_FEEDBACK)) delete db.feedback[old.id];
  save();
  return db.feedback[id];
}
function listFeedback() {
  return Object.values(db.feedback || {}).sort((a, b) => b.at - a.at);
}
function updateFeedback(id, patch) {
  const f = db.feedback?.[id];
  if (!f) return false;
  if ('read' in patch) f.read = !!patch.read;
  save();
  return true;
}
function deleteFeedback(id) {
  if (!db.feedback?.[id]) return false;
  delete db.feedback[id];
  save();
  return true;
}

module.exports = {
  addFeedback, listFeedback, updateFeedback, deleteFeedback,
  load, flush, newId,
  upsertUser, getUser,
  listQuizzes, getQuiz, createQuiz, updateQuiz, deleteQuiz, markHosted, countQuizzes,
  listPublicQuizzes, getPublicQuiz, isListed, bumpStat, reportQuiz, setHidden, listReported, MIN_PUBLIC_QUESTIONS,
  saveResult, listResults, getResult, deleteResult,
};
