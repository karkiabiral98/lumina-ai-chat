'use strict';
/**
 * F5 — usage meter.
 *
 * Two groups:
 *  1. Server: GET /api/usage reuses the exact same rolling-24h counter the
 *     chat/stream routes gate on (usage_records + usageForUserSince). No
 *     second counting mechanism is introduced.
 *  2. UI (jsdom): the composer-foot meter shows/hides and disables send from
 *     the /api/usage payload. Loads the REAL public/script.js (f3 pattern)
 *     with fetch stubbed; no network.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { JSDOM } = require('jsdom');
const { request, startServer, close } = require('./helpers/testServer');
let liveDb = null;

function flushUsers() {
  if (!liveDb || typeof liveDb.prepare !== 'function') return;
  const stmts = [
    "DELETE FROM password_reset_tokens",
    "DELETE FROM audit_logs",
    "DELETE FROM usage_records",
    "DELETE FROM sessions",
    "DELETE FROM conversations",
    "DELETE FROM messages",
    "DELETE FROM attachments",
    "DELETE FROM users",
  ];
  for (const sql of stmts) {
    try { liveDb.prepare(sql).run(); } catch (_) { /* ignore */ }
  }
}

let baseUrl;
let tempDir;

before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-f5-'));
  const srv = await startServer(tempDir);
  baseUrl = `http://127.0.0.1:${srv.address().port}`;
  liveDb = require('../src/db').db;
});

after(async () => {
  await close();
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
});

// Mirror the d3Limits pattern: register + login, capture the session cookie.
async function registerAndGetSession(email) {
  const password = 'TestPass123!';
  const r = await request('POST', baseUrl, '/api/auth/register', { email, password });
  assert.strictEqual(r.status, 201, `register failed for ${email}`);
  const login = await request('POST', baseUrl, '/api/auth/login', { email, password });
  assert.strictEqual(login.status, 200, `login failed for ${email}`);
  const setCookie = Array.isArray(login.headers['set-cookie'])
    ? login.headers['set-cookie'].join('; ') : (login.headers['set-cookie'] || '');
  const sid = setCookie.match(/lumina_sid=([^;]+)/)?.[1];
  return { sid, csrfToken: login.body.csrfToken };
}

function reloadConfig() {
  delete require.cache[require.resolve('../src/config')];
  return require('../src/config');
}

const auth = (s) => ({ Cookie: `lumina_sid=${s.sid}`, 'x-csrf-token': s.csrfToken });

// ---- Group 1: server behaviour of GET /api/usage ----
describe('F5 GET /api/usage — server', () => {
  after(() => {
    // Leave the cap off for anything that reads config afterwards.
    delete process.env.DAILY_MESSAGE_LIMIT;
    reloadConfig();
  });

  it('unauthenticated request → 401', async () => {
    delete process.env.DAILY_MESSAGE_LIMIT;
    reloadConfig();
    const r = await request('GET', baseUrl, '/api/usage');
    assert.strictEqual(r.status, 401);
    assert.ok(r.body && r.body.error, 'must return a JSON error body');
  });

  it('unlimited (unset/Infinity) → limit is null, used is a number', async () => {
    process.env.DAILY_MESSAGE_LIMIT = 'Infinity';
    reloadConfig();
    flushUsers();
    const u = await registerAndGetSession('f5_unlimited_' + Date.now() + '@test.com');
    const r = await request('GET', baseUrl, '/api/usage', null, auth(u));
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.limit, null);
    assert.strictEqual(typeof r.body.used, 'number');
    // resetsAt must be null when below limit.
    assert.strictEqual(r.body.resetsAt, null);
  });

  it('limit "0" → treated as unlimited → limit null', async () => {
    process.env.DAILY_MESSAGE_LIMIT = '0';
    reloadConfig();
    flushUsers();
    const u = await registerAndGetSession('f5_zero_' + Date.now() + '@test.com');
    const r = await request('GET', baseUrl, '/api/usage', null, auth(u));
    assert.strictEqual(r.body.limit, null);
  });

  it('limited → used/limit correct after N sends (capped at the limit)', async () => {
    process.env.DAILY_MESSAGE_LIMIT = '2';
    reloadConfig();
    flushUsers();
    const u = await registerAndGetSession('f5_limited_' + Date.now() + '@test.com');
    const payload = { messages: [{ role: 'user', content: 'hello' }] };
    await request('POST', baseUrl, '/api/chat', payload, auth(u)); // 1
    await request('POST', baseUrl, '/api/chat', payload, auth(u)); // 2
    const third = await request('POST', baseUrl, '/api/chat', payload, auth(u)); // 429, no new row
    assert.strictEqual(third.status, 429, 'third send should hit the daily cap');
    const r = await request('GET', baseUrl, '/api/usage', null, auth(u));
    assert.strictEqual(r.body.limit, 2);
    assert.strictEqual(r.body.used, 2, 'used must count the two recorded sends, not the 429');
    // At the limit, resetsAt must be oldest-in-window + 24h.
    assert.ok(r.body.resetsAt !== null && !Number.isNaN(Date.parse(r.body.resetsAt)), 'resetsAt must be a valid ISO string at the limit');
  });

  it("user A's usage is independent of user B's", async () => {
    process.env.DAILY_MESSAGE_LIMIT = '3';
    reloadConfig();
    flushUsers();
    const a = await registerAndGetSession('f5_a_' + Date.now() + '@test.com');
    const b = await registerAndGetSession('f5_b_' + Date.now() + '@test.com');
    const payload = { messages: [{ role: 'user', content: 'x' }] };
    for (let i = 0; i < 3; i++) await request('POST', baseUrl, '/api/chat', payload, auth(a));
    await request('POST', baseUrl, '/api/chat', payload, auth(b));
    const ra = await request('GET', baseUrl, '/api/usage', null, auth(a));
    const rb = await request('GET', baseUrl, '/api/usage', null, auth(b));
    assert.strictEqual(ra.body.used, 3);
    assert.strictEqual(ra.body.limit, 3);
    assert.strictEqual(rb.body.used, 1);
    assert.strictEqual(rb.body.limit, 3, 'B sees the same limit but only their own count');
  });

  it('429 at the limit still works (existing behaviour unchanged)', async () => {
    process.env.DAILY_MESSAGE_LIMIT = '1';
    reloadConfig();
    flushUsers();
    const u = await registerAndGetSession('f5_429_' + Date.now() + '@test.com');
    const payload = { messages: [{ role: 'user', content: '1' }] };
    await request('POST', baseUrl, '/api/chat', payload, auth(u)); // consumes the one slot
    const r = await request('POST', baseUrl, '/api/chat', payload, auth(u));
    assert.strictEqual(r.status, 429);
    assert.ok(r.body.error && r.body.error.includes('Daily message limit'));
    const retryAfter = parseInt(r.headers['retry-after'], 10);
    assert.ok(!Number.isNaN(retryAfter) && retryAfter > 0 && retryAfter <= 86400,
      `Retry-After must be positive seconds ≤ 86400, got ${retryAfter}`);
  });

  // NEW: rolling-window tests with controlled timestamps.
  it('below the limit: resetsAt is null', async () => {
    process.env.DAILY_MESSAGE_LIMIT = '5';
    reloadConfig();
    flushUsers();
    const u = await registerAndGetSession('f5_below_' + Date.now() + '@test.com');
    const payload = { messages: [{ role: 'user', content: 'x' }] };
    await request('POST', baseUrl, '/api/chat', payload, auth(u)); // 1
    await request('POST', baseUrl, '/api/chat', payload, auth(u)); // 2
    const r = await request('GET', baseUrl, '/api/usage', null, auth(u));
    assert.strictEqual(r.body.used, 2);
    assert.strictEqual(r.body.limit, 5);
    assert.strictEqual(r.body.resetsAt, null, 'resetsAt must be null when below the limit');
  });

  it('at the limit: resetsAt = oldest in window + 24h', async () => {
    process.env.DAILY_MESSAGE_LIMIT = '2';
    reloadConfig();
    flushUsers();
    const u = await registerAndGetSession('f5_oldest_' + Date.now() + '@test.com');
    const payload = { messages: [{ role: 'user', content: 'x' }] };
    await request('POST', baseUrl, '/api/chat', payload, auth(u));
    await request('POST', baseUrl, '/api/chat', payload, auth(u));
    const r = await request('GET', baseUrl, '/api/usage', null, auth(u));
    assert.strictEqual(r.body.used, 2);
    assert.ok(r.body.resetsAt !== null);
    const resetsAt = Date.parse(r.body.resetsAt);
    const now = Date.now();
    // Should be roughly now + (time until oldest record ages out) ≤ now + 24h
    // With two rapid sends, oldest is ~now, so resetsAt ≈ now + 24h.
    assert.ok(resetsAt > now && resetsAt <= now + 25 * 60 * 60 * 1000);
  });

  it('Retry-After matches resetsAt within 1s (consistent computation)', async () => {
    process.env.DAILY_MESSAGE_LIMIT = '1';
    reloadConfig();
    flushUsers();
    const u = await registerAndGetSession('f5_retryafter_' + Date.now() + '@test.com');
    const payload = { messages: [{ role: 'user', content: 'x' }] };
    await request('POST', baseUrl, '/api/chat', payload, auth(u)); // 1
    const r429 = await request('POST', baseUrl, '/api/chat', payload, auth(u)); // 429
    const retryAfter = parseInt(r429.headers['retry-after'], 10);
    const rUsage = await request('GET', baseUrl, '/api/usage', null, auth(u));
    const resetsAt = Date.parse(rUsage.body.resetsAt);
    const expectedRetryAfter = Math.max(0, Math.ceil((resetsAt - Date.now()) / 1000));
    assert.ok(Math.abs(retryAfter - expectedRetryAfter) <= 1,
      `Retry-After (${retryAfter}) must match resetsAt-derived (${expectedRetryAfter}) within 1s`);
  });
});

// ---- Group 2: jsdom UI behaviour of the composer-foot meter ----
const scriptContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'script.js'), 'utf8');
const markedContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'vendor', 'marked.min.js'), 'utf8');
const purifyContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'vendor', 'purify.min.js'), 'utf8');

// Seed consent, stub fetch. window.__usageResponse drives the /api/usage body.
const setupContent = `
  try { localStorage.setItem('ai-chat-cookie-consent', JSON.stringify({ functional: true })); } catch (e) {}
  window.__usageResponse = null;
  window.fetch = async function (url) {
    if (String(url).includes('/api/usage')) {
      const r = window.__usageResponse;
      if (r) return { ok: r.ok !== false, status: r.status || 200, json: async () => r.body };
      return { ok: true, status: 200, json: async () => ({ used: 0, limit: null, resetsAt: null }) };
    }
    if (String(url).includes('/api/models')) {
      return { ok: true, status: 200, json: async () => ({ models: [ { id: 'auto', label: 'Lumina Auto', enabled: true } ] }) };
    }
    if (String(url).includes('/api/auth/me')) {
      return { ok: false, status: 404, json: async () => ({}) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
`;

// Minimal DOM: the F3 set plus the new meter element.
const stubHtml = `
  <!DOCTYPE html>
  <html>
  <head><meta charset="utf-8"></head>
  <body>
    <div id="app">
      <aside class="sidebar" id="sidebar">
        <ul id="conversation-list"></ul>
        <button id="sidebar-new-chat"></button>
        <input id="search-conversations" />
        <button id="toggle-sidebar"></button>
        <button id="close-sidebar"></button>
        <button id="settings-btn"></button>
        <div id="sidebar-display-name"></div>
        <div id="sidebar-plan"></div>
        <div id="sidebar-avatar"></div>
        <button id="sidebar-logout"></button>
      </aside>
      <main>
        <header class="header">
          <select class="model-select" id="model-select"><option value="">Model</option></select>
          <select id="theme-select"><option value="light">Light</option></select>
          <button class="new-chat-btn" id="new-chat">New</button>
          <button id="theme-toggle" type="button"></button>
          <button id="search-toggle"></button>
          <span id="search-hint"></span>
        </header>
        <div id="chat" class="chat" style="height: 300px; overflow: auto;"></div>
        <form id="form" class="input-area">
          <div class="composer">
            <textarea id="input"></textarea>
            <button id="send" type="submit"></button>
            <button id="stop-btn" type="button"></button>
            <input type="file" id="attach-input" />
            <button id="attach-btn" type="button"></button>
            <div id="attachment-chips"></div>
            <span id="attach-hint"></span>
          </div>
          <p id="usage-meter" class="usage-meter" role="status" aria-live="polite" hidden></p>
          <p class="composer-hint"><span id="search-hint" class="search-hint" hidden></span><span id="attach-hint" class="attach-hint" hidden></span>Lumina can make mistakes.</p>
        </form>
        <button id="scroll-bottom" type="button"></button>
        <div id="progress-bar"></div>
        <div id="toast"></div>
        <div id="backdrop"></div>
        <div id="empty-state"></div>
      </main>
    </div>
    <button id="rename-save"></button>
    <button id="confirm-delete"></button>
    <input id="rename-input" />
    <input id="enter-to-send" type="checkbox" checked />
    <button id="clear-history"></button>
    <div id="cookie-banner"></div>
    <input id="cookie-functional" type="checkbox" checked />
    <input id="cookie-analytics" type="checkbox" />
    <input id="cookie-marketing" type="checkbox" />
    <button id="cookie-accept"></button>
    <button id="cookie-reject"></button>
    <button id="cookie-customize"></button>
    <button id="cookie-save"></button>
    <button id="cookie-settings-open"></button>
    <button id="cookie-settings-from-settings"></button>
    <div id="account-message"></div>
    <form id="password-form"></form>
    <form id="profile-form"></form>
    <input id="profile-display-name" />
    <div id="delete-account-modal" hidden></div>
    <form id="delete-account-form"></form>
    <div id="delete-account-message"></div>
    <button id="logout-btn"></button>
    <button id="delete-account-btn"></button>
    <input id="delete-account-password" />
    <input id="current-password" />
    <input id="new-password" />
    <script>${setupContent}</script>
    <script>${markedContent}</script>
    <script>${purifyContent}</script>
    <script>${scriptContent}</script>
  </body>
  </html>
`;

function loadPage() {
  const window = new JSDOM(stubHtml, {
    url: 'http://localhost/',
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
  }).window;
  return new Promise((resolve) => {
    if (window.document.readyState === 'complete') resolve(window);
    else window.addEventListener('load', () => resolve(window));
  });
}

describe('F5 usage meter — jsdom UI', () => {
  let window;
  let meter;
  let sendBtn;

  before(async () => {
    window = await loadPage();
    meter = window.document.getElementById('usage-meter');
    sendBtn = window.document.getElementById('send');
  });

  after(() => { if (window) window.close(); });

  it('hidden and send enabled when limit is null (unlimited)', async () => {
    window.__usageResponse = {
      ok: true,
      body: { used: 4, limit: null, resetsAt: null },
    };
    await window.refreshUsageMeter();
    assert.strictEqual(meter.hidden, true, 'meter must be hidden when unlimited');
    assert.strictEqual(meter.textContent, '', 'no text when unlimited');
    assert.strictEqual(sendBtn.disabled, false, 'send must stay enabled when unlimited');
  });

  it('shown with "used / limit messages in the last 24 hours" when a cap is set', async () => {
    window.__usageResponse = {
      ok: true,
      body: { used: 5, limit: 20, resetsAt: null },
    };
    await window.refreshUsageMeter();
    assert.strictEqual(meter.hidden, false, 'meter must be visible when capped');
    assert.strictEqual(meter.textContent, '5 / 20 messages in the last 24 hours');
    assert.strictEqual(sendBtn.disabled, false, 'send enabled below the limit');
  });

  it('at the limit: meter warns "Try again at" and send is disabled', async () => {
    const future = new Date(Date.now() + 86400000).toISOString();
    window.__usageResponse = {
      ok: true,
      body: { used: 20, limit: 20, resetsAt: future },
    };
    await window.refreshUsageMeter();
    assert.strictEqual(meter.hidden, false);
    assert.ok(meter.textContent.includes('Daily limit reached'), 'friendly limit message shown');
    assert.ok(meter.textContent.includes('Try again at'), 'wording changed to "Try again at"');
    assert.strictEqual(sendBtn.disabled, true, 'send must be disabled at the limit');
  });

  it('429 Retry-After path also blocks send and shows "Try again at" local time', () => {
    window.__usageResponse = null;
    window.setUsageBlockedFromRetryAfter(3600);
    assert.strictEqual(sendBtn.disabled, true, 'send disabled on the 429 fallback');
    assert.ok(meter.textContent.includes('Daily limit reached'), 'blocked message visible');
    assert.ok(meter.textContent.includes('Try again at'), 'fallback uses "Try again at" wording');
  });
});
