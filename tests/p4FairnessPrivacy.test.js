'use strict';
/**
 * P4 — fairness & privacy tests.
 *
 * P4a Fairness: the daily counter (usageForUserSince) must count ONLY rows
 * with status='ok'. Successful sends (non-stream and stream, both record
 * 'ok') count. Failed sends ('unavailable' — no text ever reached the user)
 * and 'not_configured' rows must NOT burn the user's quota.
 *
 * P4b Privacy: in production, the forgot-password log line must carry no
 * user email (PII). In development the reset link (with the email) is
 * printed so a developer can finish the reset without a mailer.
 *
 * Uses the shared testServer (temp file DB + mock router on 127.0.0.1).
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { request, startServer, close } = require('./helpers/testServer');

let baseUrl;
let usersDb;

before(async () => {
  const srv = await startServer();
  baseUrl = `http://127.0.0.1:${srv.address().port}`;
  usersDb = require('../src/db/users');
});

after(async () => {
  await close();
});

async function registerAndLogin(email, password = 'TestPass123!') {
  const r = await request('POST', baseUrl, '/api/auth/register', { email, password });
  assert.strictEqual(r.status, 201, `register failed for ${email}`);
  const login = await request('POST', baseUrl, '/api/auth/login', { email, password });
  assert.strictEqual(login.status, 200, `login failed for ${email}`);
  const setCookie = Array.isArray(login.headers['set-cookie'])
    ? login.headers['set-cookie'].join('; ') : (login.headers['set-cookie'] || '');
  const sid = setCookie.match(/lumina_sid=([^;]+)/)?.[1];
  return { sid, csrfToken: login.body.csrfToken };
}

function auth(s) {
  return { Cookie: `lumina_sid=${s.sid}`, 'x-csrf-token': s.csrfToken };
}

async function usageOf(s) {
  const r = await request('GET', baseUrl, '/api/usage', null, auth(s));
  assert.strictEqual(r.status, 200);
  return r.body.used;
}

async function userIdOf(s) {
  const r = await request('GET', baseUrl, '/api/auth/me', null, auth(s));
  assert.strictEqual(r.status, 200);
  return r.body.user.id;
}

describe('P4a: the daily counter counts only successful sends', () => {
  it('a successful non-stream chat counts (used 0 -> 1)', async () => {
    const u = await registerAndLogin('p4_ok_' + Date.now() + '@test.com');
    assert.strictEqual(await usageOf(u), 0);

    const r = await request('POST', baseUrl, '/api/chat',
      { messages: [{ role: 'user', content: 'hello' }] }, auth(u));
    assert.strictEqual(r.status, 200);
    assert.ok(r.body.reply, 'mock router reply expected');

    assert.strictEqual(await usageOf(u), 1, 'the successful chat must count');
  });

  it('a successful streamed chat counts (used 0 -> 1)', async () => {
    const u = await registerAndLogin('p4_stream_' + Date.now() + '@test.com');
    assert.strictEqual(await usageOf(u), 0);

    const r = await request('POST', baseUrl, '/api/chat/stream',
      { messages: [{ role: 'user', content: 'stream hello' }] }, auth(u));
    assert.strictEqual(r.status, 200);
    assert.ok(String(r.body).includes('"delta"'), 'SSE delta expected');

    // The P4 filter only counts status='ok' rows, so used===1 proves the
    // completed stream was recorded as 'ok'.
    assert.strictEqual(await usageOf(u), 1, 'the successful stream must count');
  });

  it("failed ('unavailable') and 'not_configured' sends do NOT burn quota", async () => {
    const u = await registerAndLogin('p4_fail_' + Date.now() + '@test.com');
    const uid = await userIdOf(u);
    const sinceMs = Date.now() - 24 * 60 * 60 * 1000;

    // Simulate two total failures and one not-configured attempt in the DB,
    // exactly the rows the controller writes on those paths.
    usersDb.insertUsage({ userId: uid, provider: 'router', model: 'auto', status: 'unavailable' });
    usersDb.insertUsage({ userId: uid, provider: 'router', model: 'auto', status: 'unavailable' });
    usersDb.insertUsage({ userId: uid, provider: 'unknown', model: 'unknown', status: 'not_configured' });

    assert.strictEqual(await usageOf(u), 0,
      'failed sends must not count toward the daily limit');

    // A success after the failures still counts — one for one, no debt.
    usersDb.insertUsage({ userId: uid, provider: 'router', model: 'auto', status: 'ok' });
    assert.strictEqual(await usageOf(u), 1, 'the successful send must count');

    // Sanity: the counter really saw the three non-ok rows (same window).
    const all = usersDb.usageForUserSince(uid, sinceMs);
    assert.strictEqual(all, 1, 'exactly one ok row in the window');
  });
});

describe('P4b: forgot-password logging — no PII in production', () => {
  it('production: the log line is generic and never contains the email', async () => {
    const u = await registerAndLogin('p4_priv_prod_' + Date.now() + '@test.com');
    // u was registered with a unique email; fetch it from the session user.
    const me = await request('GET', baseUrl, '/api/auth/me', null, auth(u));
    const realEmail = me.body.user.email;

    const originalLog = console.log;
    let captured = '';
    console.log = (...args) => { captured += args.join(' ') + '\n'; };
    process.env.NODE_ENV = 'production';
    const { forgotPassword } = require('../src/controllers/authController');
    let resBody = null;
    const mockReq = {
      protocol: 'http',
      get: (h) => (h === 'host' ? 'localhost' : undefined),
      body: { email: realEmail },
    };
    const mockRes = {
      json: (b) => { resBody = b; return mockRes; },
    };
    try {
      captured = '';
      await forgotPassword(mockReq, mockRes);
      assert.ok(resBody && resBody.ok, 'forgot-password must answer ok regardless');
      assert.ok(captured.includes('Password reset requested; mail delivery not configured.'),
        'production log must contain the generic message');
      assert.ok(!captured.includes(realEmail),
        'production log must NEVER contain the user email');
    } finally {
      console.log = originalLog;
      process.env.NODE_ENV = 'test';
    }
  });

  it('development: the reset link (with the email) is still printed for a developer', async () => {
    const u = await registerAndLogin('p4_priv_dev_' + Date.now() + '@test.com');
    const me = await request('GET', baseUrl, '/api/auth/me', null, auth(u));
    const realEmail = me.body.user.email;

    const originalLog = console.log;
    let captured = '';
    console.log = (...args) => { captured += args.join(' ') + '\n'; };
    process.env.NODE_ENV = 'test';
    const { forgotPassword } = require('../src/controllers/authController');
    let resStatus = 0;
    const mockReq = {
      protocol: 'http',
      get: (h) => (h === 'host' ? 'localhost' : undefined),
      body: { email: realEmail },
    };
    const mockRes = {
      status: (c) => { resStatus = c; return mockRes; },
      json: () => mockRes,
    };
    try {
      captured = '';
      await forgotPassword(mockReq, mockRes);
      console.log = originalLog;
      assert.strictEqual(resStatus, 0, 'dev path calls res.json directly (no status())');
      assert.ok(captured.includes(`Password reset link for ${realEmail}`),
        'development log must carry the reset link so a developer can use it');
    } finally {
      console.log = originalLog;
      process.env.NODE_ENV = 'test';
    }
  });
});