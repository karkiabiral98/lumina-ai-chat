'use strict';
/**
 * F4 — keyboard shortcuts + enter-to-send (jsdom).
 *
 * The key decisions live in three pure helpers in public/script.js:
 *   enterEventShouldSend(e)  — should this keydown on the composer send?
 *   globalShortcutCommand(e) — map a global keydown to 'search' | 'new-chat'
 *                              | 'escape' | null
 *   escapeAction(state)      — what does Escape do given current state?
 *
 * We load the REAL public/script.js into jsdom (same pattern as
 * modelFallback.test.js / messageRendering.test.js) and call the helpers
 * directly. No network: window.fetch is stubbed in-page before the app
 * script runs, and the noNetwork guard (tests/helpers/noNetwork.js, loaded
 * via `npm test`'s --require) still blocks any accidental network.
 *
 * We pass plain objects that carry only the event fields the helpers read —
 * we do not depend on DOM KeyboardEvent support for keyCode/isComposing.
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
// init (loadAuthState / loadModels) never touches the network.
const setupContent = `
  try { localStorage.setItem('ai-chat-cookie-consent', JSON.stringify({ functional: true })); } catch (e) {}
  window.__fetchCalls = [];
  window.Element.prototype.scrollTo = window.Element.prototype.scrollTo || function () {};
  window.Element.prototype.scroll = window.Element.prototype.scroll || function () {};
  window.fetch = async function (url) {
    window.__fetchCalls.push(String(url));
    if (String(url).includes('/api/models')) {
      return { ok: true, status: 200, json: async () => ({ models: [
        { id: 'auto', label: 'Lumina Auto', enabled: true }
      ] }) };
    }
    if (String(url).includes('/api/auth/me')) {
      return { ok: false, status: 404, json: async () => ({}) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
`;

// Minimal DOM mirroring the ids script.js touches at load + the F4 controls.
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
let enterEventShouldSend;
let globalShortcutCommand;
let escapeAction;

describe('F4: enter-to-send + keyboard shortcuts (jsdom, pure helpers)', () => {
  let window;

  before(async () => {
    window = await loadPage();
    enterEventShouldSend = window.enterEventShouldSend;
    globalShortcutCommand = window.globalShortcutCommand;
    escapeAction = window.escapeAction;
  });

  after(() => { if (window) window.close(); });

  // ---- enterEventShouldSend ----
  it('plain Enter sends', () => {
    assert.equal(enterEventShouldSend({ key: 'Enter' }), true);
  });

  it('Shift+Enter does NOT send (inserts a newline instead)', () => {
    assert.equal(enterEventShouldSend({ key: 'Enter', shiftKey: true }), false);
  });

  it('Enter with isComposing=true does NOT send (IME in progress)', () => {
    assert.equal(enterEventShouldSend({ key: 'Enter', isComposing: true }), false);
  });

  it('Enter with keyCode 229 does NOT send (legacy IME key-down)', () => {
    assert.equal(enterEventShouldSend({ key: 'Enter', keyCode: 229 }), false);
  });

  it('a non-Enter key never sends', () => {
    assert.equal(enterEventShouldSend({ key: 'a' }), false);
  });

  // ---- globalShortcutCommand ----
  it('Ctrl+K focuses search (command === "search")', () => {
    assert.equal(globalShortcutCommand({ key: 'k', ctrlKey: true }), 'search');
  });

  it('Cmd+K (metaKey) also focuses search', () => {
    assert.equal(globalShortcutCommand({ key: 'K', metaKey: true }), 'search');
  });

  it('Ctrl+Alt+K does nothing (extra modifier)', () => {
    assert.equal(globalShortcutCommand({ key: 'k', ctrlKey: true, altKey: true }), null);
  });

  it('Ctrl+Shift+K does nothing (extra modifier must not hijack K)', () => {
    assert.equal(globalShortcutCommand({ key: 'k', ctrlKey: true, shiftKey: true }), null);
  });

  it('a bare K (no modifier) does nothing', () => {
    assert.equal(globalShortcutCommand({ key: 'k' }), null);
  });

  it('Ctrl+Shift+O starts new chat (command === "new-chat")', () => {
    assert.equal(globalShortcutCommand({ key: 'o', ctrlKey: true, shiftKey: true }), 'new-chat');
  });

  it('Cmd+Shift+O also starts new chat', () => {
    assert.equal(globalShortcutCommand({ key: 'o', metaKey: true, shiftKey: true }), 'new-chat');
  });

  it('Ctrl+Shift+O with Alt held does nothing', () => {
    assert.equal(globalShortcutCommand({ key: 'o', ctrlKey: true, shiftKey: true, altKey: true }), null);
  });

  it('Esc is recognized (command === "escape")', () => {
    assert.equal(globalShortcutCommand({ key: 'Escape' }), 'escape');
  });

  it('shortcuts are ignored while isComposing (IME)', () => {
    assert.equal(globalShortcutCommand({ key: 'k', ctrlKey: true, isComposing: true }), null);
    assert.equal(globalShortcutCommand({ key: 'o', ctrlKey: true, shiftKey: true, isComposing: true }), null);
    assert.equal(globalShortcutCommand({ key: 'Escape', isComposing: true }), null);
  });

  // ---- escapeAction ----
  it('Esc stops generation while streaming (abort wins)', () => {
    assert.equal(escapeAction({ streaming: true, hasAbort: true, modalOpen: false, narrow: false, sidebarOpen: false }), 'abort');
  });

  it('Esc closes a modal otherwise (modal wins over sidebar)', () => {
    assert.equal(escapeAction({ streaming: false, hasAbort: false, modalOpen: true, narrow: true, sidebarOpen: true }), 'close-modal');
  });

  it('Esc closes the sidebar when narrow + open and no modal', () => {
    assert.equal(escapeAction({ streaming: false, hasAbort: false, modalOpen: false, narrow: true, sidebarOpen: true }), 'close-sidebar');
  });

  it('Esc does nothing when idle (not streaming, no modal, wide screen)', () => {
    assert.equal(escapeAction({ streaming: false, hasAbort: false, modalOpen: false, narrow: false, sidebarOpen: true }), 'none');
  });

  // ---- wiring sanity: the real handler uses the guard (DOM-level) ----
  it('the composer keydown handler ignores keyCode 229 (regression, DOM event)', () => {
    const input = window.document.getElementById('input');
    const formEl = window.document.getElementById('form');
    let submitted = 0;
    const stub = function () { submitted++; };
    const hadReqSubmit = typeof formEl.requestSubmit === 'function';
    const original = formEl.requestSubmit;
    formEl.requestSubmit = stub;
    try {
      input.value = 'hi';
      const e = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      Object.defineProperty(e, 'keyCode', { value: 229 });
      input.dispatchEvent(e);
    } finally {
      if (hadReqSubmit) formEl.requestSubmit = original;
    }
    assert.equal(submitted, 0, 'keyCode 229 (IME) must not trigger a send');
  });
});
