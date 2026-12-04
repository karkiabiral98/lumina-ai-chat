'use strict';
// Reproduction test: production deployment with no router, AI_PROVIDER=gemini,
// a mock Gemini key and GEMINI_MODEL set. Invariant: every id returned by
// GET /api/models (including "auto", which must be first) is accepted by
// POST /api/chat with 200. No real network — the gemini provider is mocked
// and the app runs on a local loopback port.
//
// NOTE: env must be set BEFORE requiring testServer, because the app cold-
// loads config and the provider modules at require time (gemini.js reads
// GEMINI_MODEL/GEMINI_API_KEY at require time).

process.env.AI_PROVIDER = 'gemini';
process.env.GEMINI_API_KEY = 'mock-gemini-key';
process.env.GEMINI_MODEL = 'gemini-2.5-flash';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('http');

// testServer sets ROUTER_API_KEY at require time; the testServer helper app
// and request helper are exactly what we need. The router vars are deleted in
// before() so listModels/resolveProvider run in non-router mode.
const { app, request } = require('./helpers/testServer');
const providers = require('../src/providers/index.js');

const origGetProviderById = providers.getProviderById;

let server;
let baseUrl;
let sid;
let csrfToken;

before(async () => {
  // Force non-router mode for the app already loaded above.
  delete process.env.ROUTER_API_KEY;
  delete process.env.ROUTER_BASE_URL;
  delete process.env.ROUTER_MODEL;

  // Mock ONLY the gemini provider so no real HTTP call happens. The real
  // listModels() must still be used (the invariant is about its output).
  providers.getProviderById = async (id) => {
    if (id === 'gemini') {
      return {
        name: 'gemini',
        model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
        isConfigured: () => true,
        chat: async () => ({
          reply: 'Mock gemini response',
          reasoning: null,
          usage: { prompt_tokens: 5, total_tokens: 10 },
        }),
        stream: async () => ({
          reply: 'Mock gemini response',
          reasoning: null,
          usage: { prompt_tokens: 5, total_tokens: 10 },
        }),
      };
    }
    return origGetProviderById(id);
  };

  server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  // Auth: one session shared by the chat tests.
  const email = `norouter-${Date.now()}@example.com`;
  await request('POST', baseUrl, '/api/auth/register', { email, password: 'TestPass123!' });
  const login = await request('POST', baseUrl, '/api/auth/login', { email, password: 'TestPass123!' });
  assert.strictEqual(login.status, 200);
  const setCookie = Array.isArray(login.headers['set-cookie'])
    ? login.headers['set-cookie'].join('; ')
    : (login.headers['set-cookie'] || '');
  sid = setCookie.match(/lumina_sid=([^;]+)/)?.[1];
  assert.ok(sid, 'session cookie present');
  csrfToken = login.body.csrfToken;
  assert.ok(csrfToken, 'CSRF token present');
});

after(async () => {
  providers.getProviderById = origGetProviderById;
  await new Promise(r => server.close(r));
});

const authHeaders = () => ({
  'Cookie': `lumina_sid=${sid}`,
  'x-csrf-token': csrfToken,
});

describe('Non-router mode: gemini configured, no router vars', () => {
  it('GET /api/models lists "auto" first, then the configured gemini model', async () => {
    const r = await request('GET', baseUrl, '/api/models');
    assert.strictEqual(r.status, 200);
    const ids = r.body.models.map(m => m.id);
    assert.strictEqual(ids[0], 'auto', 'auto must be first');
    assert.ok(ids.includes('gemini-2.5-flash'),
      `configured GEMINI_MODEL missing from /api/models: ${JSON.stringify(ids)}`);
  });

  it('every id from /api/models is accepted by POST /api/chat with 200', async () => {
    const models = await request('GET', baseUrl, '/api/models');
    const ids = models.body.models.map(m => m.id);
    assert.ok(ids.length >= 2, 'expected auto + the configured model');
    for (const id of ids) {
      const r = await request('POST', baseUrl, '/api/chat',
        { messages: [{ role: 'user', content: 'hi' }], model: id },
        authHeaders());
      assert.strictEqual(r.status, 200,
        `model ${id} should be accepted with 200, got ${r.status}: ${JSON.stringify(r.body)}`);
      assert.ok(r.body.reply, `model ${id} should return a reply`);
    }
  });

  it('a model id NOT in the list still returns 400 "Model not allowed"', async () => {
    const r = await request('POST', baseUrl, '/api/chat',
      { messages: [{ role: 'user', content: 'hi' }], model: 'totally-made-up-model' },
      authHeaders());
    assert.strictEqual(r.status, 400);
    assert.ok(String(r.body.error).includes('Model not allowed'),
      `unlisted model must say "Model not allowed", got: ${JSON.stringify(r.body)}`);
  });
});
