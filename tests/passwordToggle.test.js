'use strict';
/**
 * Password show/hide toggle — visual-correctness test.
 *
 * Regression for the "two eye icons side by side" bug on the auth pages:
 * the base `img, svg { display: block }` rule in pages.css was overriding the
 * [hidden] attribute, so BOTH the eye and the slashed-eye rendered at once.
 *
 * The fix has two parts and this test locks in BOTH:
 *   1. CSS: `.password-toggle [hidden] { display: none }` makes the hidden
 *      attribute actually win, so exactly one icon is ever visible.
 *   2. JS : auth.js toggles the `hidden` ATTRIBUTE (not the `.hidden`
 *      property, which is not reflected on SVG elements) so the state that
 *      the CSS reads is updated on every click.
 *
 * For each auth page (login, register, reset-password) we run the real
 * auth.js against the real pages.css in jsdom and assert:
 *   - on load, exactly one icon in the toggle is visible (the eye, since the
 *     password starts hidden)
 *   - after a click the OTHER icon is the one visible, and exactly one is
 *   - the input type flips password <-> text
 *   - aria-pressed flips false <-> true
 *   - aria-label flips "Show password" <-> "Hide password"
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { request, startServer, close } = require('./helpers/testServer');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// The three auth pages that carry a password field + toggle.
// (forgot-password has email only — no password field — so it is excluded.)
const PAGES = [
  { path: '/login', script: 'login.js' },
  { path: '/register', script: 'register.js' },
  { path: '/reset-password', script: 'reset-password.js' },
];

let baseUrl;

before(async () => {
  const srv = await startServer();
  baseUrl = `http://127.0.0.1:${srv.address().port}`;
});

after(async () => {
  await close();
});

function readCss() {
  // pages load tokens.css then pages.css — same order, concatenated.
  const tokens = fs.readFileSync(path.join(PUBLIC_DIR, 'tokens.css'), 'utf8');
  const pages = fs.readFileSync(path.join(PUBLIC_DIR, 'pages.css'), 'utf8');
  return tokens + '\n' + pages;
}

function readAuthJs() {
  return fs.readFileSync(path.join(PUBLIC_DIR, 'auth.js'), 'utf8');
}

// Build a jsdom document that mirrors what the browser actually loads:
// the real page HTML, the real CSS injected as a <style>, and the real
// auth.js run inline so its bottom-level `wirePasswordToggles()` fires.
// Page-specific scripts (login.js etc.) are dropped: they only wire the
// form submit and are irrelevant to the toggle.
async function makeDom(pagePath, scriptName) {
  const r = await request('GET', baseUrl, pagePath);
  assert.equal(r.status, 200, `${pagePath} must return 200`);
  let html = r.body;

  // Drop every external script (theme-init, auth.js, page script).
  html = html.replace(/<script src="[^"]*"><\/script>/g, '');
  // Add the real CSS.
  html = html.replace('<head>', '<head>\n  <style>' + readCss() + '</style>\n');
  // Add the real auth.js, wired immediately.
  html = html.replace(
    '</body>',
    '<script>\n' + readAuthJs() + '\nwirePasswordToggles();\n</script>\n</body>'
  );

  const dom = new JSDOM(html, { url: baseUrl + pagePath, runScripts: 'dangerously' });
  return dom;
}

function icons(toggle) {
  return {
    eye: toggle.querySelector('.icon-eye'),
    eyeOff: toggle.querySelector('.icon-eye-off'),
    input: toggle.closest('.password-wrapper').querySelector('input'),
  };
}

// "exactly one of the two icons is visible" per the page's computed CSS.
function visibleIcons(win, toggle) {
  const { eye, eyeOff } = icons(toggle);
  const shown = [];
  if (win.getComputedStyle(eye).display !== 'none') shown.push('eye');
  if (win.getComputedStyle(eyeOff).display !== 'none') shown.push('eye-off');
  return shown;
}

describe('auth password-toggle shows exactly one icon', () => {
  for (const { path, script } of PAGES) {
    describe(path, () => {
      let win, doc, toggle, input;

      before(async () => {
        const dom = await makeDom(path, script);
        win = dom.window;
        doc = win.document;
        toggle = doc.querySelector('.password-toggle');
        assert.ok(toggle, `${path}: a .password-toggle must exist`);
        input = toggle.closest('.password-wrapper').querySelector('input');
        assert.equal(input.type, 'password', `${path}: input starts as type=password`);
      });

      it('on load, exactly ONE icon is visible (the eye)', () => {
        const shown = visibleIcons(win, toggle);
        assert.equal(shown.length, 1,
          `${path}: exactly one icon visible on load, found [${shown.join(', ')}]`);
        assert.deepEqual(shown, ['eye'], `${path}: the visible icon must be the eye`);
        assert.equal(toggle.getAttribute('aria-pressed'), 'false');
        assert.equal(toggle.getAttribute('aria-label'), 'Show password');
      });

      it('after click: the other icon shows, type/aria/label all flip', () => {
        toggle.click();
        const shown = visibleIcons(win, toggle);
        assert.equal(shown.length, 1,
          `${path}: still exactly one icon visible after click, found [${shown.join(', ')}]`);
        assert.deepEqual(shown, ['eye-off'], `${path}: visible icon must be the eye-off`);
        assert.equal(input.type, 'text', `${path}: input type must be text now`);
        assert.equal(toggle.getAttribute('aria-pressed'), 'true');
        assert.equal(toggle.getAttribute('aria-label'), 'Hide password');
      });

      it('after second click: back to the hidden state, all flipped again', () => {
        toggle.click();
        const shown = visibleIcons(win, toggle);
        assert.deepEqual(shown, ['eye'], `${path}: back to the eye`);
        assert.equal(input.type, 'password', `${path}: input type back to password`);
        assert.equal(toggle.getAttribute('aria-pressed'), 'false');
        assert.equal(toggle.getAttribute('aria-label'), 'Show password');
      });
    });
  }
});
