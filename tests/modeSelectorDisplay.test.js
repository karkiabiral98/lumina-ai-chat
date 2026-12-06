'use strict';
/**
 * Mode selector display tests (jsdom).
 *
 * We test the mode selector UI:
 *   - loadModeSelect() populates the <select> with all 5 modes
 *   - updateModeSelect() sets the select value from currentConv.mode
 *   - initModeSelect() wires up the change handler to PATCH /api/conversations/:id/mode
 *
 * We load the REAL public/script.js into jsdom and call the helpers directly.
 * No network: window.fetch is stubbed before the app script runs.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const scriptContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'script.js'), 'utf8');
const markedContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'vendor', 'marked.min.js'), 'utf8');
const purifyContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'vendor', 'purify.min.js'), 'utf8');

// Seed cookie consent so functional code runs; stub fetch so the app's
// init never touches the network.
const setupContent = `
  try { localStorage.setItem('ai-chat-cookie-consent', JSON.stringify({ functional: true })); } catch (e) {}
  window.__fetchCalls = [];
  window.Element.prototype.scrollTo = window.Element.prototype.scrollTo || function () {};
  window.Element.prototype.scroll = window.Element.prototype.scroll || function () {};
  window.fetch = async function (url, options = {}) {
    window.__fetchCalls.push({ url: String(url), options });
    if (String(url).includes('/api/models')) {
      return { ok: true, status: 200, json: async () => ({ models: [
        { id: 'auto', label: 'Lumina Auto', enabled: true }
      ] }) };
    }
    if (String(url).includes('/api/auth/me')) {
      return { ok: false, status: 404, json: async () => ({}) };
    }
    if (String(url).includes('/api/conversations') && String(url).includes('/mode')) {
      // Handle PATCH /api/conversations/:id/mode
      if (options.method === 'PATCH') {
        const body = JSON.parse(options.body);
        return { ok: true, status: 200, json: async () => ({ conversation: { id: 1, mode: body.mode } }) };
      }
    }
    if (String(url).includes('/api/conversations') && !String(url).includes('/mode') && !String(url).includes('/messages')) {
      // Handle POST /api/conversations (create)
      if (options.method === 'POST') {
        return { ok: true, status: 201, json: async () => ({ conversation: { id: 1, mode: 'chat' } }) };
      }
    }
    return { ok: false, status: 404, json: async () => ({}) };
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

// The helpers are top-level `function` declarations, so they are globals on
// window after script.js runs.
let loadModeSelect;
let initModeSelect;
let updateModeSelect;
let api;

// Helper to set the internal currentConv binding in the jsdom global scope
function setCurrentConv(win, conv) {
  win.eval(`currentConv = ${JSON.stringify(conv)}`);
}

describe('Mode selector display (jsdom)', () => {
  let window;

  before(async () => {
    window = await loadPage();
    loadModeSelect = window.loadModeSelect;
    initModeSelect = window.initModeSelect;
    updateModeSelect = window.updateModeSelect;
    api = window.api;
  });

  after(() => { if (window) window.close(); });

  // ---- loadModeSelect ----
  it('loadModeSelect populates the select with all 5 mode options', () => {
    const select = window.document.getElementById('mode-select');
    loadModeSelect();
    const options = select.querySelectorAll('option');
    assert.equal(options.length, 5, 'should have 5 mode options');
    assert.equal(options[0].value, 'chat');
    assert.equal(options[0].textContent, 'Chat');
    assert.equal(options[1].value, 'tutor');
    assert.equal(options[1].textContent, 'Tutor');
    assert.equal(options[2].value, 'quiz');
    assert.equal(options[2].textContent, 'Quiz');
    assert.equal(options[3].value, 'flashcards');
    assert.equal(options[3].textContent, 'Flashcards');
    assert.equal(options[4].value, 'namglish');
    assert.equal(options[4].textContent, 'Namglish');
  });

  // ---- updateModeSelect ----
  it('updateModeSelect sets the select value from currentConv.mode', () => {
    const select = window.document.getElementById('mode-select');
    loadModeSelect();

    // Test default 'chat' mode
    setCurrentConv(window, { id: 1, mode: 'chat' });
    updateModeSelect();
    assert.equal(select.value, 'chat', 'should select chat mode');

    // Test tutor mode
    setCurrentConv(window, { id: 1, mode: 'tutor' });
    updateModeSelect();
    assert.equal(select.value, 'tutor', 'should select tutor mode');

    // Test quiz mode
    setCurrentConv(window, { id: 1, mode: 'quiz' });
    updateModeSelect();
    assert.equal(select.value, 'quiz', 'should select quiz mode');

    // Test flashcards mode
    setCurrentConv(window, { id: 1, mode: 'flashcards' });
    updateModeSelect();
    assert.equal(select.value, 'flashcards', 'should select flashcards mode');

    // Test namglish mode
    setCurrentConv(window, { id: 1, mode: 'namglish' });
    updateModeSelect();
    assert.equal(select.value, 'namglish', 'should select namglish mode');

    // Test fallback when mode is undefined
    setCurrentConv(window, { id: 1 });
    updateModeSelect();
    assert.equal(select.value, 'chat', 'should default to chat when mode is undefined');

    // Test when currentConv is null
    setCurrentConv(window, null);
    select.value = 'tutor'; // pre-set a value
    updateModeSelect();
    assert.equal(select.value, 'tutor', 'should not change select when currentConv is null');
  });

  // ---- initModeSelect wiring ----
  it('initModeSelect wires the change handler to PATCH /api/conversations/:id/mode', async () => {
    const select = window.document.getElementById('mode-select');
    loadModeSelect();
    initModeSelect();

    setCurrentConv(window, { id: 42, mode: 'chat' });
    updateModeSelect();

    // Change the select value
    select.value = 'tutor';
    const changeEvent = new window.Event('change', { bubbles: true });
    select.dispatchEvent(changeEvent);

    // Wait for the async fetch to complete
    await new Promise(r => setTimeout(r, 50));

    // Verify the fetch was made to the correct endpoint
    const modeFetch = window.__fetchCalls.find(call =>
      String(call.url).includes('/api/conversations/42/mode') && call.options.method === 'PATCH'
    );
    assert.ok(modeFetch, 'should PATCH /api/conversations/:id/mode');
    assert.deepEqual(JSON.parse(modeFetch.options.body), { mode: 'tutor' }, 'should send the selected mode');

    // Verify currentConv was updated
    const updatedConv = window.eval('currentConv');
    assert.equal(updatedConv.mode, 'tutor', 'should update currentConv.mode from response');
  });

  it('initModeSelect reverts select on API error', async () => {
    const select = window.document.getElementById('mode-select');
    loadModeSelect();
    initModeSelect();

    setCurrentConv(window, { id: 99, mode: 'chat' });
    updateModeSelect();
    assert.equal(select.value, 'chat');

    // Override fetch to fail for this specific call
    const originalFetch = window.fetch;
    window.fetch = async function (url, options = {}) {
      if (String(url).includes('/api/conversations/99/mode') && options.method === 'PATCH') {
        return { ok: false, status: 500, json: async () => ({}) };
      }
      return originalFetch(url, options);
    };

    // Change the select value
    select.value = 'quiz';
    const changeEvent = new window.Event('change', { bubbles: true });
    select.dispatchEvent(changeEvent);

    // Wait for the async fetch to complete
    await new Promise(r => setTimeout(r, 50));

    // Verify select reverted to original mode
    assert.equal(select.value, 'chat', 'should revert to original mode on API error');

    // Restore fetch
    window.fetch = originalFetch;
  });

  it('initModeSelect does nothing when currentConv is null', async () => {
    const select = window.document.getElementById('mode-select');
    loadModeSelect();
    initModeSelect();

    setCurrentConv(window, null);
    // Clear any fetch calls made by previous tests so we only check for new ones
    window.__fetchCalls.length = 0;
    select.value = 'quiz';

    const changeEvent = new window.Event('change', { bubbles: true });
    select.dispatchEvent(changeEvent);

    await new Promise(r => setTimeout(r, 50));

    // Should not have made any fetch call
    const modeFetch = window.__fetchCalls.find(call =>
      String(call.url).includes('/mode') && call.options.method === 'PATCH'
    );
    assert.equal(modeFetch, undefined, 'should not call API when currentConv is null');

    // Select should stay at the new value (no revert because no API call)
    assert.equal(select.value, 'quiz');
  });
});