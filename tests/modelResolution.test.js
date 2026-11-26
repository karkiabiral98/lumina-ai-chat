'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

// Test env BEFORE any app module loads (dotenv must not run in tests).
process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';
process.env.SESSION_TTL_MS = '86400000';
process.env.ROUTER_BASE_URL = 'http://127.0.0.1:31415/v1';
process.env.ROUTER_API_KEY = 'test-router-key';
process.env.ROUTER_MODEL = 'auto';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.RATE_LIMIT = '100';

const { resolveProvider, getFallbackChain } = require('../src/services/chatService.js');
const providers = require('../src/providers/index.js');
const { request, startServer, close } = require('./helpers/testServer');

describe('Model resolution for allowlisted router ids', () => {
  it('resolveProvider knows allowlisted router ids (gemini-flash)', async () => {
    const { provider, model, entry, unknownModel } = await resolveProvider('gemini-flash');
    assert.equal(unknownModel, undefined, 'must not be flagged unknown');
    assert.ok(entry, 'entry present');
    assert.equal(entry.provider, 'router', 'routes to the router provider');
    assert.equal(model, 'gemini-flash', 'keeps the requested model id');
    assert.equal(provider.name, 'router');
  });

  it('listModels includes allowlisted router ids with provider router', async () => {
    const models = await providers.listModels();
    const ids = models.map(m => m.id);
    for (const id of ['gpt-oss-120b', 'gemini-flash', 'llama-3.3-70b', 'mistral-small-3.2-24b', 'glm-4.5-flash']) {
      assert.ok(ids.includes(id), `listModels missing ${id}`);
      const m = models.find(x => x.id === id);
      assert.equal(m.provider, 'router');
      assert.equal(m.enabled, true, 'router is configured in test env');
    }
  });

  it('getFallbackChain for an explicit model contains ONLY the requested model', async () => {
    const chain = await getFallbackChain('gemini-flash');
    assert.equal(chain.length, 1, 'no silent fallback for explicitly chosen models');
    assert.equal(chain[0].provider.name, 'router');
    assert.equal(chain[0].model, 'gemini-flash');
  });

  it('getFallbackChain for auto still walks the catalog (existing behavior)', async () => {
    const chain = await getFallbackChain('auto');
    assert.ok(chain.length >= 1);
    assert.equal(chain[0].provider.name, 'router');
    assert.equal(chain[0].model, 'auto');
  });
});

describe('POST /api/chat + /api/chat/stream with an explicit router model', () => {
  let baseUrl;
  let sid;
  let csrfToken;
  let originalFetch;
  let postedModels = [];

  const authHeaders = () => ({
    'Cookie': `lumina_sid=${sid}`,
    'x-csrf-token': csrfToken,
  });

  // Mock the router's completions endpoint: capture which model ids were
  // POSTed and answer with a fixed HTTP status (429 / 502 / 401).
  function mockRouterStatus(status) {
    originalFetch = global.fetch;
    postedModels = [];
    global.fetch = async (url, opts) => {
      if (opts && opts.method === 'POST') {
        const body = JSON.parse(opts.body || '{}');
        postedModels.push(body.model);
        return {
          ok: status < 400,
          status,
          json: async () => ({ error: { message: 'upstream provider error' } }),
        };
      }
      // Anything else (GET /models etc.): pretend it failed so the
      // controller uses its fallback model list.
      return { ok: false, status: 404, json: async () => ({}) };
    };
  }

  function restoreFetch() {
    if (originalFetch) {
      global.fetch = originalFetch;
      originalFetch = null;
    }
  }

  before(async () => {
    const srv = await startServer();
    baseUrl = `http://127.0.0.1:${srv.address().port}`;

    const testEmail = `explicit-model-${Date.now()}@example.com`;
    const testPassword = 'TestPass123!';
    await request('POST', baseUrl, '/api/auth/register', { email: testEmail, password: testPassword });
    const login = await request('POST', baseUrl, '/api/auth/login', { email: testEmail, password: testPassword });
    assert.strictEqual(login.status, 200);
    const setCookie = Array.isArray(login.headers['set-cookie']) ? login.headers['set-cookie'].join('; ') : (login.headers['set-cookie'] || '');
    sid = setCookie.match(/lumina_sid=([^;]+)/)?.[1];
    assert.ok(sid, 'session cookie present');
    csrfToken = login.body.csrfToken;
    assert.ok(csrfToken, 'CSRF token present');
  });

  after(async () => {
    restoreFetch();
    await close();
  });

  it('429 from the router -> 429 "This model is busy...", never a different model', async () => {
    mockRouterStatus(429);
    const r = await request('POST', baseUrl, '/api/chat', {
      messages: [{ role: 'user', content: 'hi' }],
      model: 'gemini-flash',
    }, authHeaders());
    assert.strictEqual(r.status, 429, `expected 429, got ${r.status}: ${JSON.stringify(r.body)}`);
    assert.strictEqual(r.body.error, 'This model is busy, try again in a minute or use Lumina Auto');
    assert.deepEqual(postedModels, ['gemini-flash'], 'must not silently try another model');
    restoreFetch();
  });

  it('502 from the router -> 503 "This model is not available right now..."', async () => {
    mockRouterStatus(502);
    const r = await request('POST', baseUrl, '/api/chat', {
      messages: [{ role: 'user', content: 'hi' }],
      model: 'gemini-flash',
    }, authHeaders());
    assert.strictEqual(r.status, 503, `expected 503, got ${r.status}: ${JSON.stringify(r.body)}`);
    assert.strictEqual(r.body.error, 'This model is not available right now, try Lumina Auto');
    assert.deepEqual(postedModels, ['gemini-flash']);
    restoreFetch();
  });

  it('streaming: explicit model failure carries the clear SSE error', async () => {
    mockRouterStatus(502);
    const r = await request('POST', baseUrl, '/api/chat/stream', {
      messages: [{ role: 'user', content: 'hi' }],
      model: 'gemini-flash',
    }, authHeaders());
    assert.strictEqual(r.status, 200, 'SSE stream starts (headers sent) before the error');
    const events = String(r.body)
      .split('\n')
      .filter(line => line.startsWith('data: '))
      .map(line => {
        try {
          return JSON.parse(line.slice(6));
        } catch {
          return null; // skip non-JSON lines like [DONE]
        }
      })
      .filter(e => e !== null);
    const errorEvent = events.find(e => e.error);
    assert.ok(errorEvent, 'an SSE error event must be present');
    assert.strictEqual(errorEvent.error, 'This model is not available right now, try Lumina Auto');
    assert.deepEqual(postedModels, ['gemini-flash']);
    restoreFetch();
  });

  it('non-allowlisted model still gets 400 "Model not allowed"', async () => {
    mockRouterStatus(502);
    const r = await request('POST', baseUrl, '/api/chat', {
      messages: [{ role: 'user', content: 'hi' }],
      model: 'totally-bogus-model',
    }, authHeaders());
    assert.strictEqual(r.status, 400);
    assert.ok(String(r.body.error).includes('Model not allowed'));
    restoreFetch();
  });

  it('auto keeps its generic failure handling (no explicit-model wording)', async () => {
    mockRouterStatus(429);
    const r = await request('POST', baseUrl, '/api/chat', {
      messages: [{ role: 'user', content: 'hi' }],
      model: 'auto',
    }, authHeaders());
    assert.notStrictEqual(r.status, 400, 'auto must not be rejected as an unknown model');
    assert.ok(!String(r.body.error || '').includes('use Lumina Auto'), 'auto failure must not point at Lumina Auto');
    restoreFetch();
  });
});
