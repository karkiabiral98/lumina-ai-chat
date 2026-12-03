const config = require('../config');

const buckets = new Map();
const WINDOW_MS = config.rateWindowMs;

function rateLimiter(req, res, next) {
  // Use req.ip when trust proxy is configured, otherwise fall back to 'unknown'
  // so the limiter key is consistent when behind a reverse proxy.
  const key = config.trustProxy ? (req.ip || 'unknown') : 'unknown';
  const now = Date.now();
  const recent = (buckets.get(key) || []).filter(t => now - t < WINDOW_MS);
  if (recent.length >= config.rateLimit) {
    res.setHeader('Retry-After', Math.ceil(WINDOW_MS / 1000));
    return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
  }
  recent.push(now);
  buckets.set(key, recent);
  next();
}

setInterval(() => {
  const now = Date.now();
  for (const [key, arr] of buckets) {
    const kept = arr.filter(t => now - t < WINDOW_MS);
    if (kept.length) buckets.set(key, kept);
    else buckets.delete(key);
  }
}, WINDOW_MS).unref();

module.exports = rateLimiter;
