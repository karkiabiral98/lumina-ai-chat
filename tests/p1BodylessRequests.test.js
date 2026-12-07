'use strict';
/**
 * P1 — bodyless / missing-body requests must never 500.
 *
 * A browser POST that sends no payload (and no Content-Type) leaves
 * req.body undefined in Express 5. These tests reproduce that exactly:
 * raw node:http requests with ONLY the session cookie + CSRF header,
 * no body, no content-type — plus the "empty {}" and "bad payload" cases
 * through the normal JSON helper.
 *
 * Also covers the P1c error-handler contract: the captured log must
 * include method + path and the first stack lines, but NEVER the
 * request body, cookies, headers, tokens or emails.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { request, startServer, close } = require('./helpers/testServer');

let baseUrl;
let port;
let tempDir;

before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-p1-'));
  const srv = await startServer(tempDir);
  port = srv.address().port;
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  await close();
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
});

// Register + login, capture session cookie + CSRF token (d3Limits pattern).
async function registerAndGetSession(email) {
  const password = 'TestPass123!';
  const r = await request('POST', baseUrl, '/api/auth/register', { email, password });
  assert.strictEqual(r.status, 201, `register failed for ${email}`);
  const login = await request('POST', baseUrl, '/api/auth/login', { email, password });
  assert.strictEqual(login.status, 200, `login failed for ${email}`);
  const setCookie = Array.isArray(login.headers['set-cookie'])
    ? login.headers['set-cookie'].join('; ') : (login.headers['set-cookie'] || '');
  const sid = setCookie.match(/lumina_sid=([^;]+)/)?.[1];
  assert.ok(sid, 'session cookie missing after login');
  return { sid, csrfToken: login.body.csrfToken };
}

// Reproduce the browser exactly: session cookie + CSRF header, NO body,
// NO Content-Type header. Node writes nothing, so no content-length either.
function rawBodyless(method, reqPath, headers) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, path: reqPath, method, headers },
      (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try { resolve({ status: res.statusCode, body: JSON.parse(data), headers: res.headers }); }
          catch { resolve({ status: res.statusCode, body: data, headers: res.headers }); }
        });
      }
    );
    req.on('error', reject);
    req.end(); // no body written
  });
}

describe('P1 — no-body / missing-body requests never 500', () => {
  it('POST /api/conversations with no body and no content-type → 201 mode "chat"', async () => {
    const u = await registerAndGetSession('p1_bodyless_' + Date.now() + '@test.com');
    const headers = { Cookie: `lumina_sid=${u.sid}`, 'x-csrf-token': u.csrfToken };
    const r = await rawBodyless('POST', '/api/conversations', headers);
    assert.strictEqual(r.status, 201, `expected 201, got ${r.status}: ${JSON.stringify(r.body)}`);
    assert.strictEqual(r.body.conversation.mode, 'chat', 'default mode must be chat');
  });

  it('POST /api/conversations with empty JSON body {} → 201 mode "chat"', async () => {
    const u = await registerAndGetSession('p1_empty_' + Date.now() + '@test.com');
    const headers = { Cookie: `lumina_sid=${u.sid}`, 'x-csrf-token': u.csrfToken };
    const r = await request('POST', baseUrl, '/api/conversations', {}, headers);
    assert.strictEqual(r.status, 201, `expected 201, got ${r.status}: ${JSON.stringify(r.body)}`);
    assert.strictEqual(r.body.conversation.mode, 'chat');
  });

  it('POST /api/conversations with {mode:"quiz"} → 201 mode "quiz"', async () => {
    const u = await registerAndGetSession('p1_quiz_' + Date.now() + '@test.com');
    const headers = { Cookie: `lumina_sid=${u.sid}`, 'x-csrf-token': u.csrfToken };
    const r = await request('POST', baseUrl, '/api/conversations', { mode: 'quiz' }, headers);
    assert.strictEqual(r.status, 201, `expected 201, got ${r.status}: ${JSON.stringify(r.body)}`);
    assert.strictEqual(r.body.conversation.mode, 'quiz');
  });

  it('POST /api/conversations with {mode:"bad"} → 400 with the exact invalid-mode message', async () => {
    const u = await registerAndGetSession('p1_badmode_' + Date.now() + '@test.com');
    const headers = { Cookie: `lumina_sid=${u.sid}`, 'x-csrf-token': u.csrfToken };
    const r = await request('POST', baseUrl, '/api/conversations', { mode: 'bad' }, headers);
    assert.strictEqual(r.status, 400, `expected 400, got ${r.status}: ${JSON.stringify(r.body)}`);
    assert.strictEqual(
      r.body.error,
      'Invalid mode. Must be one of: chat, tutor, quiz, flashcards, namglish'
    );
  });

  it('PATCH /api/conversations/:id/mode with no body and no content-type → 400 (never 500)', async () => {
    const u = await registerAndGetSession('p1_patch_' + Date.now() + '@test.com');
    const headers = { Cookie: `lumina_sid=${u.sid}`, 'x-csrf-token': u.csrfToken };
    const created = await request('POST', baseUrl, '/api/conversations', {}, headers);
    assert.strictEqual(created.status, 201);
    const r = await rawBodyless('PATCH', `/api/conversations/${created.body.conversation.id}/mode`, headers);
    assert.strictEqual(r.status, 400, `expected 400, got ${r.status}: ${JSON.stringify(r.body)}`);
    assert.ok(r.body.error && String(r.body.error).length > 0, '400 must carry a validation message');
  });

  it('POST /api/chat with no body and no content-type → 400 (never 500)', async () => {
    const u = await registerAndGetSession('p1_chat_' + Date.now() + '@test.com');
    const headers = { Cookie: `lumina_sid=${u.sid}`, 'x-csrf-token': u.csrfToken };
    const r = await rawBodyless('POST', '/api/chat', headers);
    assert.strictEqual(r.status, 400, `expected 400, got ${r.status}: ${JSON.stringify(r.body)}`);
    assert.ok(r.body.error && String(r.body.error).length > 0, '400 must carry a validation message');
  });

  it('POST /api/chat/stream with no body and no content-type → 400 (never 500)', async () => {
    const u = await registerAndGetSession('p1_stream_' + Date.now() + '@test.com');
    const headers = { Cookie: `lumina_sid=${u.sid}`, 'x-csrf-token': u.csrfToken };
    const r = await rawBodyless('POST', '/api/chat/stream', headers);
    assert.strictEqual(r.status, 400, `expected 400, got ${r.status}: ${JSON.stringify(r.body)}`);
    assert.ok(r.body.error && String(r.body.error).length > 0, '400 must carry a validation message');
  });
});

describe('P1 — unhandled error log: method + path + stack, never secrets', () => {
  const FAKE_TOKEN = 'FAKE-SECRET-TOKEN-XYZ987';

  it('logs method + path and the first stack lines; response stays generic', async () => {
    const u = await registerAndGetSession('p1_errlog_' + Date.now() + '@test.com');
    const captured = [];
    const original = console.error;
    console.error = (...args) => { captured.push(args.join(' ')); };
    try {
      // Malformed JSON body (truncated) → express.json throws → errorHandler.
      // The body carries a fake token; the CSRF header carries the SAME fake
      // token. Neither may appear in the captured log.
      const r = await new Promise((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path: '/api/conversations',
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `lumina_sid=${u.sid}`,
              'x-csrf-token': FAKE_TOKEN,
            },
          },
          (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
              try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
              catch { resolve({ status: res.statusCode, body: data }); }
            });
          }
        );
        req.on('error', reject);
        req.write('{"mode":"chat","secret":"' + FAKE_TOKEN + '"'); // malformed JSON (unterminated) → errorHandler
        req.end();
      });

      // Response stays generic — no internals, no body echo.
      assert.strictEqual(r.status, 400, `expected 400, got ${r.status}`);
      assert.strictEqual(r.body.error, 'Invalid JSON body.');
      assert.ok(!JSON.stringify(r.body).includes(FAKE_TOKEN), 'response must not echo the body');

      const logText = captured.join('\n');
      assert.ok(logText.includes('POST /api/conversations'),
        'log must include method + path, got: ' + logText.slice(0, 300));
      assert.ok(captured.some((l) => /at /.test(l)),
        'log must include the first stack lines ("at ..." frames); captured=' + JSON.stringify(captured));
      assert.ok(!logText.includes(FAKE_TOKEN),
        'log must NEVER include the body token or the header token');
    } finally {
      console.error = original;
    }
  });
});
