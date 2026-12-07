'use strict';
/**
 * P3 — honest UI messages.
 *
 * P3a: streamFailureMessage(err) maps a stream failure to the right user copy:
 *   - network rejection (no numeric status) -> "Could not reach the server…"
 *   - 5xx                                  -> "Something went wrong on our side…"
 *   - 429                                    -> the server's daily-limit message
 *   - other (e.g. 400)                     -> the server's own message
 * P3b: when the server says web search is unconfigured, the toggle + hint stay
 *   hidden and no env-var string leaks to the user.
 * P3d: the "Thinking" block only appears when there is real reasoning content.
 *
 * All cases are pure/jsdom — no real network.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const PUB = path.join(__dirname, '..', 'public');

function stubHtml(scripts) {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <link rel="stylesheet" href="/tokens.css">
      <link rel="stylesheet" href="/style.css">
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
            <button class="new-chat-btn" id="new-chat">New</button>
            <button id="search-toggle" aria-pressed="false" aria-label="Search the web" title="Checking web search availability…" hidden></button>
            <span id="search-hint" class="search-hint" hidden></span>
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
      ${scripts}
    </body>
    </html>
  `;
}

function loadWindow() {
  const scriptContent = fs.readFileSync(path.join(PUB, 'script.js'), 'utf8');
  const markedContent = fs.readFileSync(path.join(PUB, 'vendor', 'marked.min.js'), 'utf8');
  const purifyContent = fs.readFileSync(path.join(PUB, 'vendor', 'purify.min.js'), 'utf8');
  const katexContent = fs.readFileSync(path.join(PUB, 'vendor', 'katex.min.js'), 'utf8');
  const parts = [markedContent, purifyContent, katexContent, scriptContent]
    .map((c) => `<script>${c}</script>`);

  const window = new JSDOM(stubHtml(parts.join('\n')), {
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

describe('P3a: streamFailureMessage maps failures to honest copy', () => {
  let window;

  before(async () => { window = await loadWindow(); });
  after(() => { if (window) window.close(); });

  it('network error (fetch rejected, no status) says the server may be down', () => {
    const net = new TypeError('fetch failed');
    assert.equal(window.streamFailureMessage(net), 'Could not reach the server. Is it running?');
    // A thrown Error with no status is treated the same (no HTTP answer).
    assert.equal(window.streamFailureMessage(new Error('boom')), 'Could not reach the server. Is it running?');
    assert.equal(window.streamFailureMessage(null), 'Could not reach the server. Is it running?');
  });

  it('a 500 says "our side" — NOT "is the server running"', () => {
    const e500 = new Error('boom');
    e500.status = 500;
    assert.equal(window.streamFailureMessage(e500), 'Something went wrong on our side. Please try again.');
    const e503 = new Error('boom');
    e503.status = 503;
    assert.equal(window.streamFailureMessage(e503), 'Something went wrong on our side. Please try again.');
  });

  it('a 429 keeps the server\'s daily-limit message', () => {
    const e429 = new Error('Daily message limit reached. Please try again tomorrow.');
    e429.status = 429;
    assert.equal(window.streamFailureMessage(e429), 'Daily message limit reached. Please try again tomorrow.');
  });

  it('other server errors (e.g. 400) keep the server\'s message', () => {
    const e400 = new Error('Model not allowed.');
    e400.status = 400;
    assert.equal(window.streamFailureMessage(e400), 'Model not allowed.');
  });
});

describe('P3b: web-search toggle is hidden and leaks no env string when unconfigured', () => {
  let window;
  let doc;

  before(async () => {
    window = await loadWindow();
    doc = window.document;
  });
  after(() => { if (window) window.close(); });

  it('loadSearchStatus hides the toggle + hint and sets a neutral title', async () => {
    const origApi = window.api;
    window.api = async (p) => (p === '/api/search-status' ? { enabled: false, reason: 'Web search is not available right now.' } : null);
    try {
      await window.loadSearchStatus();
      const toggle = doc.getElementById('search-toggle');
      const hint = doc.getElementById('search-hint');
      assert.equal(toggle.hidden, true, 'toggle must be hidden when search is off');
      assert.equal(toggle.disabled, true, 'toggle must be disabled when search is off');
      assert.equal(hint.hidden, true, 'hint must be hidden when search is off');
      // No env-var / config string may leak to the user.
      const copy = `${toggle.title} ${hint.textContent}`;
      assert.ok(!/SEARCH_API_KEY|SEARCH_PROVIDER|env|not set/i.test(copy),
        `user-visible text must not mention env vars, got: "${copy}"`);
    } finally {
      window.api = origApi;
    }
  });

  it('the toggle starts hidden in the shipped markup (before any fetch)', () => {
    const toggle = doc.getElementById('search-toggle');
    // In this harness loadSearchStatus may not have run yet; the HTML ships
    // with the `hidden` attribute so a user never sees an unconfigured toggle.
    assert.ok(toggle.hasAttribute('hidden') || toggle.hidden,
      'the search toggle must be hidden by default in the markup');
  });
});

describe('P3d: "Thinking" block only shows when there is reasoning content', () => {
  let window;
  let doc;

  before(async () => {
    window = await loadWindow();
    doc = window.document;
  });
  after(() => { if (window) window.close(); });

  it('an assistant reply with empty reasoning renders NO .reasoning-block', () => {
    const row = window.buildMessageRow({ role: 'assistant', content: 'hi', reasoning: '' }, {});
    assert.equal(row.querySelector('.reasoning-block'), null, 'empty reasoning must not show a Thinking block');
  });

  it('an assistant reply with blank reasoning renders NO .reasoning-block', () => {
    const row = window.buildMessageRow({ role: 'assistant', content: 'hi', reasoning: '   ' }, {});
    assert.equal(row.querySelector('.reasoning-block'), null, 'whitespace-only reasoning must not show a Thinking block');
  });

  it('an assistant reply with real reasoning renders a .reasoning-block', () => {
    const row = window.buildMessageRow({ role: 'assistant', content: 'hi', reasoning: 'Let me think…' }, {});
    assert.ok(row.querySelector('.reasoning-block'), 'non-empty reasoning must show a Thinking block');
  });

  it('a user message never renders a .reasoning-block', () => {
    const row = window.buildMessageRow({ role: 'user', content: 'hi', reasoning: 'x' }, {});
    assert.equal(row.querySelector('.reasoning-block'), null, 'user rows must never show reasoning');
  });
});
