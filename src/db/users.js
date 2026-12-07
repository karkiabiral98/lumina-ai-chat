// Data access for users / sessions / password-reset tokens / usage / audit.
// All SQL lives here. Sessions are opaque server-side credentials (the id IS the cookie value).
const crypto = require('crypto');
const db = require('./index').db;

const SESSION_TTL_MS = Number(process.env.SESSION_TTL_MS || 1000 * 60 * 60 * 24 * 30); // 30 days
const RESET_TTL_MS = 1000 * 60 * 60; // 1 hour

/* ===== Users ===== */
function rowToUser(row) {
  if (!row) return null;
  return { id: row.id, email: row.email, displayName: row.display_name, role: row.role, plan: row.plan, createdAt: row.created_at };
}

function createUser({ email, displayName, passwordHash, role = 'user' }) {
  const now = Date.now();
  const info = db.prepare(
    'INSERT INTO users (email, display_name, password_hash, role, plan, created_at) VALUES (?, ?, ?, ?, \'Free\', ?)'
  ).run(email, displayName, passwordHash, role, now);
  return rowToUser(db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid)));
}

function findByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).trim());
}

function findById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

function updateDisplayName(id, displayName) {
  db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(String(displayName).trim().slice(0, 60), id);
  return rowToUser(findById(id));
}

function updatePassword(id, passwordHash) {
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, id);
}

function deleteUser(id) {
  const info = db.prepare('DELETE FROM users WHERE id = ?').run(id);
  return Number(info.changes) > 0;
}

function countUsers() {
  return Number(db.prepare('SELECT COUNT(*) AS n FROM users').get().n);
}

/* ===== Sessions ===== */
function newSessionId() {
  return crypto.randomBytes(32).toString('hex');
}
function newCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

function createSession(userId) {
  const id = newSessionId();
  const csrf = newCsrfToken();
  const now = Date.now();
  db.prepare(
    'INSERT INTO sessions (id, user_id, csrf_token, created_at, expires_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, userId, csrf, now, now + SESSION_TTL_MS, now);
  return { id, csrfToken: csrf, expiresAt: now + SESSION_TTL_MS };
}

function getValidSession(id) {
  if (!id) return null;
  const row = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
  if (!row) return null;
  const now = Date.now();
  if (row.expires_at <= now) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    return null;
  }
  db.prepare('UPDATE sessions SET last_used_at = ? WHERE id = ?').run(now, id);
  return row;
}

// Rotate: delete old session, create a fresh one (used right after login).
function rotateSession(oldId, userId) {
  if (oldId) db.prepare('DELETE FROM sessions WHERE id = ?').run(oldId);
  return createSession(userId);
}

function destroySession(id) {
  if (id) db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
}

function destroyAllSessionsForUser(userId, exceptId = null) {
  if (exceptId) db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(userId, exceptId);
  else db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

function pruneExpiredSessions() {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
}

/* ===== Password reset tokens ===== */
function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function createResetToken(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare(
    'INSERT INTO password_reset_tokens (user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?)'
  ).run(userId, hashToken(token), now, now + RESET_TTL_MS);
  return token; // shown/emailed ONCE (in dev: printed to server console)
}

// Consume: returns user_id if valid & unused, marking it used. Null otherwise.
function consumeResetToken(token) {
  const hash = hashToken(token);
  const row = db.prepare('SELECT * FROM password_reset_tokens WHERE token_hash = ?').get(hash);
  if (!row) return null;
  const now = Date.now();
  if (row.expires_at <= now || row.used_at) return null;
  db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?').run(now, row.id);
  return row.user_id;
}

/* ===== Usage + audit ===== */
function insertUsage({ userId = null, provider, model, promptTokens = null, totalTokens = null, status }) {
  db.prepare(
    'INSERT INTO usage_records (user_id, provider, model, prompt_tokens, total_tokens, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(userId, provider, model, promptTokens, totalTokens, status, Date.now());
}

function usageForUserSince(userId, sinceMs) {
  // P4 fairness: only successful sends (status='ok') count toward the daily
  // limit. A fully-failed provider call ('unavailable') or a not-configured
  // provider ('not_configured') must not burn the user's quota — the message
  // they asked for never reached them. A user Stop that already streamed
  // partial text is recorded as 'ok' by the controller, so it still counts.
  return Number(db.prepare("SELECT COUNT(*) AS n FROM usage_records WHERE user_id = ? AND created_at >= ? AND status = 'ok'").get(userId, sinceMs).n);
}

// Get the oldest usage record still inside the rolling 24h window (created_at >= sinceMs).
// Returns { oldestMs: number } or null if no records in the window.
// P4: restricted to 'ok' rows so a failed send never shifts the 429 window.
function usageOldestInWindow(userId, sinceMs) {
  const row = db.prepare("SELECT MIN(created_at) AS oldestMs FROM usage_records WHERE user_id = ? AND created_at >= ? AND status = 'ok'").get(userId, sinceMs);
  return row && row.oldestMs != null ? { oldestMs: row.oldestMs } : null;
}

function usageSummaryAll() {
  return db.prepare(
    `SELECT provider, model, status, COUNT(*) AS n
     FROM usage_records GROUP BY provider, model, status ORDER BY n DESC`
  ).all();
}

function totalUsageCount() {
  return Number(db.prepare('SELECT COUNT(*) AS n FROM usage_records').get().n);
}

function insertAudit({ actorUserId = null, action, detail = '' }) {
  db.prepare('INSERT INTO audit_logs (actor_user_id, action, detail, created_at) VALUES (?, ?, ?, ?)')
    .run(actorUserId, action, String(detail).slice(0, 500), Date.now());
}

module.exports = {
  rowToUser, createUser, findByEmail, findById, updateDisplayName, updatePassword, deleteUser, countUsers,
  createSession, getValidSession, rotateSession, destroySession, destroyAllSessionsForUser, pruneExpiredSessions,
  createResetToken, consumeResetToken,
  insertUsage, usageForUserSince, usageOldestInWindow, usageSummaryAll, totalUsageCount,
  insertAudit,
  SESSION_TTL_MS,
};
