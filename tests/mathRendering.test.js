'use strict';
/**
 * P2 — KaTeX math rendering inside the markdown pipeline.
 *
 * The pipeline is: extract math (inert placeholders) -> marked -> DOMPurify ->
 * restore placeholders to KaTeX MathML (output:'mathml', no fonts/CSS/styles).
 * These jsdom tests load the real script.js together with marked + DOMPurify,
 * and (for most cases) the vendored katex.min.js. A second harness without
 * katex proves the "missing/throwing KaTeX -> show original text" fallback.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const PUB = path.join(__dirname, '..', 'public');

// The DOM stub below mirrors tests/messageRendering.test.js so script.js loads
// cleanly (every element it references at top level exists).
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
      ${scripts}
    </body>
    </html>
  `;
}

function loadWindow({ withKaTeX }) {
  const scriptContent = fs.readFileSync(path.join(PUB, 'script.js'), 'utf8');
  const markedContent = fs.readFileSync(path.join(PUB, 'vendor', 'marked.min.js'), 'utf8');
  const purifyContent = fs.readFileSync(path.join(PUB, 'vendor', 'purify.min.js'), 'utf8');
  const katexContent = withKaTeX
    ? fs.readFileSync(path.join(PUB, 'vendor', 'katex.min.js'), 'utf8')
    : null;
  const parts = [markedContent, purifyContent, katexContent, scriptContent]
    .filter((c) => c != null)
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

describe('P2: KaTeX math in the markdown pipeline (jsdom)', () => {
  let window;
  let doc;
  let renderMarkdown;
  let extractMath;
  let restoreMath;

  before(async () => {
    window = await loadWindow({ withKaTeX: true });
    doc = window.document;
    renderMarkdown = window.renderMarkdown;
    extractMath = window.extractMath;
    restoreMath = window.restoreMath;
  });

  after(() => {
    if (window) window.close();
  });

  it('window.katex is loaded (vendor copy wired in)', () => {
    assert.ok(window.katex, 'katex global must be present');
    assert.equal(typeof window.katex.renderToString, 'function');
  });

  it('display math $$...$$ renders a <math> element (display="block")', () => {
    const html = renderMarkdown('$$a^2+b^2=c^2$$');
    const el = doc.createElement('div');
    el.innerHTML = html;
    const math = el.querySelector('math');
    assert.ok(math, 'expected a <math> element, got: ' + html);
    assert.equal(math.getAttribute('display'), 'block');
    assert.ok(html.includes('<math'));
  });

  it('inline math $...$ renders a <math> element (not display="block")', () => {
    const html = renderMarkdown('The value is $\\frac{a}{b}$ here.');
    const el = doc.createElement('div');
    el.innerHTML = html;
    const math = el.querySelector('math');
    assert.ok(math, 'expected an inline <math>, got: ' + html);
    assert.notEqual(math.getAttribute('display'), 'block', 'inline math must not be display="block"');
  });

  it('Nepali text in math \\text{...} renders without throwing', () => {
    let out;
    assert.doesNotThrow(() => { out = renderMarkdown('$\\text{आधारको क्षेत्रफल}$'); });
    const el = doc.createElement('div');
    el.innerHTML = out;
    assert.ok(el.querySelector('math'), 'Nepali math must render to <math>, got: ' + out);
    // KaTeX strips the ASCII space inside \text{...} when emitting MathML, so
    // assert on the space-free Devanagari word that survives in the output.
    assert.ok(out.includes('क्षेत्रफल'), 'Nepali label must be present in the output, got: ' + out);
  });

  it('price text "$5 and $10" is NOT treated as math', () => {
    const html = renderMarkdown('It costs $5 and $10 total.');
    const el = doc.createElement('div');
    el.innerHTML = html;
    assert.equal(el.querySelector('math'), null, 'no <math> should be produced, got: ' + html);
    assert.ok(el.textContent.includes('$5'), 'the "$5" must remain literal text');
    assert.ok(el.textContent.includes('$10'), 'the "$10" must remain literal text');
  });

  it('math delimiters inside a fenced code block stay literal', () => {
    const html = renderMarkdown('```\n$$x^2$$ and $y$\n```');
    const el = doc.createElement('div');
    el.innerHTML = html;
    assert.equal(el.querySelector('math'), null, 'code must not be turned into <math>, got: ' + html);
    assert.ok(el.textContent.includes('$$x^2$$'), 'fenced "$$x^2$$" must stay literal');
    assert.ok(el.textContent.includes('$y$'), 'fenced "$y$" must stay literal');
  });

  it('inline code `$$a$$` is not treated as math', () => {
    const html = renderMarkdown('Use `$$a$$` literally.');
    const el = doc.createElement('div');
    el.innerHTML = html;
    assert.equal(el.querySelector('math'), null, 'inline code must not become <math>, got: ' + html);
    assert.ok(el.textContent.includes('$$a$$'), 'the fenced literal must remain');
  });

  it('an unclosed $$ delimiter stays raw (no <math>)', () => {
    const html = renderMarkdown('$$x^2');
    const el = doc.createElement('div');
    el.innerHTML = html;
    assert.equal(el.querySelector('math'), null, 'unclosed $$ must not render <math>, got: ' + html);
    assert.ok(el.textContent.includes('$$'), 'the raw delimiter must remain visible');
  });

  it('\\frac \\sqrt \\times and l_s all render into one <math>', () => {
    const html = renderMarkdown('$\\frac{a}{b} \\sqrt{x} 2 \\times l_s$');
    const el = doc.createElement('div');
    el.innerHTML = html;
    const math = el.querySelector('math');
    assert.ok(math, 'expected <math>, got: ' + html);
    assert.ok(html.includes('mfrac'), 'fraction must be an mfrac');
    assert.ok(html.includes('msqrt'), 'root must be an msqrt');
    assert.ok(html.includes('msub'), 'l_s must be an msub');
  });

  it('\\href{javascript:...} produces no script / javascript: / handlers', () => {
    const html = renderMarkdown('$$\\href{javascript:alert(1)}{x}$$');
    assert.ok(!/<script/i.test(html), 'no <script> may survive: ' + html);
    assert.ok(!/javascript:/i.test(html), 'no javascript: URL may survive: ' + html);
    assert.ok(!/onerror|onclick|onload/i.test(html), 'no event handler may survive: ' + html);
  });

  it('\\url{javascript:...} produces no script / javascript: / handlers', () => {
    const html = renderMarkdown('$$\\url{javascript:alert(1)}$$');
    assert.ok(!/<script/i.test(html), 'no <script> may survive: ' + html);
    assert.ok(!/javascript:/i.test(html), 'no javascript: URL may survive: ' + html);
    assert.ok(!/onerror|onclick|onload/i.test(html), 'no event handler may survive: ' + html);
  });

  it('\\includegraphics{<img onerror=...>} produces no script / handlers', () => {
    const html = renderMarkdown('$$\\includegraphics{<img onerror=alert(1)>}$$');
    assert.ok(!/<script/i.test(html), 'no <script> may survive: ' + html);
    assert.ok(!/onerror/i.test(html), 'no onerror handler may survive: ' + html);
    assert.ok(!/<img/i.test(html), 'no raw <img> tag may survive: ' + html);
  });

  it('rendered math has NO inline style attribute (P2e, CSP-safe)', () => {
    const html = renderMarkdown('$$\\frac{a}{b}$$');
    assert.ok(html.includes('<math'), 'expected <math> for the assertion to be meaningful');
    // A real CSS inline style would be `style="..."`. \b excludes KaTeX's
    // MathML `displaystyle=` attribute (which is not a CSS style).
    assert.ok(!/\bstyle=/i.test(html), 'no inline style= attribute may appear: ' + html);
  });

  it('plain markdown (no math) still renders heading + paragraph + list', () => {
    const html = renderMarkdown('# Title\n\nA paragraph.\n\n- one\n- two');
    const el = doc.createElement('div');
    el.innerHTML = html;
    assert.ok(el.querySelector('h1'), 'h1 must render');
    assert.ok(el.querySelector('p'), 'p must render');
    assert.ok(el.querySelector('ul'), 'ul must render');
  });

  it('partial stream with an unclosed $$ does not throw and stays raw', () => {
    // Simulates an in-flight SSE chunk where the closing $$ has not arrived yet.
    let out;
    assert.doesNotThrow(() => { out = renderMarkdown('Step one:\n\n$$\\sum_{i=1}^{n} i^2'); });
    const el = doc.createElement('div');
    el.innerHTML = out;
    assert.equal(el.querySelector('math'), null, 'an unclosed display chunk must not render <math>: ' + out);
    assert.ok(el.textContent.includes('$$'), 'the raw $$ must remain for the next chunk to complete');
  });

  it('extractMath is a pure function: pulls out display + inline parts', () => {
    const res = extractMath('a $$E=mc^2$$ b $x^2$ c');
    assert.equal(res.parts.length, 2, 'two math spans expected, got ' + res.parts.length);
    // Field-by-field (not assert/strict deepEqual): res.parts elements are
    // jsdom-realm objects, and strict deep equality checks the prototype chain.
    assert.equal(res.parts[0].tex, 'E=mc^2');
    assert.equal(res.parts[0].display, true);
    assert.equal(res.parts[1].tex, 'x^2');
    assert.equal(res.parts[1].display, false);
    assert.ok(!res.text.includes('$'), 'no $ may remain in the masked text: ' + res.text);
    assert.ok(res.text.includes('LUMINA_MATH0END'), 'placeholder 0 must be present');
    assert.ok(res.text.includes('LUMINA_MATH1END'), 'placeholder 1 must be present');
  });

  it('extractMath leaves prices, code and a lone backslash untouched', () => {
    const res = extractMath('costs $5 and $10; see ```\n$$z$$\n```; and C:\\path\\x');
    assert.equal(res.parts.length, 0, 'no math expected in code/prices/paths, got ' + JSON.stringify(res.parts));
    assert.ok(res.text.includes('costs $5 and $10'), 'price text must stay literal');
    assert.ok(res.text.includes('$$z$$'), 'fenced code must stay literal');
  });

  it('restoreMath swaps placeholders back for rendered <math>', () => {
    const res = extractMath('$$a+b$$');
    const html = restoreMath('<p>' + res.text + '</p>', res.parts);
    assert.ok(html.includes('<math'), 'restored html must contain <math>, got: ' + html);
    assert.ok(html.includes('</p>'), 'the surrounding <p> must be preserved');
  });

  it('restoreMath is safe when called with no parts', () => {
    assert.equal(restoreMath('<p>hi</p>', []), '<p>hi</p>');
    assert.equal(restoreMath('<p>hi</p>', null), '<p>hi</p>');
  });
});

describe('P2: fallback when KaTeX is missing (jsdom)', () => {
  let window;
  let doc;
  let renderMarkdown;

  before(async () => {
    window = await loadWindow({ withKaTeX: false });
    doc = window.document;
    renderMarkdown = window.renderMarkdown;
  });

  after(() => {
    if (window) window.close();
  });

  it('window.katex is NOT loaded in this harness', () => {
    assert.equal(window.katex, undefined, 'katex must be absent so the fallback is exercised');
  });

  it('missing katex: display math shows the original TeX text (no <math>, no throw)', () => {
    let out;
    assert.doesNotThrow(() => { out = renderMarkdown('$$E=mc^2$$'); });
    const el = doc.createElement('div');
    el.innerHTML = out;
    assert.equal(el.querySelector('math'), null, 'no <math> without katex: ' + out);
    assert.ok(el.textContent.includes('E=mc^2'), 'the original TeX must be shown: ' + out);
  });

  it('missing katex: inline math shows the original TeX text (no <math>, no throw)', () => {
    let out;
    assert.doesNotThrow(() => { out = renderMarkdown('$a^2$'); });
    const el = doc.createElement('div');
    el.innerHTML = out;
    assert.equal(el.querySelector('math'), null, 'no <math> without katex: ' + out);
    assert.ok(el.textContent.includes('a^2'), 'the original TeX must be shown: ' + out);
  });
});
