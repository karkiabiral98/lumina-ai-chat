'use strict';
/**
 * P4 — Track 2.4: page correctness tests for the 7 non-chat pages.
 *
 * For every page (login, register, forgot-password, reset-password,
 * privacy-policy, terms-and-conditions, 404):
 *   - correct status (200; 404 served via unknown route)
 *   - exactly one <h1>
 *   - <title> present and non-empty
 *   - meta description present
 *   - canonical link present (legal/auth pages) or absent (404 page)
 *
 * Plus a CSP header assertion: font-src 'self' only, no gstatic/googleapis
 * (fonts are self-hosted — no Google Fonts, no third-party CDN).
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { request, startServer, close } = require('./helpers/testServer');

let baseUrl;

before(async () => {
  const srv = await startServer();
  baseUrl = `http://127.0.0.1:${srv.address().port}`;
});

after(async () => {
  await close();
});

function parse(html) {
  return new JSDOM(html).window.document;
}

// The 6 clean-URL pages: canonical must point at the (intentionally
// placeholder) production domain.
const pages = [
  { url: '/login', canonical: 'https://lumina-ai-chat-1.onrender.com/login' },
  { url: '/register', canonical: 'https://lumina-ai-chat-1.onrender.com/register' },
  { url: '/forgot-password', canonical: 'https://lumina-ai-chat-1.onrender.com/forgot-password' },
  { url: '/reset-password', canonical: 'https://lumina-ai-chat-1.onrender.com/reset-password' },
  { url: '/privacy-policy', canonical: 'https://lumina-ai-chat-1.onrender.com/privacy-policy' },
  { url: '/terms-and-conditions', canonical: 'https://lumina-ai-chat-1.onrender.com/terms-and-conditions' },
];

describe('P4: non-chat page correctness', () => {

  for (const { url, canonical } of pages) {
    describe(`GET ${url}`, () => {
      let doc;

      before(async () => {
        const r = await request('GET', baseUrl, url);
        assert.equal(r.status, 200, `${url} must return 200`);
        assert.ok(typeof r.body === 'string' && r.body.includes('<!DOCTYPE html>'),
          `${url} must serve HTML`);
        doc = parse(r.body);
      });

      it('has exactly one <h1>', () => {
        const h1s = doc.querySelectorAll('h1');
        assert.equal(h1s.length, 1, `${url}: exactly one h1, found ${h1s.length}`);
      });

      it('has a non-empty <title>', () => {
        assert.ok(doc.title && doc.title.trim().length > 0, `${url}: title must be non-empty`);
      });

      it('has a meta description', () => {
        const meta = doc.querySelector('meta[name="description"]');
        assert.ok(meta && meta.getAttribute('content').trim().length > 0,
          `${url}: meta description must exist and be non-empty`);
      });

      it('has a canonical link to the production placeholder domain', () => {
        const canon = doc.querySelector('link[rel="canonical"]');
        assert.ok(canon, `${url}: canonical link must exist`);
        assert.equal(canon.getAttribute('href'), canonical,
          `${url}: canonical must be ${canonical}`);
      });

      it('has no Google Fonts / third-party CDN references in its HTML', () => {
        const html = doc.documentElement.outerHTML;
        assert.ok(!/googleapis\.com|gstatic\.com/.test(html),
          `${url}: must not reference googleapis/gstatic`);
        // Only resources that actually LOAD must be self-hosted: <script src>
        // and <link rel="stylesheet">. A <link rel="canonical"> is a
        // declarative URL (the intentional lumina-ai-chat-1.onrender.com placeholder),
        // not a fetched resource, so it is excluded here.
        const scripts = [...doc.querySelectorAll('script[src]')].map(s => s.src);
        const stylesheets = [...doc.querySelectorAll('link[rel="stylesheet"]')]
          .map(l => l.getAttribute('href'));
        for (const src of scripts.concat(stylesheets)) {
          if (/^https?:/i.test(src)) {
            assert.fail(`${url}: loaded resource ${src} must be self-hosted`);
          }
        }
      });
    });
  }

  describe('GET /this-page-does-not-exist-p4 (unknown route → 404 page)', () => {
    let doc;

    before(async () => {
      const r = await request('GET', baseUrl, '/this-page-does-not-exist-p4');
      assert.equal(r.status, 404, 'unknown route must return 404');
      assert.ok(typeof r.body === 'string' && r.body.includes('<!DOCTYPE html>'),
        'must serve the custom HTML 404 page');
      doc = parse(r.body);
    });

    it('has exactly one <h1>', () => {
      assert.equal(doc.querySelectorAll('h1').length, 1, '404 page: exactly one h1');
    });

    it('has a non-empty <title>', () => {
      assert.ok(doc.title && doc.title.trim().length > 0, '404 page: title must be non-empty');
    });

    it('has a meta description', () => {
      const meta = doc.querySelector('meta[name="description"]');
      assert.ok(meta && meta.getAttribute('content').trim().length > 0,
        '404 page: meta description must exist');
    });

    it('is noindex and has no canonical link (a 404 page must not claim a URL)', () => {
      const robots = doc.querySelector('meta[name="robots"]');
      assert.ok(robots && /noindex/.test(robots.getAttribute('content')),
        '404 page must be noindex');
      assert.ok(!doc.querySelector('link[rel="canonical"]'),
        '404 page must NOT have a canonical link');
    });
  });

  describe('CSP header on page routes', () => {
    it('font-src is \'self\' only — no gstatic / googleapis / external hosts', async () => {
      const r = await request('GET', baseUrl, '/login');
      const csp = r.headers['content-security-policy'];
      assert.ok(csp, 'CSP header present on page routes');
      assert.ok(csp.includes("font-src 'self';"), "font-src must be exactly 'self'");
      assert.ok(!csp.includes('gstatic'), 'no gstatic in CSP');
      assert.ok(!csp.includes('googleapis'), 'no googleapis in CSP');
      assert.ok(!/font-src[^;]*https?:/i.test(csp), 'font-src must not allow any external host');
    });

    it('script-src stays \'self\' and style-src has no external host', async () => {
      const r = await request('GET', baseUrl, '/login');
      const csp = r.headers['content-security-policy'];
      assert.ok(csp.includes("script-src 'self';"), 'script-src must be self-only');
      assert.ok(!/style-src[^;]*https?:/i.test(csp), 'style-src must not reference any external host');
    });
  });
});
