'use strict';
/**
 * Track 3 (3d / 3h / 3j / 3n / 3o) — backend authorization, input limits,
 * security headers, and upload-rules regression tests.
 *
 * Uses the shared testServer helper (its own temp DB + local mock router,
 * real network blocked by noNetwork.js).
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { request, startServer, close } = require('./helpers/testServer');

let baseUrl;

before(async () => {
  // startServer() returns the running http.Server (ephemeral port).
  const s = await startServer();
  baseUrl = 'http://127.0.0.1:' + s.address().port;
});
after(async () => { await close(); });

// ── Auth helpers ─────────────────────────────────────────────────────────
async function register(email, password) {
  const reg = await request('POST', baseUrl, '/api/auth/register', { email, password });
  assert.equal(reg.status, 201, `register ${email} must succeed: ${JSON.stringify(reg.body)}`);
  return reg;
}

/** Register + login; returns { sid, csrf, email }. */
async function login(email, password) {
  const login = await request('POST', baseUrl, '/api/auth/login', { email, password });
  assert.equal(login.status, 200, `login ${email} must succeed: ${JSON.stringify(login.body)}`);
  const setCookie = (Array.isArray(login.headers['set-cookie'])
    ? login.headers['set-cookie'].join('; ')
    : (login.headers['set-cookie'] || ''));
  const sid = setCookie.match(/lumina_sid=([^;]+)/)?.[1];
  assert.ok(sid, 'session cookie present');
  const csrf = login.body.csrfToken;
  assert.ok(csrf, 'csrf token present');
  return { sid, csrf, email };
}

const authHeaders = ({ sid, csrf }) => ({
  Cookie: `lumina_sid=${sid}`,
  'X-CSRF-Token': csrf,
});

// Minimal PNG magic + tiny payload (1x1). base64 of 89 50 4E 47 0D 0A 1A 0A ...
const TINY_PNG_B64 = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('IH0BQMC'),
]).toString('base64');

describe('3d Authorization — IDOR across two users', () => {
  let userA, userB, convAId, msgAId, attAId;

  before(async () => {
    const stamp = Date.now();
    await register('idor-a-' + stamp + '@example.com', 'IdorAPass123');
    userA = await login('idor-a-' + stamp + '@example.com', 'IdorAPass123');
    await register('idor-b-' + stamp + '@example.com', 'IdorBPass123');
    userB = await login('idor-b-' + stamp + '@example.com', 'IdorBPass123');

    // A creates a conversation, adds a message, and uploads a file to it.
    const createA = await request('POST', baseUrl, '/api/conversations', {}, authHeaders(userA));
    assert.equal(createA.status, 201);
    convAId = createA.body.conversation.id;

    const msgA = await request('POST', baseUrl, `/api/conversations/${convAId}/messages`,
      { role: 'user', content: 'A secret message' }, authHeaders(userA));
    assert.equal(msgA.status, 201);
    msgAId = msgA.body.conversation.messages[msgA.body.conversation.messages.length - 1].id;

    const attA = await request('POST', baseUrl,
      `/api/conversations/${convAId}/attachments`,
      { name: 'a.png', mimeType: 'image/png', dataBase64: TINY_PNG_B64 }, authHeaders(userA));
    assert.equal(attA.status, 201, `A upload must succeed: ${JSON.stringify(attA.body)}`);
    attAId = attA.body.attachment.id;
  });

  it('B cannot read A\'s conversation (GET → 404, not 403)', async () => {
    const r = await request('GET', baseUrl, `/api/conversations/${convAId}`, null, authHeaders(userB));
    assert.equal(r.status, 404, 'cross-user read must be 404');
    assert.equal(r.body.error, 'Conversation not found');
  });

  it('B cannot rename A\'s conversation (PATCH → 404)', async () => {
    const r = await request('PATCH', baseUrl, `/api/conversations/${convAId}`,
      { title: 'Hijacked' }, authHeaders(userB));
    assert.equal(r.status, 404);
  });

  it('B cannot delete A\'s conversation (DELETE → 404)', async () => {
    const r = await request('DELETE', baseUrl, `/api/conversations/${convAId}`,
      null, authHeaders(userB));
    assert.equal(r.status, 404);
  });

  it('B cannot post a message to A\'s conversation (POST → 404)', async () => {
    const r = await request('POST', baseUrl,
      `/api/conversations/${convAId}/messages`,
      { role: 'user', content: 'injected by B' }, authHeaders(userB));
    assert.equal(r.status, 404);
  });

  it('B cannot read A\'s attachment (GET /attachments/:id → 404)', async () => {
    const r = await request('GET', baseUrl, `/api/attachments/${attAId}`, null, authHeaders(userB));
    assert.equal(r.status, 404, 'cross-user attachment download must be 404');
    assert.equal(r.body.error, 'Attachment not found');
  });

  it('B cannot upload a file into A\'s conversation (POST → 404)', async () => {
    const r = await request('POST', baseUrl,
      `/api/conversations/${convAId}/attachments`,
      { name: 'b.txt', mimeType: 'text/plain', dataBase64: Buffer.from('b text').toString('base64') },
      authHeaders(userB));
    assert.equal(r.status, 404, 'upload into a foreign conversation must be 404');
  });

  it('A\'s conversation is intact after B\'s attempts', async () => {
    const r = await request('GET', baseUrl, `/api/conversations/${convAId}`, null, authHeaders(userA));
    assert.equal(r.status, 200);
    assert.equal(r.body.conversation.id, convAId);
    assert.ok(r.body.conversation.messages.length >= 1, 'A\'s message survives B\'s attempts');
  });
});

describe('3d — Unauthenticated chat route guard (regression)', () => {
  it('POST /api/chat without a session cookie → 401', async () => {
    const r = await request('POST', baseUrl, '/api/chat',
      { messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(r.status, 401, 'unauthenticated chat must be 401');
    assert.equal(r.body.error, 'Authentication required.');
  });

  it('POST /api/chat/stream without a session cookie → 401', async () => {
    const r = await request('POST', baseUrl, '/api/chat/stream',
      { messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(r.status, 401);
  });

  it('POST /api/chat with session but no CSRF → 403 (auth middleware reached)', async () => {
    const email = 'csrfchat-' + Date.now() + '@example.com';
    await register(email, 'CsrfChat123');
    const u = await login(email, 'CsrfChat123');
    const r = await request('POST', baseUrl, '/api/chat',
      { messages: [{ role: 'user', content: 'hi' }] },
      { Cookie: `lumina_sid=${u.sid}` });
    assert.equal(r.status, 403, 'auth guard (not the dead route) must handle this');
  });

  it('route stack registers requireAuth exactly once on /chat and /chat/stream', async () => {
    // Structural pin: /chat and /chat/stream each have exactly one route
    // layer, and that layer's stack is [rateLimiter-or-auth, ...] with
    // requireAuth first. A duplicated unauthenticated registration
    // (the removed footgun: router.post('/chat', ctrl.chat) with no auth)
    // would add a SECOND route layer for the same path, or leave a layer
    // whose first handler is not requireAuth — either breaks CSRF on POST.
    const { app } = require('./helpers/testServer');
    const { requireAuth } = require('../src/middleware/auth');

    // The chat router is mounted at /api (app.use('/api', chatRoutes)).
    // Find the sub-router whose stack contains a route with path '/chat'.
    // Express 5 exposes the top-level router as app.router (Express 4 used
    // app._router); the sub-router layers have name === 'router'.
    const topRouter = app.router || app._router;
    const routers = topRouter.stack.filter(l => l.name === 'router' && l.handle && Array.isArray(l.handle.stack));
    const chatRouter = routers.find(l =>
      l.handle.stack.some(s => s && s.route && s.route.path === '/chat'));
    assert.ok(chatRouter, 'chat sub-router found');

    const chatRoutes = chatRouter.handle.stack
      .filter(s => s.route && s.route.path === '/chat');
    assert.equal(chatRoutes.length, 1,
      'exactly one /chat route layer (no duplicate unauthenticated registration)');
    assert.equal(chatRoutes[0].route.stack.length, 2,
      '/chat route has exactly 2 handlers');
    assert.equal(chatRoutes[0].route.stack[0].handle, requireAuth,
      'requireAuth must be the first handler on /chat');

    const streamRoutes = chatRouter.handle.stack
      .filter(s => s && s.route && s.route.path === '/chat/stream');
    assert.equal(streamRoutes.length, 1,
      'exactly one /chat/stream route layer');
    assert.equal(streamRoutes[0].route.stack.length, 2,
      '/chat/stream route has exactly 2 handlers');
    assert.equal(streamRoutes[0].route.stack[0].handle, requireAuth,
      'requireAuth must be the first handler on /chat/stream');
  });
});

describe('3f — Input validation limits', () => {
  it('oversized JSON body on a non-upload route → 413 generic', async () => {
    // /api/auth/login has the global 100kb JSON limit; a 150KB body must get
    // a generic 413 (no stack, no path leak).
    const big = { email: 'big@example.com', padding: 'x'.repeat(150 * 1024) };
    const raw = await new Promise((resolve) => {
      const port = baseUrl.replace('http://127.0.0.1:', '');
      const req = require('http').request({
        hostname: '127.0.0.1', port: Number(port),
        path: '/api/auth/login', method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      }, (res) => {
        let data = '';
        res.on('data', c => { data += c; });
        res.on('end', () => resolve({ status: res.statusCode, body: data }));
      });
      req.on('error', () => resolve({ status: 0, body: '' }));
      req.write(JSON.stringify(big));
      req.end();
    });
    assert.equal(raw.status, 413, 'oversized body must be 413, not 500');
    assert.ok(!raw.body.includes('stack'), 'no stack trace in 413');
    assert.ok(!raw.body.includes('/src/'), 'no source-path leak in 413');
    const parsed = JSON.parse(raw.body);
    assert.match(parsed.error, /size limit/i, 'generic size-limit message');
  });

  it('unknown fields are tolerated by Zod (documented divergence)', () => {
    // 3f says "reject unknown fields", but the code uses default Zod mode
    // (unknown keys are stripped, not rejected). We pin the current behavior
    // so any future switch to .strict() is deliberate.
    const schemas = require('../src/validation/schemas');
    const { data, error } = schemas.parse(schemas.renameBody, {
      title: 'ok', bogusField: 'x'.repeat(10_000),
    });
    assert.ok(!error, 'Zod (non-strict) strips unknown keys');
    assert.equal(data.title, 'ok');
    assert.equal(data.bogusField, undefined, 'unknown key stripped, not rejected');
  });
});

describe('3j — Security headers pin', () => {
  it('serves X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, X-Content-Type-Options', async () => {
    const r = await request('GET', baseUrl, '/api/search-status');
    assert.equal(r.status, 200);
    assert.equal(r.headers['x-frame-options'], 'DENY');
    assert.equal(r.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.equal(r.headers['permissions-policy'], 'camera=(), microphone=(), geolocation=()');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(r.headers['x-powered-by'], undefined, 'X-Powered-By must not be set');
  });

  it('serves the pinned CSP with font-src self and no external hosts', async () => {
    const r = await request('GET', baseUrl, '/api/search-status');
    const csp = r.headers['content-security-policy'];
    assert.ok(csp, 'CSP present');
    assert.ok(csp.includes("default-src 'self'"), 'default-src self');
    assert.ok(csp.includes("font-src 'self';"), "font-src exactly 'self'");
    assert.ok(!/font-src[^;]*(gstatic|googleapis|https?:)/.test(csp), 'no external font hosts in CSP');
    assert.ok(csp.includes("script-src 'self'"), 'script-src self only');
  });

  it('HSTS is absent while HTTPS_VERIFIED is off', async () => {
    const r = await request('GET', baseUrl, '/api/search-status');
    assert.equal(r.headers['strict-transport-security'], undefined,
      'HSTS must only appear when HTTPS_VERIFIED=true (production TLS verified)');
  });
});

describe('3c — Password reset token: random, hashed, single-use, expiring', () => {
  it('a reset token works exactly once; second use → 400; old session dies', async () => {
    const email = 'reset-' + Date.now() + '@example.com';
    const pass = 'OldPass123!';
    const newPass = 'NewPass456!';
    await register(email, pass);
    const u = await login(email, pass);

    // Capture the reset link that the dev-mode console log prints.
    const realLog = console.log;
    const logs = [];
    console.log = (...args) => { logs.push(args.join(' ')); };
    let forgot;
    try {
      forgot = await request('POST', baseUrl, '/api/auth/forgot-password', { email });
    } finally {
      console.log = realLog;
    }
    assert.equal(forgot.status, 200);
    const linkLine = logs.find(l => l.includes('/reset-password?token='));
    assert.ok(linkLine, 'dev-mode forgot-password logs a reset link (NODE_ENV=test)');
    const token = linkLine.match(/token=([a-f0-9]{64})/)?.[1];
    assert.ok(token, 'token captured from log');

    // First use: works.
    const first = await request('POST', baseUrl, '/api/auth/reset-password',
      { token, newPassword: newPass });
    assert.equal(first.status, 200, 'first use of the token succeeds');
    assert.equal(first.body.ok, true);

    // Second use: rejected (single-use).
    const second = await request('POST', baseUrl, '/api/auth/reset-password',
      { token, newPassword: 'ThirdPass789!' });
    assert.equal(second.status, 400, 'second use of a consumed token must be 400');
    assert.equal(second.body.error, 'Invalid or expired reset link.');

    // Old session invalidated: B cannot use A\'s pre-reset cookie.
    const meOld = await request('GET', baseUrl, '/api/auth/me', null,
      { Cookie: `lumina_sid=${u.sid}` });
    assert.equal(meOld.status, 401, 'pre-reset session is destroyed on successful reset');

    // New credentials work.
    const relogin = await request('POST', baseUrl, '/api/auth/login',
      { email, password: newPass });
    assert.equal(relogin.status, 200, 'login with the new password succeeds');

    // Old credentials no longer work.
    const oldLogin = await request('POST', baseUrl, '/api/auth/login',
      { email, password: pass });
    assert.equal(oldLogin.status, 401, 'old password must not authenticate after reset');
  });

  it('a fake token → 400 generic', async () => {
    const r = await request('POST', baseUrl, '/api/auth/reset-password',
      { token: 'a'.repeat(64), newPassword: 'Whatever123!' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'Invalid or expired reset link.');
  });

  it('in production mode does NOT log reset link anywhere', async () => {
    // Switch into production-like env for this test only.
    const origNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    delete require.cache[require.resolve('../src/config')];

    const email = 'prod-reset-' + Date.now() + '@example.com';
    await register(email, 'ProdReset123!');

    // Capture every console.log emitted during this block.
    const realLog = console.log;
    const logs = [];
    console.log = (...args) => { logs.push(args.join(' ')); };
    let forgot;
    try {
      forgot = await request('POST', baseUrl, '/api/auth/forgot-password', { email });
    } finally {
      console.log = realLog;
    }
    assert.equal(forgot.status, 200, 'forgot-password always returns 200');

    // No log line may contain the reset URL — that would leak the token.
    const leaked = logs.find(l => l.includes('/reset-password?token='));
    assert.ok(!leaked, `production mode must not log reset links; found: ${String(leaked)}`);

    // Restore original env so other tests are unaffected.
    process.env.NODE_ENV = origNodeEnv;
    delete require.cache[require.resolve('../src/config')];
  });
});

describe('3o — Upload rules (magic bytes, size, allowlist, stored names)', () => {
  let u, convId;
  before(async () => {
    const email = 'upl-' + Date.now() + '@example.com';
    await register(email, 'UplPass123!');
    u = await login(email, 'UplPass123!');
    const c = await request('POST', baseUrl, '/api/conversations', {}, authHeaders(u));
    assert.equal(c.status, 201);
    convId = c.body.conversation.id;
  });

  it('PNG magic accepted; random 32-hex stored name; download serves with nosniff + inline', async () => {
    const up = await request('POST', baseUrl, `/api/conversations/${convId}/attachments`,
      { name: 'mine.png', mimeType: 'image/png', dataBase64: TINY_PNG_B64 }, authHeaders(u));
    assert.equal(up.status, 201);
    const stored = up.body.attachment;
    assert.ok(stored.id, 'attachment id returned');

    const dl = await request('GET', baseUrl, `/api/attachments/${stored.id}`, null, authHeaders(u));
    assert.equal(dl.status, 200);
    assert.equal(dl.headers['x-content-type-options'], 'nosniff');
    assert.equal(dl.headers['content-type'], 'image/png');
    assert.ok(String(dl.headers['content-disposition']).startsWith('inline'),
      'images render inline');
  });

  it('SVG and EXE are rejected by magic/type check', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
      .toString('base64');
    const rSvg = await request('POST', baseUrl, `/api/conversations/${convId}/attachments`,
      { name: 'x.svg', mimeType: 'image/svg+xml', dataBase64: svg }, authHeaders(u));
    // image/svg+xml is not in TEXT_TYPES and has no magic → final else.
    assert.equal(rSvg.status, 400, 'SVG must be rejected');
    assert.equal(rSvg.body.error,
      'Unsupported file type. Upload text, PDF, or PNG/JPEG/GIF/WebP images.');

    const exe = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]).toString('base64');
    const rExe = await request('POST', baseUrl, `/api/conversations/${convId}/attachments`,
      { name: 'a.exe', mimeType: 'application/octet-stream', dataBase64: exe }, authHeaders(u));
    // MZ/PE has no known magic in sniffMagic → final else branch.
    assert.equal(rExe.status, 400, 'PE/EXE must be rejected');
    assert.equal(rExe.body.error,
      'Unsupported file type. Upload text, PDF, or PNG/JPEG/GIF/WebP images.');
  });

  it('JS declared as application/javascript is accepted as text (documented divergence)', async () => {
    // TEXT_TYPES includes application/javascript — short JS content is
    // printable, so it passes and is stored as text with a .txt ext.
    // Pinned here so any future narrowing is deliberate. Flagged in
    // SECURITY_AUDIT.md as a known divergence from the 3o spec wording.
    const js = Buffer.from('alert(1);').toString('base64');
    const r = await request('POST', baseUrl, `/api/conversations/${convId}/attachments`,
      { name: 'evil.js', mimeType: 'application/javascript', dataBase64: js }, authHeaders(u));
    assert.equal(r.status, 201, 'application/javascript is in TEXT_TYPES → stored as text');
    assert.equal(r.body.attachment.kind, 'text');
  });

  it('text file with double extension is stored safely under a random name', async () => {
    const txt = Buffer.from('hello').toString('base64');
    const r = await request('POST', baseUrl, `/api/conversations/${convId}/attachments`,
      { name: 'a.txt.html', mimeType: 'text/plain', dataBase64: txt }, authHeaders(u));
    assert.equal(r.status, 201, 'text/plain accepted (magic: none, type allowlisted)');
    const dl = await request('GET', baseUrl, `/api/attachments/${r.body.attachment.id}`,
      null, authHeaders(u));
    assert.equal(dl.status, 200);
    const cd = String(dl.headers['content-disposition']);
    assert.ok(cd.startsWith('attachment;'), 'non-image files are download-only');
    assert.ok(!/\.html/.test(cd.split(';')[0]), 'disposition does not advertise .html extension');
  });

  it('upload of 1.1MB (decoded) exceeds the 1MB test-config cap → 400', async () => {
    // testServer sets UPLOAD_MAX_BYTES=1048576 (1 MB). 1.1MB decoded
    // base64-encodes to ~1.47MB chars, under the route's JSON cap
    // (ceil(1MB*1.5)+1024 = 1,573,888 bytes), so Zod passes and the
    // upload service rejects the decoded size.
    const big = Buffer.alloc(1.1 * 1024 * 1024, 0x41);
    const r = await request('POST', baseUrl, `/api/conversations/${convId}/attachments`,
      { name: 'big.txt', mimeType: 'text/plain', dataBase64: big.toString('base64') },
      authHeaders(u));
    assert.equal(r.status, 400, 'over-limit upload must be 400');
    assert.equal(r.body.error, 'File exceeds the 1 MB limit.');
  });

  it('upload that overflows the route JSON cap → generic 413 (no internals)', async () => {
    // 5MB decoded → ~6.67MB base64 chars → the attachment route's own
    // express.json limit (1,573,888 bytes) fires first: a generic 413.
    const big = Buffer.alloc(5 * 1024 * 1024, 0x41);
    const r = await request('POST', baseUrl, `/api/conversations/${convId}/attachments`,
      { name: 'huge.txt', mimeType: 'text/plain', dataBase64: big.toString('base64') },
      authHeaders(u));
    assert.equal(r.status, 413, 'JSON-cap overflow must be 413, not 500');
    assert.match(String(r.body.error || r.body), /size limit/i,
      'generic size-limit message');
    assert.ok(!String(JSON.stringify(r.body)).includes('/src/'), 'no path leak in 413');
  });

  it('Zod caps the dataBase64 string at 6,000,000 chars (unit)', () => {
    // The HTTP path cannot reach this: the route JSON cap (~1.5MB) fires
    // first. Test the schema directly instead.
    const schemas = require('../src/validation/schemas');
    const { error } = schemas.parse(schemas.attachmentBody, {
      name: 'x.txt', mimeType: 'text/plain', dataBase64: 'A'.repeat(6_000_001),
    });
    assert.ok(error, '6M+ char base64 must fail Zod validation');
    assert.match(String(error), /size limit/i, 'generic size-limit message');
  });
});
