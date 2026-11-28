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

  it('filtering: only allowlisted router models appear (with labels from the allowlist)', async () => {
    const response = await request('GET', baseUrl, '/api/models');
    assert.strictEqual(response.status, 200);

    const models = response.body.models;
    const ids = models.map(m => m.id);
    // In the test environment the live router fetch fails, so the fallback
    // mock list is used — exactly the five allowlisted ids.
    assert.deepStrictEqual(ids, ['auto', 'gpt-oss-120b', 'gemini-flash', 'llama-3.3-70b', 'mistral-small-3.2-24b', 'glm-4.5-flash']);
    const byId = new Map(models.map(m => [m.id, m]));
    assert.strictEqual(byId.get('gpt-oss-120b').label, 'GPT-OSS-120B');
    assert.strictEqual(byId.get('auto').enabled, true);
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

  it('should return only Lumina Auto when allowlist file is missing', async () => {
    // Use the test server's isolated temp allowlist (ALLOWLIST_PATH env var)
    const allowlistPath = process.env.ALLOWLIST_PATH;
    assert.ok(allowlistPath, 'ALLOWLIST_PATH must be set by testServer');
    const backup = fs.readFileSync(allowlistPath, 'utf8');
    fs.renameSync(allowlistPath, allowlistPath + '.backup');

    try {
      const response = await request('GET', baseUrl, '/api/models');
      fs.renameSync(allowlistPath + '.backup', allowlistPath);

      assert.strictEqual(response.status, 200);
      const data = response.body; // Already parsed by request helper
      assert.strictEqual(data.models.length, 1, 'Should return only one model');
      assert.strictEqual(data.models[0].id, 'auto', 'Should return only Lumina Auto');
      assert.strictEqual(data.models[0].label, 'Lumina Auto');
    } catch (e) {
      fs.renameSync(allowlistPath + '.backup', allowlistPath);
      throw e;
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