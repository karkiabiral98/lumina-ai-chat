'use strict';
/**
 * Track 3 (3h) — rate-limiting regression tests.
 *
 * Uses an in-memory SQLite instance (same pattern as tests/security.test.js):
 * env vars must be set BEFORE any src module is required, because
 * src/config and src/db cold-load on require.
 *
 * RATE_LIMIT=3 keeps the global limiter's hot bucket small so the tests
 * stay fast. Each file runs in its own process (npm test uses
 * `node --test`, one process per file), so the buckets here never leak
 * into other test files.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('http');

// ── Set env BEFORE loading any src module ───────────────────────────────
process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';
process.env.SESSION_TTL_MS = '86400000';
process.env.ROUTER_BASE_URL = 'https://api.freellmapi.com/v1/chat/completions';
process.env.ROUTER_API_KEY = 'test-router-key';
process.env.ROUTER_MODEL = 'auto';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.RATE_LIMIT = '3';            // global limiter: 3 / 60s per IP
process.env.UPLOAD_DIR = '';
process.env.UPLOAD_MAX_BYTES = '1048576';

// ── Load app, swap in the in-memory DB ──────────────────────────────────
const appModule = require('../src/app');
const app = (appModule && typeof appModule === 'object' && appModule.default)
  ? appModule.default
  : appModule;

const dbMod = require('../src/db');
dbMod.db = dbMod.createTestDatabase();

// ── HTTP helpers ────────────────────────────────────────────────────────
let server;

async function request(method, path, body = null, extraHeaders = {}) {
  const port = server.address().port;
  return new Promise((resolve, reject) => {
    const req = require('http').request({
      hostname: '127.0.0.1',
      port,
      path,
      method,
      headers: { 'Content-Type': 'application/json', ...extraHeaders },
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        let parsed;
        try { parsed = JSON.parse(data); } catch { parsed = data; }
        resolve({ status: res.statusCode, body: parsed, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (body !== null) req.write(JSON.stringify(body));
    req.end();
  });
}

before(async () => {
  server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('3h — Global per-IP rate limit on chat routes', () => {
  // This test must run LAST in the file: after the 3 allowed requests its
  // per-IP bucket stays hot for 60s, and any later request on a
  // global-limiter route in the same file would 429. (The per-email test
  // below only touches /api/auth/login, which is not on the global
  // limiter, so ordering global→email is safe.)
  it('allows the first N requests, then 429s with a generic body + Retry-After', async () => {
    const messages = [{ role: 'user', content: 'hi' }];
    // 3 unauthenticated requests: the limiter lets all 3 through; the
    // 401s prove the request reached the auth middleware (not the limiter).
    for (let i = 1; i <= 3; i++) {
      const r = await request('POST', '/api/chat', messages);
      assert.equal(r.status, 401, `request ${i} passes the limiter (401 auth, not 429)`);
      assert.equal(r.body.error, 'Authentication required.');
    }
    // 4th request: 3-request/60s window exhausted.
    const r4 = await request('POST', '/api/chat', messages);
    assert.equal(r4.status, 429, '4th request in the window must be 429');
    assert.equal(r4.body.error, 'Too many requests. Please wait a moment and try again.');
    assert.equal(String(r4.headers['retry-after']), '60', 'Retry-After = 60s window');
  });
});

describe('3h — Per-email login rate limit (8 / 10min)', () => {
  it('allows 8 login attempts for one email, then 429s', async () => {
    const email = 'ratelimit-' + Date.now() + '@example.com';
    // Unregistered email: every attempt is a 401 generic auth error,
    // but the per-email counter still climbs.
    for (let i = 1; i <= 8; i++) {
      const r = await request('POST', '/api/auth/login', { email, password: 'Whatever123!' });
      assert.equal(r.status, 401, `attempt ${i} passes the limiter (401, not 429)`);
    }
    const r9 = await request('POST', '/api/auth/login', { email, password: 'Whatever123!' });
    assert.equal(r9.status, 429, '9th attempt for the same email must be 429');
    assert.equal(r9.body.error, 'Too many attempts. Please wait a few minutes and try again.');
    assert.equal(String(r9.headers['retry-after']), '600', 'Retry-After = 10min window');
  });

  it('a different email is unaffected by the first email\'s counter', async () => {
    const email = 'other-' + Date.now() + '@example.com';
    const r = await request('POST', '/api/auth/login', { email, password: 'Whatever123!' });
    assert.equal(r.status, 401, 'separate email gets its own counter (401, not 429)');
  });
});
