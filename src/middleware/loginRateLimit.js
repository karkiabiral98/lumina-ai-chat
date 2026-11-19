// Stricter limiter for credential endpoints (login/register/reset).
// Two buckets: per-IP and per-email. Both must pass. Returns 429 with
// Retry-After. In-memory is fine for a single-instance SQLite app.
const buckets = new Map();

const WINDOW_MS = 10 * 60 * 1000;   // 10 minutes
const MAX_PER_IP = 30;              // per window
const MAX_PER_EMAIL = 8;            // per window (credential stuffing / brute force)

function hit(key, max) {
  const now = Date.now();
  const recent = (buckets.get(key) || []).filter(t => now - t < WINDOW_MS);
  if (recent.length >= max) return false;
  recent.push(now);
  buckets.set(key, recent);
  return true;
}

setInterval(() => {
  const now = Date.now();
  for (const [key, arr] of buckets) {
    const kept = arr.filter(t => now - t < WINDOW_MS);
    if (kept.length) buckets.set(key, kept);
    else buckets.delete(key);
  }
}, WINDOW_MS).unref();

function loginRateLimiter(req, res, next) {
  const ip = req.ip || 'unknown';
  const email = String((req.body && req.body.email) || '').trim().toLowerCase().slice(0, 254);
  if (!hit('ip:' + ip, MAX_PER_IP) || (email && !hit('email:' + email, MAX_PER_EMAIL))) {
    res.setHeader('Retry-After', Math.ceil(WINDOW_MS / 1000));
    return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes and try again.' });
  }
  next();
}

module.exports = { loginRateLimiter };
