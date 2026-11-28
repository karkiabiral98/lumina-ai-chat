'use strict';
// Phase-3 coverage for the H1 fix (allowlisted router ids resolve to the router
// provider and are sent upstream as their real id). Uses the shared testServer
// helper and a MOCKED router (no real network). A second provider (groq) is
// enabled so the "auto falls back and succeeds" case has somewhere to fall to.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Test env BEFORE any app module loads. GROQ_API_KEY is set so a second,
// enabled provider exists for the auto-fallback test.
process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';
process.env.SESSION_TTL_MS = '86400000';
process.env.ROUTER_BASE_URL = 'http://127.0.0.1:31415/v1';
process.env.ROUTER_API_KEY = 'test-router-key';
process.env.ROUTER_MODEL = 'auto';
process.env.GROQ_API_KEY = 'test-groq-key';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.RATE_LIMIT = '100';

const { request, startServer, close } = require('./helpers/testServer');

// Every id the app allows through the router, straight from the allowlist file.
const ALLOWLIST_PATH = path.join(__dirname, '..', 'config', 'models.allowlist.json');
const ALLOWLISTED = JSON.parse(fs.readFileSync(ALLOWLIST_PATH, 'utf8')).map(m => m.id);
assert.ok(ALLOWLISTED.length > 0, 'allowlist file must be non-empty');

let baseUrl, sid, csrfToken, originalFetch, posted = [];

const authHeaders = () => ({
  'Cookie': `lumina_sid=${sid}`,
  'x-csrf-token': csrfToken,
});

// Mock the router (and any provider) fetch: capture posted model ids, return a
// successful chat completion. Non-POST (e.g. /models) is ignored.
function mockSuccess() {
  originalFetch = global.fetch;
  posted = [];
  global.fetch = async (url, opts) => {
    if (opts && opts.method === 'POST') {
      const body = JSON.parse(opts.body || '{}');
      posted.push(body.model);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: `ok:${body.model}` } }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

// Mock: the router rejects a specific allowlisted id (as if that model were
// not in the router's live list) with a non-429 provider error.
function mockRouterMissing(missingId) {
  originalFetch = global.fetch;
  posted = [];
  global.fetch = async (url, opts) => {
    if (opts && opts.method === 'POST') {
      const body = JSON.parse(opts.body || '{}');
      posted.push(body.model);
      if (body.model === missingId) {
        return { ok: false, status: 404, json: async () => ({ error: { message: 'model not found' } }) };
      }
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

// Mock: the router (first provider) 429s; the fallback provider (groq) succeeds.
// The router now runs on localhost; key on localhost so it works regardless of
// the exact base URL the provider was built with.
function mockAutoFallback() {
  originalFetch = global.fetch;
  posted = [];
  global.fetch = async (url, opts) => {
    if (opts && opts.method === 'POST') {
      const body = JSON.parse(opts.body || '{}');
      posted.push(body.model);
      const host = new URL(String(url)).hostname;
      if (host === '127.0.0.1' || host === 'localhost') {
        return { ok: false, status: 429, json: async () => ({ error: { message: 'busy' } }) };
      }
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'fallback-ok' } }] }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

function restoreFetch() {
  if (originalFetch) { global.fetch = originalFetch; originalFetch = null; }
}

describe('Allowlisted router ids reach the router and succeed', () => {
  before(async () => {
    const srv = await startServer();
    baseUrl = `http://127.0.0.1:${srv.address().port}`;
    const email = `router-success-${Date.now()}@example.com`;
    const password = 'TestPass123!';
    await request('POST', baseUrl, '/api/auth/register', { email, password });
    const login = await request('POST', baseUrl, '/api/auth/login', { email, password });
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

  it('auto and every allowlisted id reach the router with the correct upstream id and return text', async () => {
    for (const id of ['auto', ...ALLOWLISTED]) {
      mockSuccess();
      const r = await request('POST', baseUrl, '/api/chat', {
        messages: [{ role: 'user', content: 'hi' }],
        model: id,
      }, authHeaders());
      assert.strictEqual(r.status, 200, `expected 200 for ${id}, got ${r.status}: ${JSON.stringify(r.body)}`);
      assert.ok(String(r.body.reply).length > 0, `reply text present for ${id}`);
      assert.deepEqual(posted, [id], `router must be called with the requested id ${id}, got ${JSON.stringify(posted)}`);
      restoreFetch();
    }
  });

  it('an allowlisted id the router does not have -> availability message, not "Unknown model."', async () => {
    const missing = ALLOWLISTED[0]; // e.g. gpt-oss-120b
    mockRouterMissing(missing);
    const r = await request('POST', baseUrl, '/api/chat', {
      messages: [{ role: 'user', content: 'hi' }],
      model: missing,
    }, authHeaders());
    assert.strictEqual(r.status, 503, `expected 503, got ${r.status}: ${JSON.stringify(r.body)}`);
    assert.strictEqual(r.body.error, 'This model is not available right now, try Lumina Auto');
    assert.ok(!String(r.body.error).includes('Unknown model'), 'must not say "Unknown model."');
    assert.deepEqual(posted, [missing], 'only the requested id may be posted');
    restoreFetch();
  });

  it('auto with a 429 on the first provider falls back and succeeds', async () => {
    mockAutoFallback();
    const r = await request('POST', baseUrl, '/api/chat', {
      messages: [{ role: 'user', content: 'hi' }],
      model: 'auto',
    }, authHeaders());
    assert.strictEqual(r.status, 200, `expected 200 via fallback, got ${r.status}: ${JSON.stringify(r.body)}`);
    assert.strictEqual(r.body.fallback, true, 'fallback flag must be true');
    assert.ok(String(r.body.reply).includes('fallback-ok'), 'reply must come from the fallback provider');
    restoreFetch();
  });
});