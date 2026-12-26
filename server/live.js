// Live sessions: one host controls, many participants follow along in real time.
// Sessions live in memory: a session link works only while that session exists.
const crypto = require('crypto');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I confusion
const CODE_LENGTH = 6;
const ENDED_KEEP_MS = 2 * 60 * 60 * 1000;   // keep final results 2h after ending
const IDLE_MS = 3 * 60 * 60 * 1000;         // close sessions idle for 3h
const MAX_AGE_MS = 12 * 60 * 60 * 1000;     // hard cap 12h
const GRACE_MS = 1500;                      // network grace for late answers
const MAX_ACTIVE_PER_HOST = 5;

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function normalizeText(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanName(raw) {
  return String(raw || '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
}

const SCORED = new Set(['single', 'multi', 'truefalse', 'short']);
const CHOICE = new Set(['single', 'multi', 'truefalse', 'poll']);

// isOutside(req): true for visitors on the lecture-mode join link, who may never host
function createLive(io, { store, auth, getPublicUrl, isOutside = () => false }) {
  const sessions = new Map();
  const endedCodes = new Map(); // code -> endedAt, to tell late visitors the session is over
  const joinHits = new Map();   // ip -> { count, resetAt }

  function newCode() {
    for (let tries = 0; tries < 50; tries++) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
      if (!sessions.has(code) && !endedCodes.has(code)) return code;
    }
    throw new Error('Could not allocate a session code');
  }

  function joinUrl(code) {
    return `${getPublicUrl().replace(/\/$/, '')}/join/${code}`;
  }

  // ---------- creating sessions ----------
  function createSession(user, quiz) {
    const active = [...sessions.values()].filter((s) => s.hostId === user.id && s.phase !== 'ended');
    if (active.length >= MAX_ACTIVE_PER_HOST) {
      throw new Error(`You already have ${MAX_ACTIVE_PER_HOST} live sessions open. End one first.`);
    }
    if (!quiz.questions.length) throw new Error('Add at least one question before going live.');

    let questions = quiz.questions.map((q) => JSON.parse(JSON.stringify(q)));
    if (quiz.settings.shuffleQuestions) questions = shuffle(questions);
    if (quiz.settings.shuffleOptions) {
      questions = questions.map((q) => {
        if (!CHOICE.has(q.type) || q.type === 'truefalse') return q;
        const order = shuffle(q.options.map((_, i) => i));
        return {
          ...q,
          options: order.map((i) => q.options[i]),
          correct: q.correct.map((c) => order.indexOf(c)).sort((a, b) => a - b),
        };
      });
    }

    const code = newCode();
    const now = Date.now();
    const session = {
      code,
      hostId: user.id,
      hostName: user.name,
      quizId: quiz.id,
      title: quiz.title,
      theme: quiz.theme,
      settings: { ...quiz.settings },
      questions,
      phase: 'lobby',
      index: -1,   // question on screen; goes back when the host shows an earlier one again
      reached: -1, // furthest question opened so far
      questionStart: 0,
      questionEnd: 0,
      timer: null,
      locked: false,
      players: new Map(),
      createdAt: now,
      lastActivity: now,
      endedAt: 0,
      hostDirty: false,
    };
    sessions.set(code, session);
    store.markHosted(quiz.id);
    return session;
  }

  function getSession(code) {
    return sessions.get(String(code || '').toUpperCase()) || null;
  }

  function sessionStatus(code) {
    code = String(code || '').toUpperCase();
    const s = sessions.get(code);
    if (s) {
      return {
        exists: true,
        code,
        title: s.title,
        theme: s.theme,
        phase: s.phase,
        joinable: canJoinNew(s).ok,
        reason: canJoinNew(s).error || '',
      };
    }
    if (endedCodes.has(code)) return { exists: false, ended: true, code };
    return { exists: false, code };
  }

  function canJoinNew(s) {
    if (s.phase === 'ended') return { ok: false, error: 'This session has ended.' };
    if (s.locked) return { ok: false, error: 'The host has locked this session. No new players can join.' };
    if (s.phase !== 'lobby' && !s.settings.allowLateJoin) return { ok: false, error: 'This session has already started.' };
    if (s.players.size >= s.settings.maxPlayers) return { ok: false, error: 'This session is full.' };
    return { ok: true };
  }

  // ---------- scoring helpers ----------
  function rankedPlayers(s) {
    return [...s.players.values()].sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
  }

  // equal scores share a rank
  function rankMap(s) {
    const map = new Map();
    let rank = 0;
    let prev = null;
    rankedPlayers(s).forEach((p, i) => {
      if (p.score !== prev) { rank = i + 1; prev = p.score; }
      map.set(p.id, rank);
    });
    return map;
  }

  function rankOf(s, player, ranks) {
    return (ranks || rankMap(s)).get(player.id) || s.players.size;
  }

  // gain: points from the latest question; was: place in the list before it (0 = first)
  function leaderboard(s, n = 10) {
    const gain = (p) => p.answers[s.reached]?.points || 0;
    const before = new Map([...s.players.values()]
      .sort((a, b) => (b.score - gain(b)) - (a.score - gain(a)) || a.joinedAt - b.joinedAt)
      .map((p, i) => [p.id, i]));
    return rankedPlayers(s).slice(0, n).map((p) => ({ id: p.id, name: p.name, score: p.score, streak: p.streak, gain: gain(p), was: before.get(p.id) }));
  }

  function currentQuestion(s) {
    return s.index >= 0 && s.index < s.questions.length ? s.questions[s.index] : null;
  }

  function isScorable(q) {
    if (!SCORED.has(q.type) || q.points <= 0) return false;
    if (q.type === 'short') return q.accepted.length > 0;
    return q.correct.length > 0;
  }

  function answersFor(s, idx) {
    const list = [];
    for (const p of s.players.values()) if (p.answers[idx]) list.push(p.answers[idx]);
    return list;
  }

  function summary(s, idx) {
    const q = s.questions[idx];
    const answers = answersFor(s, idx);
    const out = { answered: answers.length, correctCount: answers.filter((a) => a.correct).length };
    if (CHOICE.has(q.type)) {
      const counts = q.options.map(() => 0);
      for (const a of answers) {
        const vals = Array.isArray(a.value) ? a.value : [a.value];
        for (const v of vals) if (counts[v] !== undefined) counts[v]++;
      }
      out.counts = counts;
    } else {
      // text answers: group identical (normalized) responses, most common first
      const groups = new Map();
      for (const a of answers) {
        const key = normalizeText(a.value);
        if (!key) continue;
        const g = groups.get(key) || { text: String(a.value).trim(), count: 0, correct: a.correct };
        g.count++;
        groups.set(key, g);
      }
      out.responses = [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 60);
    }
    return out;
  }

  function publicQuestion(s, q, idx = s.index) {
    return {
      index: idx,
      total: s.questions.length,
      type: q.type,
      text: q.text,
      image: q.image,
      options: q.options,
      timeLimit: q.timeLimit,
      points: isScorable(q) ? q.points : 0,
      selectCount: q.type === 'multi' ? q.correct.length : 1,
    };
  }

  function answerKey(q) {
    return { correct: q.correct, accepted: q.accepted, explanation: q.explanation };
  }

  // How many questions a participant may see results for. The open question is never one of them.
  const revealedCount = (s) => (s.phase === 'question' ? s.reached : s.reached + 1);

  // One letter per finished question: c correct, w wrong, m missed, n answered but not scored, - nothing to show
  function marks(s, p) {
    let out = '';
    for (let i = 0; i < revealedCount(s); i++) {
      const a = p.answers[i];
      if (!isScorable(s.questions[i])) out += a ? 'n' : '-';
      else if (!a) out += i < p.joinedFrom ? '-' : 'm';
      else out += a.correct ? 'c' : 'w';
    }
    return out;
  }

  // "correct" is this participant's own right/wrong; the right options go in "key"
  function resultFor(s, p, idx) {
    const q = s.questions[idx];
    const mine = p.answers[idx];
    const result = {
      scorable: isScorable(q),
      answered: !!mine,
      late: !mine && idx < p.joinedFrom,
      correct: !!mine && mine.correct,
      points: mine ? mine.points : 0,
    };
    if (s.settings.showAnswersToPlayers) {
      result.key = q.correct;
      result.accepted = q.accepted;
      result.explanation = q.explanation;
    }
    return result;
  }

  // ---------- state snapshots ----------
  function hostState(s) {
    const q = currentQuestion(s);
    const connected = [...s.players.values()].filter((p) => p.connected).length;
    const state = {
      code: s.code,
      joinUrl: joinUrl(s.code),
      title: s.title,
      theme: s.theme,
      phase: s.phase,
      index: s.index,
      reached: s.reached,
      total: s.questions.length,
      locked: s.locked,
      settings: s.settings,
      serverNow: Date.now(),
      questionEnd: s.questionEnd,
      playerCount: s.players.size,
      connectedCount: connected,
      players: rankedPlayers(s).map((p) => ({
        id: p.id,
        name: p.name,
        score: p.score,
        connected: p.connected,
        answered: s.index >= 0 && !!p.answers[s.index],
      })),
      nextTitle: s.index + 1 < s.questions.length ? s.questions[s.index + 1].text : null,
    };
    if (q) {
      state.question = { ...publicQuestion(s, q), ...answerKey(q) };
      state.summary = summary(s, s.index);
    }
    state.leaderboard = leaderboard(s, 10);
    return state;
  }

  function playerState(s, p, ranks, sum, lb) {
    const q = currentQuestion(s);
    // Points and streak from the open question stay hidden until the reveal: they would give the answer away.
    const open = s.phase === 'question' ? p.answers[s.index] : null;
    const state = {
      code: s.code,
      title: s.title,
      theme: s.theme,
      phase: s.phase,
      serverNow: Date.now(),
      questionEnd: s.questionEnd,
      playerCount: s.players.size,
      total: s.questions.length,
      reached: s.reached,
      me: {
        id: p.id,
        name: p.name,
        score: p.score - (open ? open.points : 0),
        streak: open ? open.streakBefore : p.streak,
        rank: s.phase === 'question' ? 0 : rankOf(s, p, ranks),
        marks: marks(s, p),
      },
    };
    if (q && (s.phase === 'question' || s.phase === 'reveal')) {
      state.question = publicQuestion(s, q);
      const mine = p.answers[s.index];
      state.myAnswer = mine ? { value: mine.value } : null;
      if (s.phase === 'reveal') {
        state.result = resultFor(s, p, s.index);
        // polls / word clouds always show the crowd's answers; quizzes only if the host allows it
        if (s.settings.showAnswersToPlayers || !state.result.scorable) state.summary = sum || summary(s, s.index);
      }
    }
    // participants can check the top 10 after every question
    if (s.phase === 'leaderboard' || s.phase === 'ended' || s.phase === 'reveal') state.leaderboard = lb || leaderboard(s, 10);
    return state;
  }

  // A participant looks back at an earlier question on their own screen
  function reviewFor(s, p, idx) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= revealedCount(s)) return { error: 'That question is not finished yet.' };
    const mine = p.answers[idx];
    const result = resultFor(s, p, idx);
    return {
      ok: true,
      question: publicQuestion(s, s.questions[idx], idx),
      myAnswer: mine ? { value: mine.value } : null,
      result,
      summary: s.settings.showAnswersToPlayers || !result.scorable ? summary(s, idx) : undefined,
    };
  }

  // ---------- broadcasting ----------
  function emitHost(s) {
    io.to('host:' + s.code).emit('host:state', hostState(s));
    s.hostDirty = false;
  }

  function emitPlayer(s, p, ranks, sum, lb) {
    if (p.socketId) io.to(p.socketId).emit('state', playerState(s, p, ranks, sum, lb));
  }

  function emitAll(s) {
    s.lastActivity = Date.now();
    emitHost(s);
    const ranks = rankMap(s);
    const sum = s.phase === 'reveal' ? summary(s, s.index) : null;
    const lb = leaderboard(s, 10);
    for (const p of s.players.values()) emitPlayer(s, p, ranks, sum, lb);
  }

  // host view refresh is throttled while answers pour in; lobby player counts likewise
  setInterval(() => {
    for (const s of sessions.values()) {
      if (s.lobbyDirty && s.phase === 'lobby') {
        s.lobbyDirty = false;
        emitAll(s);
      } else if (s.hostDirty) {
        emitHost(s);
      }
    }
  }, 300).unref();

  // ---------- phase control ----------
  function clearTimer(s) {
    if (s.timer) clearTimeout(s.timer);
    s.timer = null;
  }

  function startQuestion(s, idx) {
    clearTimer(s);
    const q = s.questions[idx];
    s.index = idx;
    s.reached = Math.max(s.reached, idx);
    s.phase = 'question';
    s.questionStart = Date.now();
    s.questionEnd = q.timeLimit > 0 ? s.questionStart + q.timeLimit * 1000 : 0;
    if (q.timeLimit > 0) s.timer = setTimeout(() => reveal(s), q.timeLimit * 1000 + 300);
    emitAll(s);
  }

  function reveal(s) {
    if (s.phase !== 'question') return;
    clearTimer(s);
    s.phase = 'reveal';
    s.questionEnd = 0;
    const q = currentQuestion(s);
    // players who did not answer lose their streak
    for (const p of s.players.values()) {
      if (!p.answers[s.index] && isScorable(q)) p.streak = 0;
    }
    emitAll(s);
  }

  // Show a finished question again with its results. Nobody can answer it a second time.
  function goTo(s, idx) {
    if (s.phase !== 'reveal' && s.phase !== 'leaderboard') throw new Error('Reveal the answer first, then you can go back.');
    if (!Number.isInteger(idx) || idx < 0 || idx > s.reached) throw new Error('There is no earlier question.');
    s.index = idx;
    s.phase = 'reveal';
    emitAll(s);
  }

  function showLeaderboard(s) {
    clearTimer(s);
    s.phase = 'leaderboard';
    emitAll(s);
  }

  function endSession(s) {
    clearTimer(s);
    s.phase = 'ended';
    s.endedAt = Date.now();
    s.questionEnd = 0;
    endedCodes.set(s.code, s.endedAt);
    archive(s);
    emitAll(s);
  }

  // Keep the final leaderboard permanently (sessions themselves are deleted after a few hours).
  function archive(s) {
    if (s.archived || s.reached < 0 || !s.players.size) return;
    s.archived = true;
    const ranks = rankMap(s);
    const played = Math.min(s.reached + 1, s.questions.length);
    try {
      store.saveResult({
        hostId: s.hostId,
        quizId: s.quizId,
        title: s.title,
        theme: s.theme,
        code: s.code,
        startedAt: s.createdAt,
        endedAt: s.endedAt || Date.now(),
        playerCount: s.players.size,
        questionCount: played,
        leaderboard: rankedPlayers(s).map((p) => ({
          rank: ranks.get(p.id),
          name: p.name,
          score: p.score,
          correct: p.answers.filter((a) => a && a.correct).length,
          answered: p.answers.filter(Boolean).length,
        })),
        questions: s.questions.slice(0, played).map((q, i) => {
          const sum = summary(s, i);
          return { text: q.text.slice(0, 200), type: q.type, answered: sum.answered, correctCount: sum.correctCount, scored: isScorable(q) };
        }),
        csv: resultsCsv(s),
      });
    } catch (err) {
      console.error('Could not save results:', err.message);
    }
  }

  function next(s) {
    const last = s.index >= s.questions.length - 1;
    // looking back at an earlier question: go forward through the finished ones first
    if (s.index < s.reached && (s.phase === 'reveal' || s.phase === 'leaderboard')) return goTo(s, s.index + 1);
    switch (s.phase) {
      case 'lobby':
        return startQuestion(s, 0);
      case 'question':
        return reveal(s);
      case 'reveal':
        if (last) return endSession(s);
        if (s.settings.showLeaderboard && isScorable(currentQuestion(s))) return showLeaderboard(s);
        return startQuestion(s, s.index + 1);
      case 'leaderboard':
        return last ? endSession(s) : startQuestion(s, s.index + 1);
      default:
        return undefined;
    }
  }

  function maybeAutoReveal(s) {
    if (!s.settings.autoReveal || s.phase !== 'question') return;
    const active = [...s.players.values()].filter((p) => p.connected);
    if (active.length && active.every((p) => p.answers[s.index])) {
      // tiny pause so the last player sees "answer sent"
      clearTimer(s);
      s.timer = setTimeout(() => reveal(s), 800);
    }
  }

  // ---------- answers ----------
  function grade(q, raw) {
    switch (q.type) {
      case 'single':
      case 'truefalse':
      case 'poll': {
        const v = Number(raw);
        if (!Number.isInteger(v) || v < 0 || v >= q.options.length) return null;
        return { value: v, correct: q.type !== 'poll' && q.correct.includes(v) };
      }
      case 'multi': {
        if (!Array.isArray(raw)) return null;
        const v = [...new Set(raw.map(Number))].filter((n) => Number.isInteger(n) && n >= 0 && n < q.options.length).sort((a, b) => a - b);
        if (!v.length) return null;
        const key = [...q.correct].sort((a, b) => a - b);
        return { value: v, correct: key.length > 0 && v.length === key.length && v.every((n, i) => n === key[i]) };
      }
      case 'short': {
        const v = String(raw ?? '').trim().slice(0, 100);
        if (!v) return null;
        const n = normalizeText(v);
        return { value: v, correct: q.accepted.some((a) => normalizeText(a) === n) };
      }
      case 'open': {
        const v = String(raw ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200);
        if (!v) return null;
        return { value: v, correct: false };
      }
      default:
        return null;
    }
  }

  function submitAnswer(s, p, idx, raw) {
    if (s.phase !== 'question' || idx !== s.index) return { error: 'This question is closed.' };
    if (p.answers[idx]) return { error: 'You already answered.' };
    const now = Date.now();
    if (s.questionEnd && now > s.questionEnd + GRACE_MS) return { error: "Time's up!" };
    const q = currentQuestion(s);
    const g = grade(q, raw);
    if (!g) return { error: 'Please choose an answer.' };

    const scorable = isScorable(q);
    let points = 0;
    if (scorable && g.correct) {
      if (s.settings.speedBonus && q.timeLimit > 0) {
        const elapsed = Math.min(1, Math.max(0, (now - s.questionStart) / (q.timeLimit * 1000)));
        points = Math.round(q.points * (1 - elapsed / 2));
      } else {
        points = q.points;
      }
    }
    const streakBefore = p.streak;
    if (scorable) p.streak = g.correct ? p.streak + 1 : 0;
    p.score += points;
    p.answers[idx] = { value: g.value, correct: scorable && g.correct, points, streakBefore, at: now - s.questionStart };
    s.hostDirty = true;
    s.lastActivity = now;
    emitPlayer(s, p);
    maybeAutoReveal(s);
    return { ok: true };
  }

  // ---------- results export ----------
  function resultsCsv(s) {
    const esc = (v) => {
      const t = String(v ?? '');
      return /[",\n\r]/.test(t) || /^[=+\-@]/.test(t) ? '"' + t.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"' : t;
    };
    const header = ['Rank', 'Name', 'Score', 'Correct answers'];
    s.questions.forEach((q, i) => header.push(`Q${i + 1}: ${q.text.slice(0, 60)}`));
    const rows = [header];
    for (const p of rankedPlayers(s)) {
      const row = [rankOf(s, p), p.name, p.score, p.answers.filter((a) => a && a.correct).length];
      s.questions.forEach((q, i) => {
        const a = p.answers[i];
        if (!a) return row.push('');
        const text = Array.isArray(a.value)
          ? a.value.map((v) => q.options[v]).join(' | ')
          : CHOICE.has(q.type) ? q.options[a.value] : a.value;
        row.push(isScorable(q) ? `${text} (${a.correct ? 'correct' : 'wrong'})` : text);
      });
      rows.push(row);
    }
    return '\uFEFF' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
  }

  // ---------- rate limiting for joins ----------
  function allowJoin(ip) {
    const now = Date.now();
    const hit = joinHits.get(ip);
    if (!hit || hit.resetAt < now) {
      joinHits.set(ip, { count: 1, resetAt: now + 60_000 });
      return true;
    }
    hit.count++;
    // a whole classroom or hall usually shares one public address, so this must stay well above class size
    return hit.count <= 600;
  }

  // ---------- sockets ----------
  io.on('connection', (socket) => {
    const ip = socket.handshake.headers['x-forwarded-for']?.split(',')[0].trim() || socket.handshake.address;
    let role = null;
    let session = null;
    let player = null;

    const cb = (fn) => (typeof fn === 'function' ? fn : () => {});

    // ----- host -----
    socket.on('host:join', ({ code } = {}, ack) => {
      ack = cb(ack);
      const user = isOutside(socket.request) ? null : auth.userFromCookieHeader(socket.handshake.headers.cookie);
      const s = getSession(code);
      if (!user) return ack({ error: 'Please sign in again.' });
      if (!s) return ack({ error: endedCodes.has(String(code).toUpperCase()) ? 'This session has ended.' : 'Session not found.' });
      if (s.hostId !== user.id) return ack({ error: 'Only the host of this session can control it.' });
      role = 'host';
      session = s;
      socket.join('host:' + s.code);
      ack({ ok: true });
      emitHost(s);
    });

    const hostOnly = (handler) => (payload, ack) => {
      ack = cb(ack);
      if (role !== 'host' || !session || !sessions.has(session.code)) return ack({ error: 'Not hosting a session.' });
      try {
        handler(session, payload || {});
        ack({ ok: true });
      } catch (err) {
        ack({ error: err.message });
      }
    };

    // "from" is what the host was looking at. If the timer ran out at that very moment the screen has
    // already moved on, and acting on the click again would skip the results.
    socket.on('host:next', hostOnly((s, { from }) => {
      if (from && (from.phase !== s.phase || from.index !== s.index)) return;
      next(s);
    }));
    socket.on('host:previous', hostOnly((s) => goTo(s, s.phase === 'leaderboard' ? s.index : s.index - 1)));
    socket.on('host:goto', hostOnly((s, { index }) => goTo(s, Number(index))));
    socket.on('host:reveal', hostOnly((s) => reveal(s)));
    socket.on('host:leaderboard', hostOnly((s) => { if (s.phase === 'reveal') showLeaderboard(s); }));
    socket.on('host:end', hostOnly((s) => { if (s.phase !== 'ended') endSession(s); }));
    socket.on('host:lock', hostOnly((s, { locked }) => { s.locked = !!locked; emitHost(s); }));
    socket.on('host:restartTimer', hostOnly((s) => { if (s.phase === 'question') startQuestion(s, s.index); }));
    socket.on('host:kick', hostOnly((s, { playerId }) => {
      const p = s.players.get(playerId);
      if (!p) return;
      s.players.delete(playerId);
      if (p.socketId) {
        io.to(p.socketId).emit('kicked');
        io.sockets.sockets.get(p.socketId)?.disconnect(true);
      }
      emitAll(s);
      maybeAutoReveal(s);
    }));
    socket.on('host:close', hostOnly((s) => {
      if (s.phase !== 'ended') endSession(s);
      clearTimer(s);
      io.to('play:' + s.code).emit('closed');
      sessions.delete(s.code);
    }));

    // ----- participant -----
    socket.on('player:join', ({ code, name, token } = {}, ack) => {
      ack = cb(ack);
      const s = getSession(code);
      if (!s) return ack({ error: endedCodes.has(String(code || '').toUpperCase()) ? 'This session has ended.' : 'No live session with this code. Check the link with your host.' });

      // Rejoin with a saved token (page refresh, network drop)
      if (token) {
        const existing = [...s.players.values()].find((p) => p.token === token);
        if (existing) {
          if (existing.socketId && existing.socketId !== socket.id) {
            io.sockets.sockets.get(existing.socketId)?.disconnect(true);
          }
          existing.socketId = socket.id;
          existing.connected = true;
          role = 'player'; session = s; player = existing;
          socket.join('play:' + s.code);
          ack({ ok: true, playerId: existing.id, token: existing.token, name: existing.name });
          emitPlayer(s, existing);
          s.hostDirty = true;
          return;
        }
      }

      if (!allowJoin(ip)) return ack({ error: 'Too many join attempts. Please wait a minute.' });
      const check = canJoinNew(s);
      if (!check.ok) return ack({ error: check.error });
      const clean = cleanName(name);
      if (clean.length < 1) return ack({ error: 'Please enter your name.' });
      const taken = [...s.players.values()].some((p) => p.name.toLowerCase() === clean.toLowerCase());
      if (taken) return ack({ error: 'That name is already taken in this session. Try another.' });

      const p = {
        id: crypto.randomBytes(6).toString('base64url'),
        token: crypto.randomBytes(18).toString('base64url'),
        name: clean,
        score: 0,
        streak: 0,
        answers: [],
        joinedFrom: s.phase === 'lobby' ? 0 : s.phase === 'question' ? s.index : s.reached + 1,
        connected: true,
        socketId: socket.id,
        joinedAt: Date.now(),
      };
      s.players.set(p.id, p);
      role = 'player'; session = s; player = p;
      socket.join('play:' + s.code);
      ack({ ok: true, playerId: p.id, token: p.token, name: p.name });
      emitPlayer(s, p);
      s.hostDirty = true;
      s.lobbyDirty = true;
      s.lastActivity = Date.now();
    });

    socket.on('player:answer', ({ index, value } = {}, ack) => {
      ack = cb(ack);
      if (role !== 'player' || !session || !player || !session.players.has(player.id)) return ack({ error: 'You are not in a session.' });
      ack(submitAnswer(session, player, Number(index), value));
    });

    socket.on('player:review', ({ index } = {}, ack) => {
      ack = cb(ack);
      if (role !== 'player' || !session || !player || !session.players.has(player.id)) return ack({ error: 'You are not in a session.' });
      ack(reviewFor(session, player, Number(index)));
    });

    socket.on('player:leave', () => {
      if (role === 'player' && session && player) {
        session.players.delete(player.id);
        emitAll(session);
        player = null;
      }
    });

    socket.on('disconnect', () => {
      if (role === 'player' && session && player && player.socketId === socket.id) {
        player.connected = false;
        player.socketId = null;
        session.hostDirty = true;
        maybeAutoReveal(session);
      }
    });
  });

  // ---------- cleanup ----------
  setInterval(() => {
    const now = Date.now();
    for (const [code, s] of sessions) {
      const expired =
        (s.phase === 'ended' && now - s.endedAt > ENDED_KEEP_MS) ||
        now - s.lastActivity > IDLE_MS ||
        now - s.createdAt > MAX_AGE_MS;
      if (expired) {
        archive(s);
        clearTimer(s);
        io.to('play:' + code).emit('closed');
        endedCodes.set(code, now);
        sessions.delete(code);
      }
    }
    for (const [code, at] of endedCodes) if (now - at > 24 * 60 * 60 * 1000) endedCodes.delete(code);
    for (const [ip2, hit] of joinHits) if (hit.resetAt < now) joinHits.delete(ip2);
  }, 60_000).unref();

  function hostSessions(userId) {
    return [...sessions.values()]
      .filter((s) => s.hostId === userId)
      .map((s) => ({ code: s.code, title: s.title, phase: s.phase, players: s.players.size, createdAt: s.createdAt }));
  }

  // the join address changed: update the link and QR code on every open host screen
  function refreshHosts() {
    for (const s of sessions.values()) emitHost(s);
  }

  // the site is shutting down: keep the scores of quizzes that are still running
  function archiveAll() {
    for (const s of sessions.values()) archive(s);
  }

  return { archiveAll, createSession, getSession, sessionStatus, resultsCsv, hostSessions, joinUrl, refreshHosts };
}

module.exports = { createLive };
