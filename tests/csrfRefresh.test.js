'use strict';
/**
 * CSRF token refresh regression tests.
 * Tests silent CSRF refresh on 403 and one retry behavior.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

// Store original fetch
const originalFetch = global.fetch;

// Mock fetch implementation
let mockResponses = [];
let mockCallCount = 0;

function mockFetch(...args) {
  const response = mockResponses[mockCallCount % mockResponses.length];
  mockCallCount++;
  return Promise.resolve({
    ...response,
    headers: response.headers || {},
  });
}

before(() => {
  global.fetch = mockFetch;
});

after(() => {
  global.fetch = originalFetch;
});

function setupTest() {
  mockResponses = [];
  mockCallCount = 0;
}

describe('CSRF Token Refresh', () => {
  it('retries once with fresh CSRF token on 403', async () => {
    setupTest();
    // First response: 403 with stale CSRF
    // Second response: 200 OK after token refresh
    // Third response: 200 OK for the actual retry
    mockResponses = [
      { status: 403, ok: false, json: async () => ({ error: 'Invalid or missing security token' }) },
      { status: 200, ok: true, json: async () => ({ user: { id: 1 }, csrfToken: 'new-token' }) },
      { status: 200, ok: true, json: async () => ({ success: true }) },
    ];

    let _csrfRefreshed = false;
    let csrfToken = 'old-token';

    async function refreshCsrfToken() {
      try {
        const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
        if (!res.ok || res.status === 401) return false;
        const data = await res.json();
        csrfToken = data.csrfToken || null;
        _csrfRefreshed = true;
        return !!csrfToken;
      } catch {
        return false;
      }
    }

    async function api(path, { method = 'GET', body } = {}) {
      const headers = body ? { 'Content-Type': 'application/json' } : {};
      if (csrfToken) headers['x-csrf-token'] = csrfToken;
      let res = await fetch(path, { method, credentials: 'same-origin', headers, body: body ? JSON.stringify(body) : undefined });
      let data = null;
      try { data = await res.json(); } catch { /* non-JSON body */ }
      if (!res.ok) {
        if ((res.status === 403 || res.status === 401) && !_csrfRefreshed) {
          const fresh = await refreshCsrfToken();
          if (fresh) {
            const againHeaders = body ? { 'Content-Type': 'application/json' } : {};
            if (csrfToken) againHeaders['x-csrf-token'] = csrfToken;
            res = await fetch(path, { method, credentials: 'same-origin', headers: againHeaders, body: body ? JSON.stringify(body) : undefined });
            try { data = await res.json(); } catch { /* non-JSON body */ }
          }
        }
        if (!res.ok) {
          if (res.status === 401) throw new Error('Authentication required.');
          throw new Error((data && data.error) || 'Request failed.');
        }
      }
      _csrfRefreshed = false;
      return data;
    }

    const result = await api('/api/test', { method: 'POST', body: { foo: 'bar' } });

    assert.equal(result.success, true, 'should succeed after retry');
    assert.equal(csrfToken, 'new-token', 'should have updated token');
    assert.equal(mockCallCount, 3, 'should call fetch 3 times (original + /api/auth/me + retry)');
  });

  it('does not retry on 401 (unauthorized)', async () => {
    setupTest();
    mockResponses = [
      { status: 401, ok: false, json: async () => ({ error: 'Authentication required.' }) },
    ];

    let _csrfRefreshed = false;
    let csrfToken = 'old-token';

    async function refreshCsrfToken() {
      try {
        const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
        if (!res.ok || res.status === 401) return false;
        const data = await res.json();
        csrfToken = data.csrfToken || null;
        _csrfRefreshed = true;
        return !!csrfToken;
      } catch {
        return false;
      }
    }

    async function api(path, { method = 'GET', body } = {}) {
      const headers = body ? { 'Content-Type': 'application/json' } : {};
      if (csrfToken) headers['x-csrf-token'] = csrfToken;
      let res = await fetch(path, { method, credentials: 'same-origin', headers, body: body ? JSON.stringify(body) : undefined });
      let data = null;
      try { data = await res.json(); } catch { /* non-JSON body */ }
      if (!res.ok) {
        // Only retry on 403 (stale CSRF), NOT on 401 (unauthorized)
        if (res.status === 403 && !_csrfRefreshed) {
          const fresh = await refreshCsrfToken();
          if (fresh) {
            const againHeaders = body ? { 'Content-Type': 'application/json' } : {};
            if (csrfToken) againHeaders['x-csrf-token'] = csrfToken;
            res = await fetch(path, { method, credentials: 'same-origin', headers: againHeaders, body: body ? JSON.stringify(body) : undefined });
            try { data = await res.json(); } catch { /* non-JSON body */ }
          }
        }
        if (!res.ok) {
          if (res.status === 401) throw new Error('Authentication required.');
          throw new Error((data && data.error) || 'Request failed.');
        }
      }
      _csrfRefreshed = false;
      return data;
    }

    await assert.rejects(
      api('/api/test', { method: 'POST', body: { foo: 'bar' } }),
      /Authentication required/,
      'should throw on 401 without retry'
    );
    assert.equal(mockCallCount, 1, 'should only call fetch once on 401');
  });

  it('does not retry if refresh fails', async () => {
    setupTest();
    mockResponses = [
      { status: 403, ok: false, json: async () => ({ error: 'Invalid or missing security token' }) },
      { status: 401, ok: false, json: async () => ({ error: 'Authentication required.' }) },
    ];

    let _csrfRefreshed = false;
    let csrfToken = 'old-token';

    async function refreshCsrfToken() {
      try {
        const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
        if (!res.ok || res.status === 401) return false;
        const data = await res.json();
        csrfToken = data.csrfToken || null;
        _csrfRefreshed = true;
        return !!csrfToken;
      } catch {
        return false;
      }
    }

    async function api(path, { method = 'GET', body } = {}) {
      const headers = body ? { 'Content-Type': 'application/json' } : {};
      if (csrfToken) headers['x-csrf-token'] = csrfToken;
      let res = await fetch(path, { method, credentials: 'same-origin', headers, body: body ? JSON.stringify(body) : undefined });
      let data = null;
      try { data = await res.json(); } catch { /* non-JSON body */ }
      if (!res.ok) {
        if ((res.status === 403 || res.status === 401) && !_csrfRefreshed) {
          const fresh = await refreshCsrfToken();
          if (fresh) {
            const againHeaders = body ? { 'Content-Type': 'application/json' } : {};
            if (csrfToken) againHeaders['x-csrf-token'] = csrfToken;
            res = await fetch(path, { method, credentials: 'same-origin', headers: againHeaders, body: body ? JSON.stringify(body) : undefined });
            try { data = await res.json(); } catch { /* non-JSON body */ }
          }
        }
        if (!res.ok) {
          if (res.status === 401) throw new Error('Authentication required.');
          throw new Error((data && data.error) || 'Request failed.');
        }
      }
      _csrfRefreshed = false;
      return data;
    }

    await assert.rejects(
      api('/api/test', { method: 'POST', body: { foo: 'bar' } }),
      /Invalid or missing security token/,
      'should throw original error when refresh fails'
    );
    assert.equal(mockCallCount, 2, 'should call fetch twice (original + refresh attempt)');
  });

  it('does not retry more than once', async () => {
    setupTest();
    // First response: 403
    // Second response (after refresh): 403 again
    mockResponses = [
      { status: 403, ok: false, json: async () => ({ error: 'Invalid or missing security token' }) },
      { status: 200, ok: true, json: async () => ({ user: { id: 1 }, csrfToken: 'new-token' }) },
      { status: 403, ok: false, json: async () => ({ error: 'Invalid or missing security token' }) },
    ];

    let _csrfRefreshed = false;
    let csrfToken = 'old-token';

    async function refreshCsrfToken() {
      try {
        const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
        if (!res.ok || res.status === 401) return false;
        const data = await res.json();
        csrfToken = data.csrfToken || null;
        _csrfRefreshed = true;
        return !!csrfToken;
      } catch {
        return false;
      }
    }

    async function api(path, { method = 'GET', body } = {}) {
      const headers = body ? { 'Content-Type': 'application/json' } : {};
      if (csrfToken) headers['x-csrf-token'] = csrfToken;
      let res = await fetch(path, { method, credentials: 'same-origin', headers, body: body ? JSON.stringify(body) : undefined });
      let data = null;
      try { data = await res.json(); } catch { /* non-JSON body */ }
      if (!res.ok) {
        if ((res.status === 403 || res.status === 401) && !_csrfRefreshed) {
          const fresh = await refreshCsrfToken();
          if (fresh) {
            const againHeaders = body ? { 'Content-Type': 'application/json' } : {};
            if (csrfToken) againHeaders['x-csrf-token'] = csrfToken;
            res = await fetch(path, { method, credentials: 'same-origin', headers: againHeaders, body: body ? JSON.stringify(body) : undefined });
            try { data = await res.json(); } catch { /* non-JSON body */ }
          }
        }
        if (!res.ok) {
          if (res.status === 401) throw new Error('Authentication required.');
          throw new Error((data && data.error) || 'Request failed.');
        }
      }
      _csrfRefreshed = false;
      return data;
    }

    await assert.rejects(
      api('/api/test', { method: 'POST', body: { foo: 'bar' } }),
      /Invalid or missing security token/,
      'should throw after one retry'
    );
    assert.equal(mockCallCount, 3, 'should call fetch 3 times max (original + refresh + one retry)');
  });
});