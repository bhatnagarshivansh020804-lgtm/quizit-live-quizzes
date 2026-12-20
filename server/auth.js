// Google sign-in (for hosts only) + signed session cookies.
const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const store = require('./store');

const COOKIE = 'ql_session';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function createAuth(config) {
  const secret = config.sessionSecret;
  const googleClient = config.googleClientId ? new OAuth2Client(config.googleClientId) : null;

  function sign(payload) {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const mac = crypto.createHmac('sha256', secret).update(body).digest('base64url');
    return body + '.' + mac;
  }

  function verify(token) {
    if (!token || typeof token !== 'string') return null;
    const [body, mac] = token.split('.');
    if (!body || !mac) return null;
    const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
    const a = Buffer.from(mac);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
      if (!payload.exp || payload.exp < Date.now()) return null;
      return payload;
    } catch {
      return null;
    }
  }

  function parseCookies(header) {
    const out = {};
    for (const part of String(header || '').split(';')) {
      const i = part.indexOf('=');
      if (i < 0) continue;
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    }
    return out;
  }

  function userFromCookieHeader(header) {
    const payload = verify(parseCookies(header)[COOKIE]);
    return payload ? store.getUser(payload.uid) : null;
  }

  function setSession(res, user) {
    const token = sign({ uid: user.id, exp: Date.now() + MAX_AGE_MS });
    res.cookie(COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.secureCookies,
      maxAge: MAX_AGE_MS,
      path: '/',
    });
  }

  function clearSession(res) {
    res.clearCookie(COOKIE, { path: '/' });
  }

  // Express middleware: attaches req.user when signed in.
  function attachUser(req, _res, next) {
    req.user = userFromCookieHeader(req.headers.cookie);
    next();
  }

  function requireUser(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Please sign in first.' });
    next();
  }

  // For HTML pages: send signed-out visitors to the home page.
  function requirePage(req, res, next) {
    if (!req.user) return res.redirect('/?next=' + encodeURIComponent(req.originalUrl));
    next();
  }

  async function verifyGoogleCredential(credential) {
    if (!googleClient) throw new Error('Google sign-in is not configured on this server.');
    const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: config.googleClientId });
    const p = ticket.getPayload();
    if (!p || !p.sub) throw new Error('Invalid Google credential.');
    if (p.email && p.email_verified === false) throw new Error('Your Google email is not verified.');
    return { sub: p.sub, email: p.email, name: p.name, picture: p.picture };
  }

  return {
    attachUser, requireUser, requirePage, setSession, clearSession,
    userFromCookieHeader, verifyGoogleCredential,
  };
}

module.exports = { createAuth };
