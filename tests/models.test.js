'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { app, request, startServer, close } = require('./helpers/testServer');

// SETUP: app and in-memory DB are already configured in testServer.js

let baseUrl;

before(async () => {
  const srv = await startServer();
  const port = srv.address().port;
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  await close();
});

describe('GET /api/models', () => {
  it('should return Lumina Auto first', async () => {
    const response = await request('GET', baseUrl, '/api/models');
    assert.strictEqual(response.status, 200);

    const data = response.body; // Already parsed by request helper
    assert.strictEqual(data.models.length > 0, true);

    const firstModel = data.models[0];
    assert.strictEqual(firstModel.id, 'auto');
    assert.strictEqual(firstModel.label, 'Lumina Auto');
    assert.strictEqual(firstModel.enabled, true);
  });

  it('returns catalog models plus allowlisted router models (catalog + extra router entries)', async () => {
    const response = await request('GET', baseUrl, '/api/models');
    assert.strictEqual(response.status, 200);

    const models = response.body.models;
    const ids = models.map(m => m.id);
    // D2: uses provider catalog (not live router fetch). Catalog has 6 entries
    // (auto + 5 static), allowlist adds 5 router-specific ids, none overlap
    // except auto which is already at index 0. Total = 6 catalog + 5 router = 11.
    assert.ok(ids[0] === 'auto', 'Lumina Auto must be first');
    assert.ok(ids.includes('openai/gpt-oss-120b'), 'catalog groq model present');
    assert.ok(ids.includes('openrouter/free'), 'catalog openrouter model present');
    assert.ok(ids.includes('gemini-2.0-flash'), 'catalog gemini model present');
    assert.ok(ids.includes('gpt-oss-120b'), 'allowlisted router model present');
    assert.ok(ids.includes('gemini-flash'), 'allowlisted router model present');
    assert.ok(ids.includes('llama-3.3-70b'), 'allowlisted router model present');
    assert.ok(ids.includes('mistral-small-3.2-24b'), 'allowlisted router model present');
    assert.ok(ids.includes('glm-4.5-flash'), 'allowlisted router model present');
    const byId = new Map(models.map(m => [m.id, m]));
    assert.strictEqual(byId.get('openai/gpt-oss-120b').label, 'GPT-OSS 120B (Groq)');
    assert.strictEqual(byId.get('auto').enabled, true);
  });

  it('router mode (ROUTER_BASE_URL + ROUTER_API_KEY set) returns the full 11-entry list, auto first', async () => {
    // testServer sets ROUTER_API_KEY at require-time and startMockRouter sets
    // ROUTER_BASE_URL on startServer(); this is the router-mode code path.
    assert.ok(process.env.ROUTER_API_KEY, 'ROUTER_API_KEY must be set in router mode');
    assert.ok(process.env.ROUTER_BASE_URL, 'ROUTER_BASE_URL must be set in router mode');

    const response = await request('GET', baseUrl, '/api/models');
    assert.strictEqual(response.status, 200);
    const ids = response.body.models.map(m => m.id);
    assert.deepEqual(ids, [
      'auto',
      'openai/gpt-oss-120b',
      'openrouter/free',
      'openrouter/auto',
      'gemini-2.0-flash',
      'gemini-2.5-flash',
      'gpt-oss-120b',
      'gemini-flash',
      'llama-3.3-70b',
      'mistral-small-3.2-24b',
      'glm-4.5-flash'
    ], 'router-mode model list must be unchanged from before');
  });

  it('should filter out blocked model names', async () => {
    const response = await request('GET', baseUrl, '/api/models');
    assert.strictEqual(response.status, 200);

    const data = response.body; // Already parsed by request helper
    const models = data.models;
    const modelIds = models.map(m => m.id);
    const modelLabels = models.map(m => m.label || '');
    const blocked = ['claude', 'opus', 'sonnet', 'haiku', 'uncensored', 'unmoderated', 'guard', 'embed', 'rp', 'nymphaea', 'fusion'];

    for (const b of blocked) {
      const foundId = modelIds.find(id => id.toLowerCase().includes(b));
      const foundLabel = modelLabels.find(label => label.toLowerCase().includes(b));
      assert.strictEqual(foundId, undefined, `Blocked pattern ${b} found in model IDs`);
      assert.strictEqual(foundLabel, undefined, `Blocked pattern ${b} found in model labels`);
    }
  });

  it('should reject chat request with non-allowlisted model', async () => {
    const chatPayload = {
      messages: [{ role: 'user', content: 'test' }],
      model: 'nonexistent-model'
    };

    // Auth is required for chat - register and login to get valid session
    const testEmail = `model-test-${Date.now()}@example.com`;
    const testPassword = 'TestPass123!';

    await request('POST', baseUrl, '/api/auth/register', { email: testEmail, password: testPassword });
    const login = await request('POST', baseUrl, '/api/auth/login', { email: testEmail, password: testPassword });
    assert.strictEqual(login.status, 200);

    // Extract both session cookie and CSRF token from login response
    const setCookie = Array.isArray(login.headers['set-cookie']) ? login.headers['set-cookie'].join('; ') : (login.headers['set-cookie'] || '');
    const sid = setCookie.match(/lumina_sid=([^;]+)/)?.[1];
    assert.ok(sid, 'session cookie present');

    // Extract CSRF token from login response body
    const csrfToken = login.body.csrfToken;
    assert.ok(csrfToken, 'CSRF token present');

    // Expect 400 because of "nonexistent-model" not in allowlist
    const response = await request('POST', baseUrl, '/api/chat', chatPayload, {
      'Cookie': `lumina_sid=${sid}`,
      'x-csrf-token': csrfToken
    });
    assert.strictEqual(response.status, 400);

    const error = response.body.error; // Already parsed by request helper
    assert.ok(error.includes('Model not allowed'), 'Expected error message about model not allowed');
  });

  it('should return catalog models even when allowlist file is missing', async () => {
    // Use the test server's isolated temp allowlist (ALLOWLIST_PATH env var)
    const allowlistPath = process.env.ALLOWLIST_PATH;
    assert.ok(allowlistPath, 'ALLOWLIST_PATH must be set by testServer');
    // Check if backup already exists (from a prior interrupted test)
    const backupPath = allowlistPath + '.backup';
    if (fs.existsSync(backupPath)) {
      fs.renameSync(backupPath, allowlistPath);
    }
    const backup = fs.readFileSync(allowlistPath, 'utf8');
    fs.renameSync(allowlistPath, backupPath);

    try {
      const response = await request('GET', baseUrl, '/api/models');

      assert.strictEqual(response.status, 200);
      const data = response.body; // Already parsed by request helper
      // D2: With provider catalog, we get Lumina Auto + static catalog models
      // even without allowlist. At minimum auto and one catalog entry should appear.
      assert.ok(data.models.length >= 2, 'Should return at least auto + one catalog model');
      assert.strictEqual(data.models[0].id, 'auto', 'First model should be Lumina Auto');
      assert.strictEqual(data.models[0].label, 'Lumina Auto');
    } finally {
      // Always restore: rename backup back only if it still exists
      if (fs.existsSync(backupPath)) {
        try { fs.renameSync(backupPath, allowlistPath); } catch (_) {}
      }
    }
  });
});

describe('POST /api/chat model resolution', () => {
  let sid;
  let csrfToken;

  before(async () => {
    // Register and login once for all model resolution tests
    const testEmail = `model-resolve-${Date.now()}@example.com`;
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

  const authHeaders = () => ({
    'Cookie': `lumina_sid=${sid}`,
    'x-csrf-token': csrfToken
  });

  it('should accept missing model field (resolves to auto)', async () => {
    const chatPayload = {
      messages: [{ role: 'user', content: 'test' }]
      // No model field
    };

    const response = await request('POST', baseUrl, '/api/chat', chatPayload, authHeaders());
    // Should not be 400 (Model not allowed) — may be 503 if provider not configured, but that's fine
    assert.notStrictEqual(response.status, 400, 'Missing model should not return 400');
    assert.ok(!response.body?.error?.includes('Model not allowed'), 'Should not complain about model not allowed');
  });

  it('should accept model "default" (resolves to auto)', async () => {
    const chatPayload = {
      messages: [{ role: 'user', content: 'test' }],
      model: 'default'
    };

    const response = await request('POST', baseUrl, '/api/chat', chatPayload, authHeaders());
    assert.notStrictEqual(response.status, 400, 'Model "default" should not return 400');
    assert.ok(!response.body?.error?.includes('Model not allowed'), 'Should not complain about model not allowed');
  });

  it('should accept model "auto"', async () => {
    const chatPayload = {
      messages: [{ role: 'user', content: 'test' }],
      model: 'auto'
    };

    const response = await request('POST', baseUrl, '/api/chat', chatPayload, authHeaders());
    assert.notStrictEqual(response.status, 400, 'Model "auto" should not return 400');
    assert.ok(!response.body?.error?.includes('Model not allowed'), 'Should not complain about model not allowed');
  });

  it('should reject invalid model not in allowlist', async () => {
    const chatPayload = {
      messages: [{ role: 'user', content: 'test' }],
      model: 'nonexistent-model'
    };

    const response = await request('POST', baseUrl, '/api/chat', chatPayload, authHeaders());
    assert.strictEqual(response.status, 400, 'Invalid model should return 400');
    assert.ok(response.body?.error?.includes('Model not allowed'), 'Should complain about model not allowed');
  });
});