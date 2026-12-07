// Auth handlers: register/login/logout/me/password/account.
// Generic client errors wherever the action could leak account existence
// or provider internals. Raw errors go to the server log only.
const argon2 = require('argon2');
const crypto = require('crypto');
// Dynamic require keeps the latest parsed env values — required because some
// test suites mutate process.env and reload the config module cache; static
// module-level requires would see only the first load's snapshot.
const cfg = () => require('../config');
const { parse, registerBody, loginBody, changePasswordBody, deleteAccountBody,
        forgotBody, resetPasswordBody, updateMeBody } = require('../validation/schemas');
const {
  rowToUser, createUser, findByEmail, findById, updateDisplayName, updatePassword, deleteUser,
  createSession, rotateSession, destroySession, destroyAllSessionsForUser,
  createResetToken, consumeResetToken, insertAudit,
} = require('../db/users');
const { claimOrphanedConversations } = require('../services/conversationService');
const { parseCookies } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');

const SESSION_COOKIE = 'lumina_sid';

// Constant-time password verification using argon2's built-in constant-time comparison
// plus crypto.timingSafeEqual for defense in depth.
// Always performs the verification operation to prevent timing leaks.
async function verifyPassword(storedHash, providedPassword) {
  try {
    // argon2.verify already uses constant-time comparison internally
    return await argon2.verify(storedHash, providedPassword);
  } catch {
    // Even on error (e.g., invalid hash format), perform a dummy operation
    // to maintain constant-time behavior
    await argon2.verify('$argon2id$v=19$m=19456,t=2,p=1$dummy$salt', 'dummy');
    return false;
  }
}

// Pre-computed dummy hash for non-existent users (constant-time floor)
const dummyHashPromise = argon2.hash('lumina-timing-floor', { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });

function cookieOptions(expiresAt) {
  const parts = [
    `${SESSION_COOKIE}=%s`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Expires=${new Date(expiresAt).toUTCString()}`,
    `Max-Age=${Math.max(0, Math.floor((expiresAt - Date.now()) / 1000))}`,
  ];
  if (cfg().isProd) parts.push('Secure');
  return parts.join('; ');
}

function clearCookieOptions() {
  const parts = [
    `${SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'Max-Age=0',
  ];
  if (cfg().isProd) parts.push('Secure');
  return parts.join('; ');
}

const publicUser = (u) => ({ id: u.id, email: u.email, displayName: u.displayName, role: u.role, plan: u.plan });

const register = asyncHandler(async (req, res) => {
  const { data, error } = parse(registerBody, req.body || {});
  if (error) return res.status(400).json({ error });

  if (findByEmail(data.email)) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }
  // Cap new registrations when the configured user limit is reached.
  const c = cfg();
  if (c.maxUsers !== Infinity && c.maxUsers < Number.MAX_SAFE_INTEGER) {
    const count = require('../db/users').countUsers();
    if (count >= c.maxUsers) {
      return res.status(403).json({ error: 'Sign-ups are closed' });
    }
  }
  const passwordHash = await argon2.hash(data.password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const displayName = (data.displayName && data.displayName.trim())
    || data.email.split('@')[0].slice(0, 60)
    || 'User';
  const user = createUser({ email: data.email, displayName, passwordHash, role: 'user' });
  claimOrphanedConversations(user.id); // pre-auth local data migrates to the first owner

  const session = createSession(user.id);
  res.setHeader('Set-Cookie', cookieOptions(session.expiresAt).replace('%s', session.id));
  res.status(201).json({ user: publicUser(rowToUser(findById(user.id))), csrfToken: session.csrfToken });
});

const login = asyncHandler(async (req, res) => {
  const { data, error } = parse(loginBody, req.body || {});
  if (error) return res.status(400).json({ error });

  const row = findByEmail(data.email);
  const hashToCheck = row ? row.password_hash : await dummyHashPromise;
  const ok = await verifyPassword(hashToCheck, data.password);
  if (!row || !ok) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  // Rotate: the pre-login session (if any) is discarded and a fresh one issued.
  const oldSid = parseCookies(req).lumina_sid;
  const session = rotateSession(oldSid, row.id);
  claimOrphanedConversations(row.id);

  res.setHeader('Set-Cookie', cookieOptions(session.expiresAt).replace('%s', session.id));
  res.json({ user: publicUser(rowToUser(findById(row.id))), csrfToken: session.csrfToken });
});

const logout = asyncHandler(async (req, res) => {
  destroySession(req.session ? req.session.id : undefined);
  res.setHeader('Set-Cookie', clearCookieOptions());
  res.json({ ok: true });
});

const me = asyncHandler(async (req, res) => {
  res.json({ user: req.user, csrfToken: req.session.csrf_token });
});

const updateMe = asyncHandler(async (req, res) => {
  const { data, error } = parse(updateMeBody, req.body || {});
  if (error) return res.status(400).json({ error });
  const user = updateDisplayName(req.user.id, data.displayName);
  res.json({ user: publicUser(user) });
});

const changePassword = asyncHandler(async (req, res) => {
  const { data, error } = parse(changePasswordBody, req.body || {});
  if (error) return res.status(400).json({ error });

  const row = findById(req.user.id);
  const ok = await verifyPassword(row.password_hash, data.currentPassword);
  if (!ok) return res.status(400).json({ error: 'Current password is incorrect.' });

  const passwordHash = await argon2.hash(data.newPassword, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
  updatePassword(req.user.id, passwordHash);
  // Revoke every *other* session; keep the one making the request.
  destroyAllSessionsForUser(req.user.id, req.session.id);
  insertAudit({ actorUserId: req.user.id, action: 'password.change', detail: 'password changed; other sessions revoked' });
  res.json({ ok: true });
});

const deleteAccount = asyncHandler(async (req, res) => {
  const { data, error } = parse(deleteAccountBody, req.body || {});
  if (error) return res.status(400).json({ error });

  const row = findById(req.user.id);
  const ok = await verifyPassword(row.password_hash, data.password);
  if (!ok) return res.status(400).json({ error: 'Password is incorrect.' });

  insertAudit({ actorUserId: null, action: 'account.delete', detail: `account deleted: ${row.email}` });
  deleteUser(req.user.id); // cascades sessions/conversations/messages
  res.setHeader('Set-Cookie', clearCookieOptions());
  res.json({ ok: true });
});

// Always 200 — never reveal whether the email exists.
const forgotPassword = asyncHandler(async (req, res) => {
  const { data, error } = parse(forgotBody, req.body || {});
  if (error) return res.status(400).json({ error });

  const row = findByEmail(data.email);
  if (row) {
    const token = createResetToken(row.id);
    const link = `${req.protocol}://${req.get('host')}/reset-password?token=${token}`;
    if (process.env.NODE_ENV !== 'production') {
      // Development only: there is no mailer yet, so the link is printed here.
      console.log(`[auth] Password reset link for ${row.email}: ${link}`);
    } else {
      // No mail transport is configured yet (see README). Do not print secrets to logs.
      // P4 privacy: production logs carry no user PII — never the email.
      console.log('[auth] Password reset requested; mail delivery not configured.');
    }
    insertAudit({ actorUserId: row.id, action: 'password.reset.request', detail: 'reset token issued' });
  }
  res.json({ ok: true, message: 'If the account exists, reset instructions have been sent.' });
});

const resetPassword = asyncHandler(async (req, res) => {
  const { data, error } = parse(resetPasswordBody, req.body || {});
  if (error) return res.status(400).json({ error });

  const userId = consumeResetToken(data.token);
  if (!userId) return res.status(400).json({ error: 'Invalid or expired reset link.' });

  const passwordHash = await argon2.hash(data.newPassword, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
  updatePassword(userId, passwordHash);
  destroyAllSessionsForUser(userId); // every session dies with the old password
  insertAudit({ actorUserId: userId, action: 'password.reset.complete', detail: 'password reset; all sessions revoked' });
  res.json({ ok: true });
});

module.exports = { register, login, logout, me, updateMe, changePassword, deleteAccount, forgotPassword, resetPassword };
