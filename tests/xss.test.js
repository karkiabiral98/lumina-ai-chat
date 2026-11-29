'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const DOMPurify = require('dompurify');
const { marked } = require('marked');

describe('Frontend XSS Sanitization (DOMPurify + marked)', () => {
  it('strips malicious <script> tags and event handlers from rendered markdown', () => {
    const window = new JSDOM('').window;
    const purify = DOMPurify(window);

    const maliciousInput = 'Hello <script>alert("XSS")</script> <img src="x" onerror="alert(1)"> world';
    const parsed = marked.parse(maliciousInput, { gfm: true, breaks: true });
    const sanitized = purify.sanitize(parsed);

    assert.ok(!sanitized.includes('<script>'), 'script tags must be stripped');
    assert.ok(!sanitized.includes('onerror'), 'event handler onerror must be stripped');
    assert.ok(sanitized.includes('Hello'), 'benign text must be preserved');
    assert.ok(sanitized.includes('world'), 'benign text must be preserved');
  });

  it('allows safe HTML formatting while removing dangerous tags', () => {
    const window = new JSDOM('').window;
    const purify = DOMPurify(window);

    const input = '**Bold text** and [link](https://example.com) with <iframe src="evil"></iframe>';
    const parsed = marked.parse(input, { gfm: true, breaks: true });
    const sanitized = purify.sanitize(parsed);

    assert.ok(sanitized.includes('<strong>Bold text</strong>') || sanitized.includes('<b>'), 'safe formatting preserved');
    assert.ok(!sanitized.includes('<iframe'), 'iframe tags removed');
  });

  it('covers all 3g vectors: javascript: links, onclick, svg, style', () => {
    const window = new JSDOM('').window;
    const purify = DOMPurify(window);
    const sanitize = (input) => purify.sanitize(marked.parse(input, { gfm: true, breaks: true }));

    // javascript: link -> href removed, link text kept
    let out = sanitize('[click me](javascript:alert(1))');
    assert.ok(!out.includes('javascript:'), 'javascript: href must be stripped');
    assert.ok(out.includes('click me'), 'link text must be preserved');

    // inline onclick handler -> removed, element kept
    out = sanitize('<button onclick="alert(1)">go</button>');
    assert.ok(!out.includes('onclick'), 'onclick handler must be stripped');
    assert.ok(out.includes('go'), 'button text must be preserved');

    // svg with onload + nested script -> both removed
    out = sanitize('<svg onload="alert(1)"><script>alert(2)</script></svg>');
    assert.ok(!out.includes('onload'), 'svg onload must be stripped');
    assert.ok(!out.includes('<script'), 'nested script must be stripped');

    // <style> tag -> removed entirely
    out = sanitize('<style>body{background:url(x) }</style>');
    assert.ok(!out.includes('<style'), 'style tags must be stripped');

    // img onerror -> removed, img tag kept
    out = sanitize('<img src=x onerror=alert(1)>');
    assert.ok(!out.includes('onerror'), 'img onerror must be stripped');
    assert.ok(out.includes('<img'), 'img tag must be preserved');

    // KNOWN DIVERGENCE (documented in SECURITY.md): DOMPurify's default
    // config keeps inline style="" attributes (e.g. color:red survives).
    // CSS cannot execute JS in modern browsers, and the CSP
    // (img-src 'self' data:) blocks any CSS-based exfiltration vectors,
    // so this is accepted as residual risk rather than patched here.
    out = sanitize('<p style="color:red">hi</p>');
    assert.ok(out.includes('style="color:red"'), 'inline style attrs are allowed by default (pinned divergence)');
    assert.ok(out.includes('hi'));
  });
});
