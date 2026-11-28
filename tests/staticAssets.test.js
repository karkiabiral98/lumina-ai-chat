'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { request, startServer, close } = require('./helpers/testServer');

const BAD_ORIGIN = 'https://evil.example.com';

// Read the public CSS and list every /vendor/fonts/*.woff2 it references.
function referencedFonts() {
  const cssDir = path.join(__dirname, '..', 'public');
  const files = fs.readdirSync(cssDir).filter((f) => f.endsWith('.css'));
  const found = new Set();
  for (const f of files) {
    const text = fs.readFileSync(path.join(cssDir, f), 'utf8');
    for (const m of text.matchAll(/\/vendor\/fonts\/[A-Za-z0-9._-]+\.woff2/g)) {
      found.add(m[0]);
    }
  }
  return [...found].sort();
}

// Read index.html and list every <script src> it references.
function referencedScripts() {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const found = new Set();
  for (const m of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) {
    found.add('/' + m[1]);
  }
  return [...found].sort();
}

describe('Static asset delivery + CORS (no real network)', () => {
  let baseUrl;

  before(async () => {
    const srv = await startServer();
    baseUrl = `http://127.0.0.1:${srv.address().port}`;
  });

  after(async () => {
    await close();
  });

  it('CORS: a /api request with a bad Origin is rejected with 403', async () => {
    const r = await request('GET', baseUrl, '/api/models', null, { Origin: BAD_ORIGIN });
    assert.equal(r.status, 403, 'bad Origin on /api must 403');
    assert.equal(r.headers['access-control-allow-origin'], undefined,
      'no Access-Control-Allow-Origin for an untrusted origin');
  });

  it('CORS: a POST to any path with a bad Origin is rejected with 403', async () => {
    // POST is a non-safe method, so the allowlist must still apply even off /api.
    const r = await request('POST', baseUrl, '/vendor/fonts/inter-latin-400.woff2', null, { Origin: BAD_ORIGIN });
    assert.equal(r.status, 403, 'POST with bad Origin must 403 regardless of path');
  });

  it('CORS: GET of every referenced woff2 with a bad Origin returns 200 + a font content-type', async () => {
    const fonts = referencedFonts();
    assert.ok(fonts.length >= 3, `expected >=3 woff2 in public CSS, got ${fonts.length}`);
    for (const font of fonts) {
      const r = await request('GET', baseUrl, font, null, { Origin: BAD_ORIGIN });
      assert.equal(r.status, 200, `${font} with bad Origin must 200 (safe static GET)`);
      const ct = String(r.headers['content-type'] || '');
      assert.ok(ct.includes('font') || ct.includes('octet-stream'),
        `${font} content-type must be a font type, got "${ct}"`);
    }
  });

  it('CORS: the same GET of a woff2 without an Origin header returns 200', async () => {
    const fonts = referencedFonts();
    for (const font of fonts) {
      const r = await request('GET', baseUrl, font);
      assert.equal(r.status, 200, `${font} without Origin must 200`);
    }
  });

  it('every referenced /vendor/*.js and /motion-ui.js returns 200 with a JS content-type', async () => {
    const scripts = referencedScripts();
    const jsOnly = scripts.filter((s) => s.endsWith('.js'));
    assert.ok(jsOnly.length >= 3, `expected >=3 js scripts in index.html, got ${jsOnly.length}`);
    for (const s of jsOnly) {
      const r = await request('GET', baseUrl, s, null, { Origin: BAD_ORIGIN });
      assert.equal(r.status, 200, `${s} must 200 even with a bad Origin`);
      const ct = String(r.headers['content-type'] || '');
      assert.ok(
        ct.includes('javascript') || ct.includes('text/javascript') || ct.includes('application/javascript'),
        `${s} content-type must be JavaScript, got "${ct}"`
      );
    }
  });
});

describe('Motion helper guard (no real DOM)', () => {
  it('animateMessageIn(null) does not throw with a minimal window stub', () => {
    // Re-run the IIFE fresh under a bare `window` stub: no matchMedia, no
    // Motion global -> shouldAnimate() is false and the null guard must hold.
    global.window = {};
    try {
      delete require.cache[require.resolve('../public/motion-ui.js')];
      require('../public/motion-ui.js');
      const lm = global.window.luminaMotion;
      assert.ok(lm, 'luminaMotion must be exposed on window');
      assert.equal(lm.shouldAnimate(), false, 'no Motion global -> no animation');
      let threw = false;
      try {
        lm.animateMessageIn(null, 400);
        lm.animateSidebar(null, 'sidebar-spring-in', true);
      } catch (e) {
        threw = true;
      }
      assert.equal(threw, false, 'animateMessageIn/animateSidebar must not throw on null');
    } finally {
      delete global.window;
    }
  });
});
