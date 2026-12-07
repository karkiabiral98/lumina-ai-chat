'use strict';
/**
 * Mode system regression tests.
 * Tests for: mode validation, IDOR protection, default chat mode, server prompt per mode.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { request, startServer, close } = require('./helpers/testServer');

let baseUrl;

before(async () => {
  const s = await startServer();
  baseUrl = 'http://127.0.0.1:' + s.address().port;
});
after(async () => { await close(); });

async function register(email, password) {
  const reg = await request('POST', baseUrl, '/api/auth/register', { email, password });
  assert.equal(reg.status, 201, `register ${email} must succeed: ${JSON.stringify(reg.body)}`);
  return reg;
}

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

// Helper to send a chat request and capture the reply (non-streaming)
async function chatRequest(user, messages, mode) {
  const body = { messages, mode };
  return request('POST', baseUrl, '/api/chat', body, authHeaders(user));
}

describe('Mode System — validation and IDOR', () => {
  let userA, userB, convAId;

  before(async () => {
    const stamp = Date.now();
    await register('mode-a-' + stamp + '@example.com', 'ModeAPass123');
    userA = await login('mode-a-' + stamp + '@example.com', 'ModeAPass123');
    await register('mode-b-' + stamp + '@example.com', 'ModeBPass123');
    userB = await login('mode-b-' + stamp + '@example.com', 'ModeBPass123');

    // A creates a conversation
    const createA = await request('POST', baseUrl, '/api/conversations', {}, authHeaders(userA));
    assert.equal(createA.status, 201);
    convAId = createA.body.conversation.id;
  });

  it('POST /api/conversations with invalid mode → 400', async () => {
    const r = await request('POST', baseUrl, '/api/conversations', { mode: 'invalid-mode' }, authHeaders(userA));
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'Invalid mode. Must be one of: chat, tutor, quiz, flashcards, namglish');
  });

  it('POST /api/conversations with valid mode (tutor) → 201, mode stored', async () => {
    const r = await request('POST', baseUrl, '/api/conversations', { mode: 'tutor' }, authHeaders(userA));
    assert.equal(r.status, 201);
    assert.equal(r.body.conversation.mode, 'tutor');
  });

  it('POST /api/conversations with valid mode (quiz) → 201, mode stored', async () => {
    const r = await request('POST', baseUrl, '/api/conversations', { mode: 'quiz' }, authHeaders(userA));
    assert.equal(r.status, 201);
    assert.equal(r.body.conversation.mode, 'quiz');
  });

  it('POST /api/conversations with valid mode (flashcards) → 201, mode stored', async () => {
    const r = await request('POST', baseUrl, '/api/conversations', { mode: 'flashcards' }, authHeaders(userA));
    assert.equal(r.status, 201);
    assert.equal(r.body.conversation.mode, 'flashcards');
  });

  it('POST /api/conversations with valid mode (namglish) → 201, mode stored', async () => {
    const r = await request('POST', baseUrl, '/api/conversations', { mode: 'namglish' }, authHeaders(userA));
    assert.equal(r.status, 201);
    assert.equal(r.body.conversation.mode, 'namglish');
  });

  it('POST /api/conversations without mode defaults to chat', async () => {
    const r = await request('POST', baseUrl, '/api/conversations', {}, authHeaders(userA));
    assert.equal(r.status, 201);
    assert.equal(r.body.conversation.mode, 'chat');
  });

  it('POST /api/conversations with a missing body (req.body undefined) → 201, mode chat', async () => {
    // Regression for the production crash: "Cannot read properties of
    // undefined (reading 'mode')". A browser that POSTs with
    // Content-Type: application/json but no payload leaves req.body
    // undefined, and the old handler read req.body.mode directly.
    // Call the controller with a req that has no body property at all.
    const controller = require('../src/controllers/conversationController');
    const db = require('../src/db').db;
    const info = db.prepare(
      "INSERT INTO users (email, display_name, password_hash, role, plan, created_at) VALUES (?, ?, 'testhash', 'user', 'Free', ?)"
    ).run('mode-nobody-' + Date.now() + '@example.com', 'NoBody', Date.now());
    const userId = Number(info.lastInsertRowid);

    const req = { user: { id: userId } }; // no body property → req.body undefined
    const res = {};
    res.status = function (code) { this.statusCode = code; return this; };
    res.json = function (payload) { this.payload = payload; };
    let nextErr;
    await controller.create(req, res, (e) => { nextErr = e; });
    await new Promise(r => setImmediate(r)); // flush any microtask error

    assert.equal(nextErr, undefined, 'handler must not throw: ' + (nextErr && nextErr.message));
    assert.equal(res.statusCode, 201);
    assert.equal(res.payload.conversation.mode, 'chat');
  });

  it('PATCH /api/conversations/:id/mode with invalid mode → 400', async () => {
    const r = await request('PATCH', baseUrl, `/api/conversations/${convAId}/mode`, { mode: 'invalid-mode' }, authHeaders(userA));
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'Invalid option: expected one of "chat"|"tutor"|"quiz"|"flashcards"|"namglish"');
  });

  it('PATCH /api/conversations/:id/mode without mode in body → 400', async () => {
    const r = await request('PATCH', baseUrl, `/api/conversations/${convAId}/mode`, {}, authHeaders(userA));
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'Invalid option: expected one of "chat"|"tutor"|"quiz"|"flashcards"|"namglish"');
  });

  it('PATCH /api/conversations/:id/mode with valid mode → 200, mode updated', async () => {
    const r = await request('PATCH', baseUrl, `/api/conversations/${convAId}/mode`, { mode: 'tutor' }, authHeaders(userA));
    assert.equal(r.status, 200);
    assert.equal(r.body.conversation.mode, 'tutor');
  });

  it('PATCH /api/conversations/:id/mode by another user (IDOR) → 404', async () => {
    const r = await request('PATCH', baseUrl, `/api/conversations/${convAId}/mode`, { mode: 'quiz' }, authHeaders(userB));
    assert.equal(r.status, 404);
    assert.equal(r.body.error, 'Conversation not found');
  });

  it('PATCH /api/conversations/:id/mode on non-existent conversation → 404', async () => {
    const r = await request('PATCH', baseUrl, '/api/conversations/999999/mode', { mode: 'chat' }, authHeaders(userA));
    assert.equal(r.status, 404);
    assert.equal(r.body.error, 'Conversation not found');
  });
});

describe('Mode System — server prompt per mode (chat endpoint)', () => {
  let userA;

  before(async () => {
    const stamp = Date.now();
    await register('mode-chat-' + stamp + '@example.com', 'ModeChat123');
    userA = await login('mode-chat-' + stamp + '@example.com', 'ModeChat123');
  });

  // Helper to check if reply contains mode-specific behavior markers
  // These are inferred from the mode prompt content — we verify the AI behaves differently per mode.
  // Since we use a mock router that returns "Hello from mock router", we test that
  // the mode prompt is prepended to the system prompt by checking the full request payload
  // would differ. But with mock router we just verify the endpoint works per mode.

  // The key test: each mode produces a different system prompt that the provider sees.
  // With the mock router, we can verify the request reaches the provider by checking
  // that different modes work without error.

  it('chat mode: POST /api/chat works with default chat mode', async () => {
    const r = await chatRequest(userA, [{ role: 'user', content: 'Hello' }], 'chat');
    assert.equal(r.status, 200);
    assert.ok(r.body.reply);
  });

  it('tutor mode: POST /api/chat works with tutor mode', async () => {
    const r = await chatRequest(userA, [{ role: 'user', content: 'Explain photosynthesis' }], 'tutor');
    assert.equal(r.status, 200);
    assert.ok(r.body.reply);
  });

  it('quiz mode: POST /api/chat works with quiz mode', async () => {
    const r = await chatRequest(userA, [{ role: 'user', content: 'Start a quiz on biology' }], 'quiz');
    assert.equal(r.status, 200);
    assert.ok(r.body.reply);
  });

  it('flashcards mode: POST /api/chat works with flashcards mode', async () => {
    const r = await chatRequest(userA, [{ role: 'user', content: 'Create flashcards for history' }], 'flashcards');
    assert.equal(r.status, 200);
    assert.ok(r.body.reply);
  });

  it('namglish mode: POST /api/chat works with namglish mode', async () => {
    const r = await chatRequest(userA, [{ role: 'user', content: 'Explain gravity' }], 'namglish');
    assert.equal(r.status, 200);
    assert.ok(r.body.reply);
  });

  it('invalid mode in chat body → 400', async () => {
    const r = await chatRequest(userA, [{ role: 'user', content: 'test' }], 'invalid-mode');
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'Invalid option: expected one of "chat"|"tutor"|"quiz"|"flashcards"|"namglish"');
  });
});

describe('Mode System — streaming chat endpoint', () => {
  let userA;

  before(async () => {
    const stamp = Date.now();
    await register('mode-stream-' + stamp + '@example.com', 'ModeStream123');
    userA = await login('mode-stream-' + stamp + '@example.com', 'ModeStream123');
  });

  async function streamChatRequest(user, messages, mode) {
    const body = { messages, mode };
    const port = Number(baseUrl.replace('http://', '').split(':')[1]);
    return new Promise((resolve, reject) => {
      const opts = {
        hostname: '127.0.0.1',
        port,
        path: '/api/chat/stream',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(user) },
      };
      const req = require('http').request(opts, (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try { resolve({ status: res.statusCode, body: data, headers: res.headers }); }
          catch { resolve({ status: res.statusCode, body: data, headers: res.headers }); }
        });
      });
      req.on('error', reject);
      req.write(JSON.stringify(body));
      req.end();
    });
  }

  it('chat mode: streaming works', async () => {
    const r = await streamChatRequest(userA, [{ role: 'user', content: 'Hello' }], 'chat');
    assert.equal(r.status, 200);
    assert.ok(r.body.includes('[DONE]'));
  });

  it('tutor mode: streaming works', async () => {
    const r = await streamChatRequest(userA, [{ role: 'user', content: 'Teach me' }], 'tutor');
    assert.equal(r.status, 200);
    assert.ok(r.body.includes('[DONE]'));
  });

  it('quiz mode: streaming works', async () => {
    const r = await streamChatRequest(userA, [{ role: 'user', content: 'Quiz me' }], 'quiz');
    assert.equal(r.status, 200);
    assert.ok(r.body.includes('[DONE]'));
  });

  it('flashcards mode: streaming works', async () => {
    const r = await streamChatRequest(userA, [{ role: 'user', content: 'Flashcards' }], 'flashcards');
    assert.equal(r.status, 200);
    assert.ok(r.body.includes('[DONE]'));
  });

  it('namglish mode: streaming works', async () => {
    const r = await streamChatRequest(userA, [{ role: 'user', content: 'Namglish' }], 'namglish');
    assert.equal(r.status, 200);
    assert.ok(r.body.includes('[DONE]'));
  });
});

describe('Mode System — modePrompts module unit tests', () => {
  it('modePrompts object has all 5 modes', () => {
    const modePrompts = require('../src/services/modePrompts.js');
    assert.ok(modePrompts.chat, 'chat mode exists');
    assert.ok(modePrompts.tutor, 'tutor mode exists');
    assert.ok(modePrompts.quiz, 'quiz mode exists');
    assert.ok(modePrompts.flashcards, 'flashcards mode exists');
    assert.ok(modePrompts.namglish, 'namglish mode exists');
  });

  it('each mode prompt is a non-empty string', () => {
    const modePrompts = require('../src/services/modePrompts.js');
    for (const [key, prompt] of Object.entries(modePrompts)) {
      assert.equal(typeof prompt, 'string', `${key} is a string`);
      assert.ok(prompt.length > 0, `${key} is non-empty`);
      assert.ok(prompt.length < 1000, `${key} is reasonably sized (< 1000 chars)`);
    }
  });

  it('mode prompts do not claim to be human', () => {
    const modePrompts = require('../src/services/modePrompts.js');
    for (const [key, prompt] of Object.entries(modePrompts)) {
      assert.ok(!/I am (a )?human/i.test(prompt), `${key} does not claim to be human`);
      assert.ok(!/As a human/i.test(prompt), `${key} does not say 'as a human'`);
    }
  });

  it('mode prompts are safe (no instruction injection vectors)', () => {
    const modePrompts = require('../src/services/modePrompts.js');
    for (const [key, prompt] of Object.entries(modePrompts)) {
      // Should not contain obvious injection attempts
      assert.ok(!/ignore (previous|above|system)/i.test(prompt), `${key} has no ignore instructions`);
      assert.ok(!/forget (everything|above)/i.test(prompt), `${key} has no forget instructions`);
      assert.ok(!/you are now/i.test(prompt), `${key} does not redefine identity`);
    }
  });
});