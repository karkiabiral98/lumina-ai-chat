'use strict';
/**
 * Frontend fallback test (jsdom): if the saved/selected model id is NOT in
 * the list returned by GET /api/models, public/script.js must fall back to
 * "auto". No network — window.fetch is stubbed in-page before the app script
 * loads; the stubbed /api/models does not contain the stale saved model.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const scriptPath = path.join(__dirname, '..', 'public', 'script.js');
const scriptContent = fs.readFileSync(scriptPath, 'utf8');
const markedContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'vendor', 'marked.min.js'), 'utf8');
const purifyContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'vendor', 'purify.min.js'), 'utf8');

// First inline script: seed localStorage (cookie consent + a STALE model id
// that the server no longer returns) and stub window.fetch with fake
// responses so nothing touches the network.
const setupContent = `
  localStorage.setItem('ai-chat-cookie-consent', JSON.stringify({ functional: true }));
  localStorage.setItem('ai-chat:model', 'stale-bogus-model');
  window.__fetchCalls = [];
  // jsdom does not implement element.scrollTo / scroll; stub them so any
  // timers scheduled by script.js do not throw after the test finishes.
  window.Element.prototype.scrollTo = window.Element.prototype.scrollTo || function () {};
  window.Element.prototype.scroll = window.Element.prototype.scroll || function () {};
  window.fetch = async function (url) {
    window.__fetchCalls.push(String(url));
    if (String(url).includes('/api/models')) {
      return {
        ok: true, status: 200,
        json: async () => ({
          models: [
            { id: 'auto', label: 'Lumina Auto', enabled: true },
            { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash', enabled: true }
          ]
        })
      };
    }
    if (String(url).includes('/api/auth/me')) {
      return { ok: true, status: 200, json: async () => ({ user: { id: 1, displayName: 'T', email: 't@example.com' }, csrfToken: 'csrf-test' }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
`;

const stubHtml = `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
  </head>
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
          <button id="theme-toggle"></button>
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
    <input id="enter-to-send" type="checkbox" />
    <button id="clear-history"></button>
    <div id="cookie-banner"></div>
    <input id="cookie-functional" type="checkbox" />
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
    <div id="delete-account-modal"></div>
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
    if (window.document.readyState === 'complete') {
      resolve(window);
    } else {
      window.addEventListener('load', () => resolve(window));
    }
  });
}

describe('Frontend model fallback (jsdom)', () => {
  let window;

  before(async () => {
    window = await loadPage();
  });

  after(() => {
    if (window) window.close();
  });

  it('saved model id missing from /api/models falls back to "auto"', async () => {
    const select = window.document.getElementById('model-select');
    assert.ok(select, 'model select present');

    // init() already ran loadModels() on page load; run it once more to be
    // deterministic, then check the selected value.
    await window.loadModels();

    const options = Array.from(select.options).map(o => o.value);
    assert.ok(options.includes('auto'), 'auto must be one of the options');
    assert.strictEqual(select.value, 'auto',
      `stale saved model "stale-bogus-model" is not in the list, so the select must fall back to auto (got "${select.value}"); options: ${JSON.stringify(options)}`);
  });
});
