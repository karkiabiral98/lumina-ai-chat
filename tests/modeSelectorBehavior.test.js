'use strict';
/**
 * Mode selector behavior tests (jsdom).
 *
 * Tests the interactive behavior of the mode selector in public/script.js:
 *   - selecting a mode on an open conversation PATCHes /mode with CSRF
 *   - a PATCH failure reverts the select and shows a notice
 *   - a PATCH success updates currentConv.mode
 *   - with no open conversation the select does NOT PATCH; it remembers the
 *     mode and the next create (POST /api/conversations) carries it
 *   - the first streamed message of a chat carries the conversation's mode
 *   - the select is disabled while a reply streams and re-enabled when it
 *     ends or is stopped (success and error paths share the same finally)
 *
 * We load the REAL public/script.js into jsdom (same pattern as
 * tests/modeSelectorDisplay.test.js) and call the helpers directly. No real
 * network: window.fetch is fully stubbed. Each test gets a fresh window so
 * initModeSelect never attaches a second change handler on the same page.
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const scriptContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'script.js'), 'utf8');
const markedContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'vendor', 'marked.min.js'), 'utf8');
const purifyContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'vendor', 'purify.min.js'), 'utf8');

// Seeds cookie consent and a controllable, recording fetch stub before the
// app script runs. window.__fetchCalls records every call; window.__fetchImpl
// (installed per test) produces the responses.
// NOTE: the jsdom realm has no TextDecoder, so it is installed on the window
// from the Node realm in loadPage() below (a bare `TextDecoder` reference
// inside this script would throw and abort the rest of the setup).
const setupContent = `
  try { localStorage.setItem('ai-chat-cookie-consent', JSON.stringify({ functional: true })); } catch (e) {}
  window.__fetchCalls = [];
  window.Element.prototype.scrollTo = window.Element.prototype.scrollTo || function () {};
  window.Element.prototype.scroll = window.Element.prototype.scroll || function () {};
  window.__fetchImpl = async function (url, options = {}) {
    const u = String(url);
    if (u.includes('/api/models')) {
      return { ok: true, status: 200, json: async () => ({ models: [
        { id: 'auto', label: 'Lumina Auto', enabled: true }
      ] }) };
    }
    if (u.includes('/api/auth/me')) {
      return { ok: false, status: 404, json: async () => ({}) };
    }
    if (u.includes('/api/auth/csrf')) {
      return { ok: true, status: 200, json: async () => ({ csrfToken: 'test-refresh-token' }) };
    }
    if (u === '/api/conversations') {
      if (options.method === 'POST') {
        const mode = (options.body ? (JSON.parse(options.body).mode || 'chat') : 'chat');
        return { ok: true, status: 201, json: async () => ({ conversation: {
          id: 7, mode, title: '', createdAt: new Date().toISOString(),
          messages: []
        } }) };
      }
      return { ok: true, status: 200, json: async () => ({ conversations: [] }) };
    }
    if (u.includes('/mode') && options.method === 'PATCH') {
      const body = JSON.parse(options.body);
      return { ok: true, status: 200, json: async () => ({ conversation: { id: 1, mode: body.mode } }) };
    }
    if (u.includes('/attachments') && options.method === 'POST') {
      return { ok: true, status: 201, json: async () => ({ attachment: {
        id: 555, extractedText: ''
      } }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  window.fetch = function (url, options) {
    const u = String(url);
    window.__fetchCalls.push({ url: u, options: options || {} });
    return window.__fetchImpl(u, options || {});
  };
`;

// Minimal DOM mirroring the ids script.js touches at load + the mode selector.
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
          <select id="mode-select" class="mode-select"></select>
          <select id="theme-select"><option value="light">Light</option></select>
          <button class="new-chat-btn" id="new-chat">New</button>
          <button id="search-toggle"></button>
          <span id="search-hint"></span>
        </header>
        <div id="chat" class="chat"></div>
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
    <div id="usage-meter"></div>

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
    // jsdom's realm lacks TextDecoder; install Node's before any inline
    // script (setupContent / script.js) runs.
    beforeParse(win) {
      win.TextDecoder = TextDecoder;
    },
  }).window;
  return new Promise((resolve) => {
    if (window.document.readyState === 'complete') resolve(window);
    else window.addEventListener('load', () => resolve(window));
  });
}

// The helpers are top-level `function` declarations, so they are globals on
// window after script.js runs.
let initModeSelect;
let loadModeSelect;
let updateModeSelect;

// Set a top-level global (currentConv / pendingMode) in the jsdom global scope.
function setGlobal(win, name, value) {
  if (value === null) win.eval(`${name} = null`);
  else win.eval(`${name} = ${JSON.stringify(value)}`);
}

async function settle(ms = 40) {
  await new Promise((r) => setTimeout(r, ms));
}

describe('Mode selector behavior (jsdom)', () => {
  let window;
  let win;

  beforeEach(async () => {
    window = await loadPage();
    win = window;
    loadModeSelect = window.loadModeSelect;
    initModeSelect = window.initModeSelect;
    updateModeSelect = window.updateModeSelect;
  });

  afterEach(() => { if (window) window.close(); });

  it('selecting a mode on an open conversation sends PATCH with the right mode and CSRF header', async () => {
    win.eval('csrfToken = "csrf-abc"');
    const select = window.document.getElementById('mode-select');
    loadModeSelect();
    initModeSelect();
    setGlobal(win, 'currentConv', { id: 42, mode: 'chat' });
    updateModeSelect();

    win.__fetchCalls.length = 0;
    select.value = 'tutor';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();

    const call = win.__fetchCalls.find((c) =>
      c.url.includes('/api/conversations/42/mode') && c.options.method === 'PATCH');
    assert.ok(call, 'should PATCH /api/conversations/:id/mode');
    assert.deepEqual(JSON.parse(call.options.body), { mode: 'tutor' }, 'body is the chosen mode');
    assert.equal(call.options.headers['x-csrf-token'], 'csrf-abc', 'CSRF header present like other calls');
  });

  it('PATCH failure reverts the select and shows the message', async () => {
    const select = window.document.getElementById('mode-select');
    loadModeSelect();
    initModeSelect();
    setGlobal(win, 'currentConv', { id: 99, mode: 'chat' });
    updateModeSelect();
    assert.equal(select.value, 'chat');

    const origImpl = window.__fetchImpl;
    window.__fetchImpl = async function (url, options = {}) {
      if (String(url).includes('/api/conversations/99/mode') && options.method === 'PATCH') {
        return { ok: false, status: 500, json: async () => ({ error: 'boom' }) };
      }
      return origImpl(url, options);
    };
    try {
      select.value = 'quiz';
      select.dispatchEvent(new window.Event('change', { bubbles: true }));
      await settle();
    } finally {
      window.__fetchImpl = origImpl;
    }

    assert.equal(select.value, 'chat', 'select reverts to the previous mode on failure');
    const toast = window.document.getElementById('toast');
    assert.equal(toast.textContent, 'Could not change mode', 'inline notice shown (textContent only)');
    assert.equal(win.eval('currentConv.mode'), 'chat', 'currentConv.mode is unchanged after a failed PATCH');
  });

  it('PATCH success updates currentConv.mode', async () => {
    const select = window.document.getElementById('mode-select');
    loadModeSelect();
    initModeSelect();
    setGlobal(win, 'currentConv', { id: 1, mode: 'chat' });
    updateModeSelect();

    select.value = 'namglish';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();

    assert.equal(win.eval('currentConv.mode'), 'namglish', 'currentConv.mode reflects the accepted mode');
    assert.equal(select.value, 'namglish', 'select stays on the new mode after success');
  });

  it('empty new chat does not PATCH; remembers the mode and posts it on the next create', async () => {
    const select = window.document.getElementById('mode-select');
    loadModeSelect();
    initModeSelect();
    setGlobal(win, 'currentConv', null);
    updateModeSelect();

    win.__fetchCalls.length = 0;
    select.value = 'quiz';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();

    const patch = win.__fetchCalls.find((c) =>
      c.url.includes('/mode') && c.options.method === 'PATCH');
    assert.equal(patch, undefined, 'no mode PATCH when there is no open conversation');
    assert.equal(win.eval('pendingMode'), 'quiz', 'the choice is remembered, not stored in localStorage');
    assert.equal(select.value, 'quiz', 'select keeps the remembered choice');

    win.__fetchCalls.length = 0;
    await window.startNewChat();
    const create = win.__fetchCalls.find((c) =>
      c.url === '/api/conversations' && c.options.method === 'POST');
    assert.ok(create, 'a conversation is created');
    assert.deepEqual(JSON.parse(create.options.body), { mode: 'quiz' },
      'the remembered mode is posted on create');
    assert.equal(win.eval('currentConv.mode'), 'quiz', 'the created conversation has the remembered mode');
    assert.equal(win.eval('pendingMode'), null, 'the remembered mode is cleared after use');
    assert.equal(select.value, 'quiz', 'select shows the new conversation\'s mode');
  });

  it('the first streamed message of a new chat carries the conversation\'s mode', async () => {
    const select = window.document.getElementById('mode-select');
    loadModeSelect();
    initModeSelect();
    setGlobal(win, 'currentConv', null);

    select.value = 'tutor';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();

    // Create the conversation from the remembered mode.
    await window.startNewChat();
    assert.equal(win.eval('currentConv.mode'), 'tutor');

    // Drive the first message through streamChat and capture its payload.
    const streamCalls = [];
    const origImpl = window.__fetchImpl;
    window.__fetchImpl = async function (url, options = {}) {
      if (String(url).includes('/api/chat/stream')) {
        streamCalls.push({ url, options });
        // Empty stream: the reader ends immediately so streamChat resolves.
        return {
          ok: true, status: 200,
          body: { getReader: () => ({ read: () => Promise.resolve({ done: true }) }) },
        };
      }
      return origImpl(url, options);
    };
    try {
      await window.streamChat([{ role: 'user', content: 'hello' }], { onDelta: () => {} },
        new window.AbortController().signal);
    } finally {
      window.__fetchImpl = origImpl;
    }

    assert.equal(streamCalls.length, 1, 'one stream request was made');
    const payload = JSON.parse(streamCalls[0].options.body);
    assert.equal(payload.mode, 'tutor', 'the first message sends the conversation\'s mode');
    assert.equal(payload.messages[0].content, 'hello', 'the user message is intact');
  });

  it('mode select is disabled during streaming and re-enabled after the reply ends', async () => {
    const select = window.document.getElementById('mode-select');
    loadModeSelect();
    initModeSelect();
    setGlobal(win, 'currentConv', { id: 5, mode: 'flashcards', messages: [] });
    updateModeSelect();
    assert.equal(select.disabled, false, 'select is enabled while idle');

    const origImpl = window.__fetchImpl;
    window.__fetchImpl = async function (url, options = {}) {
      if (String(url).includes('/api/chat/stream')) {
        return {
          ok: true, status: 200,
          body: { getReader: () => ({ read: () => Promise.resolve({ done: true }) }) },
        };
      }
      return origImpl(url, options);
    };
    try {
      await window.runAssistant([{ role: 'user', content: 'hi' }]);
      // runAssistant's finally calls setStreamingUI(false) — success path.
      await settle();
      assert.equal(select.disabled, false, 'select re-enabled after the reply ends (success)');
    } finally {
      window.__fetchImpl = origImpl;
    }

    // Stop / error path: setStreamingUI(false) is the shared finally, so the
    // toggle itself must restore the select to enabled.
    assert.equal(win.setStreamingUI(true) === undefined, true, 'setStreamingUI is a void helper');
    assert.equal(select.disabled, true, 'select is disabled while streaming');
    win.setStreamingUI(false);
    assert.equal(select.disabled, false, 'select re-enabled when the stream is stopped/aborted');
  });
});
