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

    const models = response.body; // Already parsed by request helper
    assert.strictEqual(models.length > 0, true);

    const firstModel = models[0];
    assert.strictEqual(firstModel.id, 'auto');
    assert.strictEqual(firstModel.display_name, 'Lumina Auto');
  });

  it('should filter out blocked model names', async () => {
    const response = await request('GET', baseUrl, '/api/models');
    assert.strictEqual(response.status, 200);

    const models = response.body; // Already parsed by request helper
    const modelIds = models.map(m => m.id);
    const modelNames = models.map(m => m.display_name || '');
    const blocked = ['claude', 'opus', 'sonnet', 'haiku', 'uncensored', 'unmoderated', 'guard', 'embed', 'rp', 'nymphaea', 'fusion'];

    for (const b of blocked) {
      const foundId = modelIds.find(id => id.toLowerCase().includes(b));
      const foundName = modelNames.find(name => name.toLowerCase().includes(b));
      assert.strictEqual(foundId, undefined, `Blocked pattern ${b} found in model IDs`);
      assert.strictEqual(foundName, undefined, `Blocked pattern ${b} found in model names`);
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
    // Path is relative to project root (where tests run from)
    const allowlistPath = path.join(__dirname, '..', 'config', 'models.allowlist.json');
    const backup = fs.readFileSync(allowlistPath, 'utf8');
    fs.renameSync(allowlistPath, allowlistPath + '.backup');

    try {
      const response = await request('GET', baseUrl, '/api/models');
      fs.renameSync(allowlistPath + '.backup', allowlistPath);

      assert.strictEqual(response.status, 200);
      const models = response.body; // Already parsed by request helper
      assert.strictEqual(models.length, 1, 'Should return only one model');
      assert.strictEqual(models[0].id, 'auto', 'Should return only Lumina Auto');
    } catch (e) {
      fs.renameSync(allowlistPath + '.backup', allowlistPath);
      throw e;
    }
  });
});