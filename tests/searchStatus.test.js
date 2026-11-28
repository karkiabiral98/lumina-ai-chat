'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const { startServer, close, request } = require('./helpers/testServer.js');

describe('GET /api/search-status (no search configured)', () => {
  let baseUrl;
  before(async () => {
    const server = await startServer();
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => { await close(); });

  it('returns enabled: false without leaking env var names', async () => {
    const { status, body } = await request('GET', baseUrl, '/api/search-status');
    assert.strictEqual(status, 200, 'status 200');
    assert.strictEqual(body.enabled, false, 'enabled is false');
    // Must NOT contain the env var name or "not configured on this server"
    const bodyStr = JSON.stringify(body);
    assert.ok(!bodyStr.includes('SEARCH_API_KEY'), 'must not leak SEARCH_API_KEY');
    assert.ok(!bodyStr.includes('not configured on this server'), 'must not leak "not configured on this server"');
  });
});