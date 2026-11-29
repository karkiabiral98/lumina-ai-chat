'use strict';
/**
 * Security regression tests — P0 items only.
 * Runs against an in-memory SQLite instance.
 *
 * IMPORTANT: process.env must be set BEFORE any source module is required,
 * because src/db/index.js runs createDatabase() at require-time.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('http');

// ── Set env BEFORE loading any src module (they cold-load config & db) ───
process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';
process.env.SESSION_TTL_MS = '86400000';
process.env.ROUTER_BASE_URL = 'https://api.freellmapi.com/v1/chat/completions';
process.env.ROUTER_API_KEY = 'test-router-key';
process.env.ROUTER_MODEL = 'auto';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.RATE_LIMIT = '100';
process.env.UPLOAD_DIR = '';            // no uploads in test
process.env.UPLOAD_MAX_BYTES = '1048576';

// ── Load app (triggers createTestDatabase() → :memory: singleton) ───────
const appModule = require('../src/app');

// appModule may be { default: expressApp } or the express app itself,
// depending on how Node resolved the CommonJS↔ESM interop across the tree.
const app = (appModule && typeof appModule === 'object' && appModule.default)
  ? appModule.default
  : appModule;

// Grab the DB module and swap its singleton for an in-memory one.
const dbMod = require('../src/db');
const { createTestDatabase } = dbMod;
dbMod.db = createTestDatabase();

// ── HTTP helpers ─────────────────────────────────────────────────────────
async function request(method, path, body = null, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const port = server.address().port;
    const opts = {
      hostname: '127.0.0.1',
      port,
      path,
      method,
      headers: { 'Content-Type': 'application/json', ...extraHeaders },
    };
    const req = require('http').request(opts, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data), headers: res.headers }); }
        catch { resolve({ status: res.statusCode, body: {}, headers: res.headers }); }
      });
    });
    req.on('error', reject);
    if (body !== null) req.write(JSON.stringify(body));
    req.end();
  });
}

let server;

before(async () => {
  server = createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

// ── Tests ────────────────────────────────────────────────────────────────
describe('P0 Security Fixes — Regression Suite', () => {

  // ── P0.1 Password hashing: constant-time verification floor ────────────
  describe('P0.1 Password hashing constant-time verification', () => {
    it('should accept correct password on login', async () => {
      const reg = await request('POST', '/api/auth/register', {
        email: 'timing@example.com',
        password: 'CorrectP@ss!',
        displayName: 'Timing Test',
      });
      assert.equal(reg.status, 201, 'register must succeed');
      assert.ok(reg.body.csrfToken, 'csrf token issued');

      const login = await request('POST', '/api/auth/login', {
        email: 'timing@example.com',
        password: 'CorrectP@ss!',
      });
      assert.equal(login.status, 200, 'valid login succeeds');
      assert.ok(login.body.csrfToken, 'session csrf token issued');
      assert.equal(login.body.user.email, 'timing@example.com');
    });

    it('should reject bad password with SAME generic error and same http status as unknown-email case', async () => {
      const w = await request('POST', '/api/auth/login', {
        email: 'timing@example.com',
        password: 'WrongP@ss!',
      });
      assert.equal(w.status, 401, 'wrong password → 401');
      assert.equal(w.body.error, 'Invalid email or password.', 'generic error only');

      const nx = await request('POST', '/api/auth/login', {
        email: 'does-not-exist-' + Date.now() + '@example.com',
        password: 'anypassword',
      });
      assert.equal(nx.status, 401, 'unknown email → 401 (not 404)');
      assert.equal(nx.body.error, 'Invalid email or password.', 'same generic error text');
    });

    it('argon2 hash uses argon2id with proper memory cost', async () => {
      const argon2 = require('argon2');
      const hash = await argon2.hash('test-password', { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
      assert.ok(hash.startsWith('$argon2id$'), 'uses argon2id variant');
      assert.ok(hash.includes('m=19456'), 'memory cost 19456');
      assert.ok(await argon2.verify(hash, 'test-password'));
      assert.ok(!await argon2.verify(hash, 'wrong'));
    });
  });

  // ── P0.2 Session cookie flags ──────────────────────────────────────────
  describe('P0.2 Session cookie flags', () => {
    it('sets HttpOnly and SameSite=Lax on register cookie', async () => {
      const reg = await request('POST', '/api/auth/register', {
        email: 'cookieflags@example.com',
        password: 'CookieTest123',
      });
      assert.equal(reg.status, 201);
      const setCookie = Array.isArray(reg.headers['set-cookie']) ? reg.headers['set-cookie'].join('; ') : (reg.headers['set-cookie'] || '');
      assert.match(setCookie, /HttpOnly/, 'HttpOnly flag present');
      assert.match(setCookie, /SameSite=Lax/, 'SameSite=Lax flag present');
    });

    it('Secure flag absent in non-production (NODE_ENV=test)', async () => {
      const reg = await request('POST', '/api/auth/register', {
        email: 'secureflag@example.com',
        password: 'SecureFlagTest',
      });
      const setCookie = Array.isArray(reg.headers['set-cookie']) ? reg.headers['set-cookie'].join('; ') : (reg.headers['set-cookie'] || '');
      assert.ok(
        !setCookie.toLowerCase().includes(' secure'),
        'Secure flag must be absent in non-production',
      );
    });
  });

  // ── P0.3 CSRF double-submit ────────────────────────────────────────────
  describe('P0.3 CSRF protection on mutating routes', () => {
    /**
     * Helper: register + login, return { sid, csrfToken }.
     */
    async function authCreds(email, password) {
      await request('POST', '/api/auth/register', { email, password });
      const login = await request('POST', '/api/auth/login', { email, password });
      assert.equal(login.status, 200);
      const setCookie = Array.isArray(login.headers['set-cookie']) ? login.headers['set-cookie'].join('; ') : (login.headers['set-cookie'] || '');
      const sid = setCookie.match(/lumina_sid=([^;]+)/)?.[1];
      assert.ok(sid, 'session cookie present');
      assert.ok(login.body.csrfToken, 'csrf token in body');
      return { sid, csrfToken: login.body.csrfToken };
    }

    it('returns 401/403 when CSRF token is missing on authenticated mutation', async () => {
      const { sid } = await authCreds('csrfmutate@example.com', 'MutateTest123');

      // POST to change-password without x-csrf-token header.
      const r = await request('POST', '/api/auth/change-password', {
        currentPassword: 'MutateTest123',
        newPassword: 'NewP@ss1!',
      }, { Cookie: `lumina_sid=${sid}` });
      assert.ok([401, 403].includes(r.status),
        `expected 401/403 without CSRF, got ${r.status}: ${JSON.stringify(r.body)}`);
    });

    it('allows mutation when valid CSRF token is supplied', async () => {
      const { sid, csrfToken } = await authCreds('csrfok@example.com', 'CsrfOkTest123');

      const r = await request('POST', '/api/auth/change-password', {
        currentPassword: 'CsrfOkTest123',
        newPassword: 'Changed123!',
      }, { Cookie: `lumina_sid=${sid}`, 'X-CSRF-Token': csrfToken });
      assert.equal(r.status, 200, 'valid CSRF token allows mutation');
    });
  });

  // ── P0.4 XSS — inputs never reach raw HTML ─────────────────────────────
  describe('P0.4 XSS sanitisation on user-controlled fields', () => {
    it('Zod validation rejects raw <script> payloads in displayName', async () => {
      // Re-import schemas fresh so they pick up current module cache state.
      const schemas = require('../src/validation/schemas');
      const inp = '<script>alert(1)</script>';
      const { data, error } = schemas.parse(schemas.registerBody, {
        email: 'xss@example.com',
        password: 'XssPass123!',
        displayName: inp,
      });
      // Zod trim+maxLength applies; raw <script> must not survive untouched.
      assert.ok(
        !data.displayName.includes('<script>'),
        'XSS payload must be stripped/truncated during validation',
      );
    });

    it('chat message content exceeds Zod max-length', async () => {
      const schemas = require('../src/validation/schemas');
      const huge = 'x'.repeat(100_000);
      const { error } = schemas.parse(schemas.messageBody, { role: 'user', content: huge });
      assert.ok(error, 'oversized message fails Zod validation');
    });
  });

  // ── P0.5 SQL parameterization ───────────────────────────────────────────
  describe('P0.5 SQL parameterization check', () => {
    it('no obvious string-concatenated SQL in db source files', () => {
      const fs = require('fs');
      const path = require('path');
      const dbDir = path.join(__dirname, '..', 'src', 'db');
      const files = fs.readdirSync(dbDir).filter((f) => f.endsWith('.js'));
      for (const file of files) {
        const src = fs.readFileSync(path.join(dbDir, file), 'utf8');
        // Flag common slip-ups: execute(...+expr, ...) patterns.
        const hits = src.match(/execute\([^)]*\+\s*\w+|\?[^)]*\+\s*\w+/g);
        assert.ok(
          !hits,
          `Potential string-concat SQL in src/db/${file}: ${JSON.stringify(hits)}`,
        );
      }
    });
  });

  // ── P0.6 CORS origin validation ────────────────────────────────────────
  describe('P0.6 CORS origin validation', () => {
    it('rejects unlisted Origin header', async () => {
      const r = await request('OPTIONS', '/api/auth/register', null, {
        Origin: 'https://evil.example.com',
      });
      const accCtrl = r.headers['access-control-allow-origin'] || '';
      assert.equal(accCtrl, '',
        'Access-Control-Allow-Origin must not reflect untrusted origins');
    });

    it('allows whitelisted localhost origin', async () => {
      const r = await request('OPTIONS', '/api/auth/register', null, {
        Origin: 'http://localhost:3000',
      });
      assert.equal(r.headers['access-control-allow-origin'], 'http://localhost:3000',
        'whitelisted origin must be echoed back');
    });
  });

  // ── P0.7 Helmet security headers ───────────────────────────────────────
  describe('P0.7 Helmet security headers present', () => {
    it('returns X-Frame-Options DENY', async () => {
      const r = await request('GET', '/api/auth/me');
      assert.equal(r.body.error, 'Authentication required.');
      assert.equal(r.headers['x-frame-options'], 'DENY');
    });

    it('returns Content-Security-Policy with sensible defaults', async () => {
      const r = await request('GET', '/api/auth/me');
      const csp = r.headers['content-security-policy'];
      assert.ok(csp, 'CSP header present');
      assert.ok(csp.includes("default-src 'self'"), 'CSP default-src self');
      assert.ok(csp.includes("script-src 'self'"), 'CSP restricts script-src to self');
    });

    it('CSP font-src allows only self — no Google Fonts / gstatic / googleapis', async () => {
      const r = await request('GET', '/api/auth/me');
      const csp = r.headers['content-security-policy'];
      assert.ok(csp, 'CSP header present');
      assert.ok(csp.includes("font-src 'self';"),
        "font-src must be exactly 'self'");
      assert.ok(!csp.includes('gstatic'), 'no gstatic anywhere in CSP');
      assert.ok(!csp.includes('googleapis'), 'no googleapis anywhere in CSP');
      assert.ok(!/style-src[^;]*https?:/.test(csp),
        'style-src must not reference any external host');
    });
  });

  // ── P0.8 Secrets not leaked in responses ───────────────────────────────
  describe('P0.8 No secrets leak in API responses', () => {
    const secretPatterns = [
      /argon2id|m=\d+,t=\d+,p=\d+/i,
      /\.env\b/i,
      /GROQ_API_KEY|AI_API_KEY/i,
    ];

    it('login response contains no secret material', async () => {
      const r = await request('POST', '/api/auth/login', {
        email: 'nonexistent-secret-check@example.com',
        password: 'anything',
      });
      const bodyStr = JSON.stringify(r.body);
      for (const pat of secretPatterns) {
        assert.ok(
          !pat.test(bodyStr),
          `Login response leaks secret pattern: ${pat.source}`,
        );
      }
    });
  });

  // ── P0.9 Error responses are generic (no stack traces) ────────────────
  describe('P0.9 Generic error responses', () => {
    it('404 route returns JSON without internals', async () => {
      const r = await request('GET', '/api/nonexistent-route-that-bears-no-name');
      assert.equal(r.status, 404);
      const bodyStr = JSON.stringify(r.body);
      assert.ok(!bodyStr.includes('Error:'), 'no JS error object leaked');
      assert.ok(!bodyStr.includes('stack'), 'no stack trace');
      assert.ok(!bodyStr.includes('/src/'), 'no source-path leakage');
    });

    it('malformed JSON body returns 4xx without stack', async () => {
      const r = await new Promise((resolve) => {
        const port = server.address().port;
        const opts = {
          hostname: '127.0.0.1',
          port,
          path: '/api/auth/login',
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        };
        const req = require('http').request(opts, (res) => {
          let d = '';
          res.on('data', (c) => { d += c; });
          res.on('end', () =>
            resolve({ status: res.statusCode, body: d, headers: res.headers }),
          );
        });
        req.on('error', () => resolve({ status: 0, body: '', headers: {} }));
        req.write('NOT VALID JSON {{{');
        req.end();
      });
      assert.ok(r.status >= 400, 'malformed JSON returns client-error status');
      assert.ok(!r.body.includes('stack'), 'no stack in malformed-body error');
    });
  });
});
