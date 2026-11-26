'use strict';
/**
 * F1 SEO & Clean URL tests
 * Verifies 301 redirects from .html to clean URLs, 404 HTML page, and 404 JSON for /api
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { app, request, startServer, close } = require('./helpers/testServer');

// SETUP: app and in-memory DB are already configured in testServer.js

let baseUrl;

before(async () => {
  const srv = await startServer();
  const port = srv.address().port;
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  await close();
});

describe('F1: Clean URLs & 404 handling', () => {

  // ── 301 Redirects from .html to clean URLs ─────────────────────────────
  const redirectMap = [
    ['/privacy-policy.html', '/privacy-policy'],
    ['/terms-and-conditions.html', '/terms-and-conditions'],
    ['/login.html', '/login'],
    ['/register.html', '/register'],
    ['/forgot-password.html', '/forgot-password'],
    ['/reset-password.html', '/reset-password'],
  ];

  for (const [from, to] of redirectMap) {
    it(`GET ${from} → 301 redirect to ${to}`, async () => {
      const r = await request('GET', baseUrl, from);
      assert.equal(r.status, 301, `expected 301 for ${from}`);
      assert.equal(r.headers.location, to, `location header must be ${to}`);
    });
  }

  // ── Clean URLs serve HTML pages (200) ──────────────────────────────────
  const cleanUrls = [
    '/privacy-policy',
    '/terms-and-conditions',
    '/login',
    '/register',
    '/forgot-password',
    '/reset-password',
  ];

  for (const url of cleanUrls) {
    it(`GET ${url} → 200 HTML page`, async () => {
      const r = await request('GET', baseUrl, url);
      assert.equal(r.status, 200, `expected 200 for ${url}`);
      assert.ok(typeof r.body === 'string' && r.body.includes('<!DOCTYPE html>'),
        `${url} must serve HTML`);
    });
  }

  // ── Custom 404 page for unknown non-API routes ─────────────────────────
  it('GET /this-page-does-not-exist → 404 custom HTML page', async () => {
    const r = await request('GET', baseUrl, '/this-page-does-not-exist');
    assert.equal(r.status, 404, 'unknown route must return 404');
    assert.ok(typeof r.body === 'string' && r.body.includes('<!DOCTYPE html>'),
      'must serve HTML 404 page');
    assert.ok(r.body.includes('Page not found'), '404 page must contain friendly message');
    assert.ok(r.body.includes('noindex'), '404 page must have noindex meta');
  });

  // ── 404 JSON for unknown /api routes ───────────────────────────────────
  it('GET /api/nonexistent → 404 JSON', async () => {
    const r = await request('GET', baseUrl, '/api/nonexistent-route-that-bears-no-name');
    assert.equal(r.status, 404, 'unknown API route must return 404');
    assert.ok(r.body && r.body.error === 'Not found', 'must return JSON { error: "Not found" }');
    assert.equal(r.headers['content-type'], 'application/json; charset=utf-8',
      'must have JSON content-type');
  });

  // ── 404 JSON for unknown /api routes with trailing slash ───────────────
  it('GET /api/unknown/ → 404 JSON', async () => {
    const r = await request('GET', baseUrl, '/api/unknown/');
    assert.equal(r.status, 404, 'unknown API route with slash must return 404');
    assert.ok(r.body && r.body.error === 'Not found', 'must return JSON { error: "Not found" }');
  });
});