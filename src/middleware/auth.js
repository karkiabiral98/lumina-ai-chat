// Authentication + CSRF middleware.
//
// Sessions are opaque ids in the `lumina_sid` HttpOnly cookie; the session
// row lives server-side. Mutating requests must present the session's
// csrf_token in the `x-csrf-token` header (double-submit pattern).
// Login/register/forgot/reset are exempt (no session yet) but rate-limited
// at the route level.
const crypto = require('crypto');
const { getValidSession, findById, rowToUser } = require('../db/users');

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

function timingSafeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function requireAuth(req, res, next) {
  const cookies = parseCookies(req);
  const sid = cookies.lumina_sid;
  const session = getValidSession(sid);
  if (!session) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const user = findById(session.user_id);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  // CSRF double-submit for mutating requests.
  if (MUTATING.has(req.method)) {
    const token = req.get('x-csrf-token') || '';
    if (!token || !timingSafeEqual(token, session.csrf_token)) {
      return res.status(403).json({ error: 'Invalid or missing security token. Refresh the page and try again.' });
    }
  }
  req.session = session;
  req.user = rowToUser(user);
  next();
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required.' });
    }
    next();
  });
}

module.exports = { requireAuth, requireAdmin, parseCookies, timingSafeEqual };
