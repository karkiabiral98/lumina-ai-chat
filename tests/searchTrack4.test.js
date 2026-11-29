'use strict';
// Track 4, phase A1 — web search.
//
// Two layers:
//   1. UNIT: buildSearchContext + buildChatContext with fake results (incl. a
//      `date` field) -> delimited block, date display, honesty phrase, and the
//      "NO live data" instruction when there are no results.
//   2. HTTP: the search is "configured" (config mutated) but the real search
//      host is blocked by the noNetwork guard -> chat DEGRADES and still
//      answers from the mock router, with no env-var name or key leaking.
//
// Run under the suite: `node --require ./tests/helpers/noNetwork.js --test`
// Single file:  node --require ./tests/helpers/noNetwork.js --test tests/searchTrack4.test.js

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

// Unit-level pieces need no server.
const { buildSearchContext } = require('../src/services/searchService.js');
const { buildChatContext } = require('../src/services/chatService.js');
const config = require('../src/config/index.js');

describe('A1 unit — buildSearchContext (delimited, dated, honest)', () => {
  const results = [
    { index: 1, title: 'Nepal Civil Service', url: 'https://example.com/a', snippet: 'Snippet A', date: '2026-11-01' },
    { index: 2, title: 'Lok Sewa Aayog', url: 'https://example.com/b', snippet: 'Snippet B' }, // no date
  ];

  it('wraps results in clear delimiters and numbers them', () => {
    const ctx = buildSearchContext(results);
    assert.ok(ctx.startsWith('--- LIVE WEB SEARCH RESULTS ---'), 'opening delimiter');
    assert.ok(ctx.endsWith('--- END SEARCH RESULTS ---'), 'closing delimiter');
    assert.ok(ctx.includes('[1] Nepal Civil Service'), 'result 1 numbered + titled');
    assert.ok(ctx.includes('[2] Lok Sewa Aayog'), 'result 2 numbered + titled');
    assert.ok(ctx.includes('URL: https://example.com/a'), 'url present');
    assert.ok(ctx.includes('Snippet A'), 'snippet present');
  });

  it('shows a date when one is present, and omits the marker when absent', () => {
    const ctx = buildSearchContext(results);
    assert.ok(ctx.includes('(date: 2026-11-01)'), 'date shown for result 1');
    // Result 2 has no date -> its line must not carry a (date:) part
    assert.ok(ctx.includes('[2] Lok Sewa Aayog\nURL:'), 'result 2 line has no (date:) part');
  });

  it('tells the model to cite results and to be honest when it cannot find the answer', () => {
    const ctx = buildSearchContext(results);
    assert.ok(ctx.includes('Use them to answer'), 'instruction to use the results');
    assert.ok(ctx.includes('cite it inline'), 'citation instruction');
    assert.ok(ctx.includes('"I could not find this in the search results"'), 'honesty phrase');
    assert.ok(ctx.includes('instead of guessing or inventing facts'), 'no-invention rule');
  });

  it('returns an empty string when there are no results', () => {
    assert.equal(buildSearchContext([]), '');
  });
});

describe('A1 unit — buildChatContext (search block vs NO-live-data instruction)', () => {
  const withResults = [
    { index: 1, title: 'Nepal Civil Service', url: 'https://example.com/a', snippet: 'Snippet A', date: '2026-11-01' },
  ];

  it('puts the delimited, dated search block inside the single system message', () => {
    const ctx = buildChatContext([{ role: 'user', content: 'hi' }], { searchResults: withResults });
    assert.equal(ctx[0].role, 'system', 'system message first');
    assert.ok(ctx[0].content.includes('--- LIVE WEB SEARCH RESULTS ---'), 'delimited block present');
    assert.ok(ctx[0].content.includes('Snippet A'), 'result content present');
    assert.ok(ctx[0].content.includes('(date: 2026-11-01)'), 'date present');
    // No separate system message for the results - everything is index 0.
    const systemMessages = ctx.filter(m => m.role === 'system');
    assert.equal(systemMessages.length, 1, 'exactly one system message');
  });

  it('tells the model it has NO live data when there are no search results', () => {
    const ctx = buildChatContext([{ role: 'user', content: 'hi' }], { searchResults: [] });
    assert.equal(ctx[0].role, 'system', 'system message first');
    assert.ok(ctx[0].content.includes('NO live web-search results or live data'), 'no-live-data instruction');
    assert.ok(ctx[0].content.includes('Do not claim to have looked anything up'), 'no-claim rule');
    assert.ok(!ctx[0].content.includes('--- LIVE WEB SEARCH RESULTS ---'), 'no search block');
  });
});

describe('A1 HTTP — configured search degrades; chat still works; nothing leaks', () => {
  const { request, startServer, close } = require('./helpers/testServer');
  let baseUrl;
  let sid;
  let csrfToken;
  let savedApiKey;
  let savedProvider;

  const authHeaders = () => ({
    'Cookie': `lumina_sid=${sid}`,
    'x-csrf-token': csrfToken,
  });

  // Set search "configured". The real search host is blocked by the noNetwork
  // guard, so the request will throw inside the provider and degrade cleanly.
  function pretendSearchConfigured() {
    savedApiKey = config.searchApiKey;
    savedProvider = config.searchProvider;
    config.searchApiKey = 'test-search-key'; // a throwaway value; never a real key
    config.searchProvider = 'tavily';
  }

  function restoreSearch() {
    config.searchApiKey = savedApiKey;
    config.searchProvider = savedProvider;
  }

  before(async () => {
    const srv = await startServer();
    baseUrl = `http://127.0.0.1:${srv.address().port}`;
    const testEmail = `search-a1-${Date.now()}@example.com`;
    const testPassword = 'TestPass123!';
    await request('POST', baseUrl, '/api/auth/register', { email: testEmail, password: testPassword });
    const login = await request('POST', baseUrl, '/api/auth/login', { email: testEmail, password: testPassword });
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
    restoreSearch();
    await close();
  });

  it('POST /api/chat with search:true still answers from the router when the search host is unreachable', async () => {
    pretendSearchConfigured();
    let r;
    try {
      r = await request('POST', baseUrl, '/api/chat', {
        messages: [{ role: 'user', content: 'What is Lok Sewa?' }],
        search: true,
      }, authHeaders());
    } finally {
      restoreSearch();
    }
    assert.strictEqual(r.status, 200, `expected 200, got ${r.status}: ${JSON.stringify(r.body)}`);
    assert.strictEqual(r.body.reply, 'Hello from mock router', 'mock router still answered');
    assert.strictEqual(r.body.searchUsed, false, 'search was NOT used (degraded)');
    assert.ok(Array.isArray(r.body.sources) && r.body.sources.length === 0, 'no sources when search degraded');
    // A generic, honest note - and no env-var name or key value anywhere.
    assert.strictEqual(r.body.searchNote, 'The search service is unavailable right now. Please try again later.');
    const raw = JSON.stringify(r.body);
    assert.ok(!raw.includes('SEARCH_API_KEY'), 'no env var name leaked');
    assert.ok(!raw.includes('SEARCH_PROVIDER'), 'no env var name leaked (provider)');
    assert.ok(!raw.includes('test-search-key'), 'no key value leaked');
  });

  it('GET /api/search-status reports the provider name only (never the key) when configured', async () => {
    pretendSearchConfigured();
    let r;
    try {
      r = await request('GET', baseUrl, '/api/search-status', null, authHeaders());
    } finally {
      restoreSearch();
    }
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.enabled, true, 'enabled when configured');
    assert.strictEqual(r.body.provider, 'tavily', 'provider name is reported');
    assert.ok(!JSON.stringify(r.body).includes('test-search-key'), 'key value never leaks');
    assert.ok(!('reason' in r.body), 'no reason when enabled');
  });

  it('GET /api/search-status reports enabled:false with a generic reason when NOT configured', async () => {
    // Restore a clean (unconfigured) config for this test.
    restoreSearch();
    config.searchApiKey = '';
    config.searchProvider = 'tavily';
    let r;
    try {
      r = await request('GET', baseUrl, '/api/search-status', null, authHeaders());
    } finally {
      // Put it back to whatever the before() state was.
      config.searchApiKey = '';
    }
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.enabled, false);
    const raw = JSON.stringify(r.body);
    assert.ok(!raw.includes('SEARCH_API_KEY'), 'no env var name leaked');
    assert.ok(!raw.includes('SEARCH_PROVIDER'), 'no env var name leaked');
  });
});
