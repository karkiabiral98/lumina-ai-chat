'use strict';
/**
 * F3 — smooth streaming and scroll (jsdom).
 *
 * Tests the pure scrollState helper, button visibility, auto-scroll logic,
 * render throttling (~60ms), and reduced-motion handling.
 *
 * We load the REAL public/script.js into jsdom (same pattern as
 * f4Shortcuts.test.js / messageRendering.test.js) and call the helpers
 * directly. No network: window.fetch is stubbed in-page before the app
 * script runs, and the noNetwork guard blocks any accidental network.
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

// Minimal DOM mirroring the ids script.js touches at load + the F3 controls.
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
let scrollState;
let isNearBottom;
let scrollChatToBottom;
let prefersReducedMotion;
let updateScrollButton;

describe('F3: smooth streaming and scroll (jsdom, pure helpers + DOM)', () => {
  let window;
  let chat;
  let scrollBottomBtn;

  before(async () => {
    window = await loadPage();
    // jsdom lacks a web TextDecoder; streamChat needs one to parse SSE bytes.
    // Node's global TextDecoder is API-compatible, so expose it on the window.
    window.TextDecoder = TextDecoder;
    scrollState = window.scrollState;
    isNearBottom = window.isNearBottom;
    scrollChatToBottom = window.scrollChatToBottom;
    prefersReducedMotion = window.prefersReducedMotion;
    updateScrollButton = window.updateScrollButton;
    chat = window.document.getElementById('chat');
    scrollBottomBtn = window.document.getElementById('scroll-bottom');
    // Initialize lastScrollTop
    chat.dataset.lastScrollTop = '0';
  });

  after(() => { if (window) window.close(); });

  // ---- scrollState pure helper ----
  it('scrollState: near bottom at 119px shows button=false, auto-scroll=true', () => {
    const state = scrollState({ scrollTop: 1000, clientHeight: 300, scrollHeight: 1419, userScrolledUp: false });
    assert.equal(state.nearBottom, true);
    assert.equal(state.showButton, false);
    assert.equal(state.shouldAutoScroll, true);
  });

  it('scrollState: far from bottom at 121px shows button=true, auto-scroll=false', () => {
    const state = scrollState({ scrollTop: 1000, clientHeight: 300, scrollHeight: 1421, userScrolledUp: false });
    assert.equal(state.nearBottom, false);
    assert.equal(state.showButton, true);
    assert.equal(state.shouldAutoScroll, false);
  });

  it('scrollState: user scrolled up => no auto-scroll even if near bottom', () => {
    const state = scrollState({ scrollTop: 1000, clientHeight: 300, scrollHeight: 1419, userScrolledUp: true });
    assert.equal(state.nearBottom, true);
    assert.equal(state.showButton, false);
    assert.equal(state.shouldAutoScroll, false);
  });

  it('scrollState: at exact bottom (distance 0) => button hidden, auto-scroll allowed', () => {
    const state = scrollState({ scrollTop: 1100, clientHeight: 300, scrollHeight: 1400, userScrolledUp: false });
    assert.equal(state.nearBottom, true);
    assert.equal(state.showButton, false);
    assert.equal(state.shouldAutoScroll, true);
  });

  // ---- DOM integration: button visibility ----
  it('updateScrollButton: at bottom hides the button', () => {
    // Simulate being at the bottom
    chat.scrollTop = chat.scrollHeight - chat.clientHeight;
    chat.dataset.lastScrollTop = chat.scrollTop;
    updateScrollButton();
    assert.equal(scrollBottomBtn.hidden, true, 'button should be hidden at bottom');
  });

  it('updateScrollButton: scrolled up (121px) shows the button', () => {
    // Simulate being 121px from bottom
    chat.scrollTop = chat.scrollHeight - chat.clientHeight - 121;
    chat.dataset.lastScrollTop = chat.scrollTop;
    updateScrollButton();
    assert.equal(scrollBottomBtn.hidden, false, 'button should be visible when scrolled up 121px');
  });

  it('updateScrollButton: scrolled up slightly (119px) hides the button', () => {
    // Simulate being 119px from bottom
    chat.scrollTop = chat.scrollHeight - chat.clientHeight - 119;
    chat.dataset.lastScrollTop = chat.scrollTop;
    updateScrollButton();
    assert.equal(scrollBottomBtn.hidden, true, 'button should be hidden when 119px from bottom');
  });

  // ---- DOM integration: userScrolledUp tracking ----
  it('scroll event: scrolling up sets userScrolledUp=true', () => {
    // Start near bottom
    chat.scrollTop = chat.scrollHeight - chat.clientHeight - 10;
    chat.dataset.lastScrollTop = chat.scrollTop;
    window.userScrolledUp = false; // reset

    // Scroll up
    chat.scrollTop = chat.scrollHeight - chat.clientHeight - 200;
    // Dispatch scroll event
    chat.dispatchEvent(new window.Event('scroll', { bubbles: true }));

    // userScrolledUp should be true (we access it via window since it's a module-level let)
    assert.equal(window.userScrolledUp, true, 'userScrolledUp should be true after scrolling up');
  });

  it('scroll event: scrolling to bottom resets userScrolledUp=false', () => {
    // Start scrolled up
    chat.scrollTop = chat.scrollHeight - chat.clientHeight - 200;
    chat.dataset.lastScrollTop = chat.scrollTop;
    window.userScrolledUp = true;

    // Scroll to bottom
    chat.scrollTop = chat.scrollHeight - chat.clientHeight;
    chat.dispatchEvent(new window.Event('scroll', { bubbles: true }));

    assert.equal(window.userScrolledUp, false, 'userScrolledUp should be false at bottom');
  });

  // ---- DOM integration: button click re-enables auto-scroll ----
  it('button click: scrolls to bottom and re-enables auto-scroll (userScrolledUp=false)', () => {
    // Start scrolled up
    // Start scrolled up (fake the distance with a negative scrollTop, the
    // same trick the updateScrollButton tests use — jsdom has no layout).
    chat.scrollTop = chat.scrollHeight - chat.clientHeight - 200;
    chat.dataset.lastScrollTop = chat.scrollTop;
    window.userScrolledUp = true;
    updateScrollButton();
    assert.equal(scrollBottomBtn.hidden, false, 'button visible when scrolled up');

    // Spy on chat.scrollTo: jsdom does no real scrolling, so assert on the
    // call the handler makes instead of on scrollTop moving.
    const calls = [];
    const originalScrollTo = chat.scrollTo;
    chat.scrollTo = (opts) => calls.push(opts);
    try {
      scrollBottomBtn.click();
    } finally {
      chat.scrollTo = originalScrollTo;
    }

    assert.equal(calls.length, 1, 'click should call chat.scrollTo once');
    assert.ok(calls[0], 'scrollTo should get an options object');
    assert.equal(typeof calls[0].top, 'number', 'should scroll to the bottom (top given)');
    assert.equal(window.userScrolledUp, false, 'button click should reset userScrolledUp');

    // Simulate the scroll landing (jsdom does not move the scroll itself):
    // at the bottom the button must hide.
    chat.scrollTop = chat.scrollHeight - chat.clientHeight;
    updateScrollButton();
    assert.equal(scrollBottomBtn.hidden, true, 'button should be hidden after click');
  });

  // ---- Render throttle: many deltas in a short burst produce few renders ----
  it('render throttle: 30 rapid deltas produce few renders, final render is complete', async () => {
    // Drive the REAL runAssistant() with a fake SSE stream: all 30 deltas
    // arrive in one read (a sub-10ms burst). Count how many times the
    // render path touches the DOM.
    const deltas = [];
    for (let i = 0; i < 30; i++) deltas.push('word' + i + ' ');
    const full = deltas.join('');

    let renderCalls = 0;
    let lastRendered = '';
    const origRenderMarkdown = window.renderMarkdown;
    window.renderMarkdown = (text) => {
      renderCalls++;
      lastRendered = text;
      return origRenderMarkdown(text);
    };

    const sse = deltas.map((d) => 'data: ' + JSON.stringify({ delta: d }) + '\n\n').join('');
    const bytes = new TextEncoder().encode(sse);
    let served = false;
    const fakeReader = {
      read() {
        if (!served) { served = true; return Promise.resolve({ done: false, value: bytes }); }
        return Promise.resolve({ done: true });
      },
    };
    const origFetch = window.fetch;
    window.fetch = async (url, opts) => {
      if (String(url).includes('/api/chat/stream')) {
        return { ok: true, status: 200, body: { getReader: () => fakeReader } };
      }
      return origFetch(url, opts);
    };

    try {
      await window.runAssistant([{ role: 'user', content: 'stream test' }], null);
      // Let rAF-batched and setTimeout-rescheduled renders settle.
      await new Promise((r) => setTimeout(r, 200));
    } finally {
      window.fetch = origFetch;
      window.renderMarkdown = origRenderMarkdown;
    }

    assert.ok(renderCalls >= 1, 'at least one render happened, got ' + renderCalls);
    assert.ok(
      renderCalls < deltas.length,
      `throttle should batch rapid deltas: got ${renderCalls} renders for 30 deltas`
    );
    assert.equal(lastRendered, full, 'the final render must contain the complete reply');
  });

  // ---- Reduced motion: smooth scroll falls back to instant ----
  it('scrollChatToBottom: smooth by default, instant when prefers-reduced-motion', () => {
    const calls = [];
    const originalScrollTo = chat.scrollTo;
    chat.scrollTo = (o) => calls.push(o);
    const originalMm = window.matchMedia;
    try {
      // jsdom has no matchMedia, so prefersReducedMotion() is falsy.
      assert.ok(!prefersReducedMotion(), 'no matchMedia => not reduced motion');
      scrollChatToBottom(true);
      assert.equal(calls[calls.length - 1].behavior, 'smooth', 'no reduced motion => smooth');
      scrollChatToBottom(false);
      assert.equal(calls[calls.length - 1].behavior, 'auto', 'smooth=false => auto');

      // Polyfill a reducing matchMedia: behavior must drop to instant.
      window.matchMedia = (q) => ({
        matches: q === '(prefers-reduced-motion: reduce)',
        media: q,
        addListener() {},
        removeListener() {},
      });
      assert.equal(prefersReducedMotion(), true, 'matchMedia reduce must be detected');
      scrollChatToBottom(true);
      assert.equal(
        calls[calls.length - 1].behavior,
        'auto',
        'reduced motion must skip the smooth animation'
      );
    } finally {
      window.matchMedia = originalMm;
      chat.scrollTo = originalScrollTo;
    }
  });

  // ---- Final render after stream: ensure enhanceCodeBlocks runs ----
  it('post-stream flush: final render includes enhanceCodeBlocks call', () => {
    const source = scriptContent;
    // Check the post-stream flush section has enhanceCodeBlocks
    assert.ok(source.includes('if (renderQueued && bubble)'), 'post-stream flush should exist');
    assert.ok(source.includes('enhanceCodeBlocks(bubble)'), 'final render should call enhanceCodeBlocks');
  });
});