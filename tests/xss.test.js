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
});
