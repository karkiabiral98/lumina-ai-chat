'use strict';
/**
 * Mode starter chips (jsdom).
 *
 * The empty state of a NEW chat shows three mode starter chips:
 * "Quiz me on...", "Explain simply..." and "Make flashcards for...".
 * Clicking one remembers a study mode for the next create (pendingMode, never
 * localStorage), syncs the header mode select, and prefills + focuses the
 * composer WITHOUT sending or streaming. Chips are shown only on the empty
 * state of a new chat — when a conversation is open they are not in the DOM.
 *
 * We load the REAL public/script.js into jsdom (same pattern as
 * tests/modeSelectorBehavior.test.js) and drive the real DOM. No real network:
 * window.fetch is fully stubbed. Each test gets a fresh window.
 *
 * Covered test names:
 *   - renders three chips on the empty state of a new chat
 *   - clicking "Quiz me on..." sets pendingMode, updates the select, prefills and focuses the composer
 *   - clicking "Explain simply..." sets the Namglish mode (explain-simply), updates the select, prefills and focuses
 *   - clicking "Make flashcards for..." sets the flashcards mode, updates the select, prefills and focuses
 *   - clicking a chip does NOT send or stream (no chat/message fetch, composer stays prefilled)
 *   - chips are hidden when a conversation is open
 *   - the mode-chip buttons have accessible names (aria-labels)
 *   - modeChipPlan maps each chip to the right { mode, prefill }
 *   - modeChipPlan returns undefined for an unknown label
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const scriptContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'script.js'), 'utf8');
const markedContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'vendor', 'marked.min.js'), 'utf8');
const purifyContent = fs.readFileSync(path.join(__dirname, '..', 'public', 'vendor', 'purify.min.js'), 'utf8');

// Seeds cookie consent and a recording fetch stub before the app script runs.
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
          <button id="theme-toggle" type="button"></button>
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
      </main>
    </div>
    <input id="enter-to-send" type="checkbox" checked />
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
    <button id="rename-save"></button>
    <button id="confirm-delete"></button>
    <input id="rename-input" />
    <button id="clear-history"></button>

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
    beforeParse(win) {
      win.TextDecoder = TextDecoder;
    },
  }).window;
  return new Promise((resolve) => {
    if (window.document.readyState === 'complete') resolve(window);
    else window.addEventListener('load', () => resolve(window));
  });
}

// Pure helper + chip renderer are top-level function declarations, so they are
// globals on window after script.js runs.
let modeChipPlan;
let renderEmptyState;

function chipFor(win, label) {
  return win.document.querySelector(`[data-mode-chip="${label}"]`);
}

async function settle(ms = 40) {
  await new Promise((r) => setTimeout(r, ms));
}

describe('Mode starter chips (jsdom)', () => {
  let window;
  let win;

  beforeEach(async () => {
    window = await loadPage();
    win = window;
    modeChipPlan = window.modeChipPlan;
    renderEmptyState = window.renderEmptyState;
    // No open conversation: remember nothing, empty chat.
    win.eval('currentConv = null');
  });

  afterEach(() => { if (window) window.close(); });

  it('renders three chips on the empty state of a new chat', () => {
    const node = renderEmptyState();
    const chips = node.querySelectorAll('.mode-chip');
    assert.equal(chips.length, 3, 'exactly three mode chips render');
    assert.equal(node.querySelector('[data-mode-chip="Quiz me on..."]'), chips[0], 'first chip is Quiz me on...');
    assert.equal(node.querySelector('[data-mode-chip="Explain simply..."]'), chips[1], 'second chip is Explain simply...');
    assert.equal(node.querySelector('[data-mode-chip="Make flashcards for..."]'), chips[2], 'third chip is Make flashcards for...');
  });

  it('clicking "Quiz me on..." sets pendingMode, updates the select, prefills and focuses the composer', () => {
    win.loadModeSelect();
    const chat = win.document.getElementById('chat');
    chat.innerHTML = '';
    chat.appendChild(renderEmptyState());

    win.__fetchCalls.length = 0;
    win.document.querySelector('[data-mode-chip="Quiz me on..."]').click();
    assert.equal(win.eval('pendingMode'), 'quiz', 'pendingMode remembers quiz');
    assert.equal(win.document.getElementById('mode-select').value, 'quiz', 'select syncs to quiz');
    assert.equal(win.document.getElementById('input').value, 'Quiz me on ', 'composer prefilled');
    assert.equal(win.document.activeElement, win.document.getElementById('input'), 'composer focused');
  });

  it('clicking "Explain simply..." sets the Namglish mode (explain-simply), updates the select, prefills and focuses', () => {
    win.loadModeSelect();
    const chat = win.document.getElementById('chat');
    chat.innerHTML = '';
    chat.appendChild(renderEmptyState());

    win.document.querySelector('[data-mode-chip="Explain simply..."]').click();
    assert.equal(win.eval('pendingMode'), 'namglish', 'pendingMode remembers namglish');
    assert.equal(win.document.getElementById('mode-select').value, 'namglish', 'select syncs to namglish');
    assert.equal(win.document.getElementById('input').value, 'Explain simply ', 'composer prefilled');
    assert.equal(win.document.activeElement, win.document.getElementById('input'), 'composer focused');
  });

  it('clicking "Make flashcards for..." sets the flashcards mode, updates the select, prefills and focuses', () => {
    win.loadModeSelect();
    const chat = win.document.getElementById('chat');
    chat.innerHTML = '';
    chat.appendChild(renderEmptyState());

    win.document.querySelector('[data-mode-chip="Make flashcards for..."]').click();
    assert.equal(win.eval('pendingMode'), 'flashcards', 'pendingMode remembers flashcards');
    assert.equal(win.document.getElementById('mode-select').value, 'flashcards', 'select syncs to flashcards');
    assert.equal(win.document.getElementById('input').value, 'Make flashcards for ', 'composer prefilled');
    assert.equal(win.document.activeElement, win.document.getElementById('input'), 'composer focused');
  });

  it('clicking a chip does NOT send or stream (no chat/message fetch, composer stays prefilled)', () => {
    win.loadModeSelect();
    const chat = win.document.getElementById('chat');
    chat.innerHTML = '';
    chat.appendChild(renderEmptyState());

    win.__fetchCalls.length = 0;
    win.document.querySelector('[data-mode-chip="Quiz me on..."]').click();
    win.eval('void 0');
    assert.equal(win.document.getElementById('input').value, 'Quiz me on ', 'composer not cleared');
    const bad = win.__fetchCalls.find((c) =>
      String(c.url).includes('/api/chat/stream') ||
      String(c.url).includes('/messages') ||
      (String(c.url).includes('/api/conversations') && c.options.method === 'POST'));
    assert.equal(bad, undefined, 'chip click neither sends, streams, nor creates a conversation');
  });

  it('chips are hidden when a conversation is open', () => {
    win.eval('currentConv = { id: 1, mode: "chat", messages: [ { role: "user", content: "hi", time: 0, id: 1 } ] }');
    win.renderMessages();
    assert.equal(win.document.getElementById('empty-state'), null, 'empty state removed when a conversation has messages');
    assert.equal(win.document.querySelector('.mode-chip'), null, 'no mode chips in the DOM when a conversation is open');
  });

  it('the mode-chip buttons have accessible names (aria-labels)', () => {
    const node = renderEmptyState();
    const chips = Array.from(node.querySelectorAll('.mode-chip'));
    assert.equal(chips.length, 3, 'three chips present to inspect');
    for (const c of chips) {
      assert.equal(c.tagName, 'BUTTON', 'each chip is a real <button>');
      const label = c.getAttribute('aria-label');
      assert.ok(label && label.trim().length > 0, `accessible name present ("${label}")`);
    }
    assert.equal(chips[0].getAttribute('aria-label'), 'Start Quiz me on...', 'first aria-label correct');
    assert.equal(chips[1].getAttribute('aria-label'), 'Start Explain simply...', 'second aria-label correct');
    assert.equal(chips[2].getAttribute('aria-label'), 'Start Make flashcards for...', 'third aria-label correct');
  });

  it('modeChipPlan maps each chip to the right { mode, prefill }', () => {
    const quiz = modeChipPlan('Quiz me on...');
    const namglish = modeChipPlan('Explain simply...');
    const flash = modeChipPlan('Make flashcards for...');
    // Field-by-field (not deepEqual): the results live in the jsdom realm,
    // so Node's deepStrictEqual would reject them as cross-realm objects.
    assert.equal(quiz.mode, 'quiz');
    assert.equal(quiz.prefill, 'Quiz me on ');
    assert.equal(namglish.mode, 'namglish');
    assert.equal(namglish.prefill, 'Explain simply ');
    assert.equal(flash.mode, 'flashcards');
    assert.equal(flash.prefill, 'Make flashcards for ');
  });

  it('modeChipPlan returns undefined for an unknown label', () => {
    assert.equal(modeChipPlan('Bogus...'), undefined, 'unknown label has no plan');
    assert.equal(modeChipPlan(''), undefined, 'empty label has no plan');
  });
});
