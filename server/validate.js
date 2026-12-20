// Cleans quiz data coming from the browser so stored quizzes always have a known shape.
const crypto = require('crypto');

const LIMITS = {
  title: 120,
  description: 500,
  questions: 300,
  questionText: 1000,
  options: 10,
  optionText: 300,
  accepted: 10,
  explanation: 1000,
  imageUrl: 1000,
};

const TYPES = ['single', 'multi', 'truefalse', 'poll', 'short', 'open'];
const THEMES = ['violet', 'ocean', 'sunset', 'forest', 'rose', 'slate'];
const TIME_LIMITS = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 300];
const VISIBILITY = ['private', 'public'];
// Subjects a public quiz can be filed under on the Explore page
const CATEGORIES = [
  'General knowledge', 'Science', 'Maths', 'English', 'Hindi', 'History', 'Geography', 'Civics',
  'Computers', 'Current affairs', 'Business', 'Health', 'Sports', 'Entertainment', 'Exam prep', 'Fun', 'Other',
];

function str(v, max) {
  return String(v ?? '').replace(/\u0000/g, '').trim().slice(0, max);
}

function int(v, min, max, fallback) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function bool(v, fallback) {
  return typeof v === 'boolean' ? v : fallback;
}

function cleanImage(v) {
  const s = str(v, LIMITS.imageUrl);
  if (!s) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

function cleanQuestion(q) {
  q = q && typeof q === 'object' ? q : {};
  const type = TYPES.includes(q.type) ? q.type : 'single';
  let options = Array.isArray(q.options) ? q.options.slice(0, LIMITS.options).map((o) => str(o, LIMITS.optionText)) : [];
  let correct = Array.isArray(q.correct) ? q.correct.map(Number).filter(Number.isInteger) : [];
  let accepted = [];

  if (type === 'truefalse') {
    options = ['True', 'False'];
    correct = correct.filter((i) => i === 0 || i === 1).slice(0, 1);
  } else if (type === 'single' || type === 'multi' || type === 'poll') {
    if (options.length < 2) while (options.length < 2) options.push('');
    correct = [...new Set(correct.filter((i) => i >= 0 && i < options.length))];
    if (type === 'single') correct = correct.slice(0, 1);
    if (type === 'poll') correct = [];
  } else {
    options = [];
    correct = [];
    if (type === 'short') {
      accepted = (Array.isArray(q.accepted) ? q.accepted : [])
        .map((a) => str(a, LIMITS.optionText))
        .filter(Boolean)
        .slice(0, LIMITS.accepted);
    }
  }

  const timeLimit = TIME_LIMITS.includes(Number(q.timeLimit)) ? Number(q.timeLimit) : 30;
  const scored = type === 'single' || type === 'multi' || type === 'truefalse' || type === 'short';

  return {
    id: /^[\w-]{4,24}$/.test(q.id || '') ? q.id : crypto.randomBytes(6).toString('base64url'),
    type,
    text: str(q.text, LIMITS.questionText),
    image: cleanImage(q.image),
    options,
    correct,
    accepted,
    timeLimit,
    points: scored ? int(q.points, 0, 2000, 1000) : 0,
    explanation: str(q.explanation, LIMITS.explanation),
  };
}

function cleanQuiz(body) {
  body = body && typeof body === 'object' ? body : {};
  const s = body.settings && typeof body.settings === 'object' ? body.settings : {};
  const questions = (Array.isArray(body.questions) ? body.questions : []).slice(0, LIMITS.questions).map(cleanQuestion);
  return {
    title: str(body.title, LIMITS.title) || 'Untitled quiz',
    description: str(body.description, LIMITS.description),
    theme: THEMES.includes(body.theme) ? body.theme : 'violet',
    visibility: VISIBILITY.includes(body.visibility) ? body.visibility : 'private',
    category: CATEGORIES.includes(body.category) ? body.category : '',
    settings: {
      speedBonus: bool(s.speedBonus, true),
      showLeaderboard: bool(s.showLeaderboard, true),
      shuffleQuestions: bool(s.shuffleQuestions, false),
      shuffleOptions: bool(s.shuffleOptions, false),
      autoReveal: bool(s.autoReveal, true),
      showAnswersToPlayers: bool(s.showAnswersToPlayers, true),
      allowLateJoin: bool(s.allowLateJoin, true),
      maxPlayers: int(s.maxPlayers, 2, 1000, 300),
    },
    questions,
  };
}

module.exports = { cleanQuiz, cleanQuestion, LIMITS, TYPES, THEMES, TIME_LIMITS, CATEGORIES };
