'use strict';
/**
 * Frontend message rendering tests (jsdom).
 * Covers buildMessageRow and reasoning-block toggle for empty/whitespace/non-empty,
 * plus sample markdown rendering (heading, list, table, blockquote, code, pre).
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

function loadScript() {
  const scriptPath = path.join(__dirname, '..', 'public', 'script.js');
  const scriptContent = fs.readFileSync(scriptPath, 'utf8');

  const markedPath = path.join(__dirname, '..', 'public', 'vendor', 'marked.min.js');
  const purifyPath = path.join(__dirname, '..', 'public', 'vendor', 'purify.min.js');
  const markedContent = fs.readFileSync(markedPath, 'utf8');
  const purifyContent = fs.readFileSync(purifyPath, 'utf8');

  const stubHtml = `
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
      <!-- modals & other elements -->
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

      <script>${markedContent}</script>
      <script>${purifyContent}</script>
      <script>${scriptContent}</script>
    </body>
    </html>
  `;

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

describe('P7: Frontend message rendering & reasoning toggle (A1)', () => {
  let window;
  let doc;
  let buildMessageRow;

  before(async () => {
    window = await loadScript();
    doc = window.document;
    buildMessageRow = window.buildMessageRow;
  });

  after(() => {
    if (window) window.close();
  });

  it('buildMessageRow: NO reasoning-block for empty reasoning string', () => {
    const row = buildMessageRow({ role: 'assistant', content: 'Hello', reasoning: '' });
    const reasoningBlocks = row.querySelectorAll('.reasoning-block');
    assert.equal(reasoningBlocks.length, 0, 'Empty reasoning must not create a reasoning-block');
  });

  it('buildMessageRow: NO reasoning-block for whitespace-only reasoning string', () => {
    const row = buildMessageRow({ role: 'assistant', content: 'Hello', reasoning: '   \n   ' });
    const reasoningBlocks = row.querySelectorAll('.reasoning-block');
    assert.equal(reasoningBlocks.length, 0, 'Whitespace-only reasoning must not create a reasoning-block');
  });

  it('buildMessageRow: reasoning-block PRESENT for non-empty reasoning string', () => {
    const row = buildMessageRow({ role: 'assistant', content: 'Hello', reasoning: 'Deep thought process' });
    const reasoningBlocks = row.querySelectorAll('.reasoning-block');
    assert.equal(reasoningBlocks.length, 1, 'Non-empty reasoning must create a reasoning-block');
    assert.equal(reasoningBlocks[0].querySelector('summary').textContent, 'Thinking');
    assert.equal(reasoningBlocks[0].querySelector('.reasoning-body').textContent, 'Deep thought process');
  });

  it('sample markdown rendering: contains heading, paragraph, list, table, blockquote, inline code, pre', () => {
    const samplePath = path.join(__dirname, 'tools', 'sample-answer.md');
    const sampleMarkdown = fs.readFileSync(samplePath, 'utf8');
    const row = buildMessageRow({ role: 'assistant', content: sampleMarkdown });
    const bubble = row.querySelector('.message.bot');
    assert.ok(bubble.querySelector('h1'), 'renders h1');
    assert.ok(bubble.querySelector('p'), 'renders paragraph');
    assert.ok(bubble.querySelector('ul'), 'renders list');
    assert.ok(bubble.querySelector('table'), 'renders table');
    assert.ok(bubble.querySelector('blockquote'), 'renders blockquote');
    assert.ok(bubble.querySelector('code'), 'renders inline or block code');
    assert.ok(bubble.querySelector('pre'), 'renders code block pre');
    assert.equal(bubble.querySelectorAll('script').length, 0, 'no scripts survive sanitization');
  });

  it('B6: code block gets a header row with language label and copy button (structure only)', () => {
    const row = buildMessageRow({ role: 'assistant', content: '```python\nprint("hi")\n```' });
    const pre = row.querySelector('.message.bot pre');
    assert.ok(pre, 'renders a pre block');
    const header = pre.previousElementSibling;
    assert.ok(header, 'header element exists before pre');
    assert.equal(header.className, 'code-header', 'header has code-header class');
    assert.ok(pre.classList.contains('has-header'), 'pre marked has-header');
    const lang = header.querySelector('.code-lang');
    assert.equal(lang.textContent, 'python', 'language label shows detected language');
    const btn = header.querySelector('.copy-code-btn');
    assert.ok(btn, 'copy button exists in header');
    assert.equal(btn.getAttribute('aria-label'), 'Copy code', 'copy button has aria-label');
    assert.equal(btn.type, 'button', 'copy button is type=button');
  });
});
