'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

// Set up env for router tests BEFORE importing modules
process.env.NODE_ENV = 'test';
process.env.ROUTER_BASE_URL = 'https://api.freellmapi.com/v1/chat/completions';
process.env.ROUTER_API_KEY = 'test-router-key';
process.env.ROUTER_MODEL = 'auto';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.RATE_LIMIT = '100';
process.env.DB_PATH = ':memory:';

let createOpenAICompatProvider;
let originalConsoleError;
let consoleErrorCalls = [];

before(async () => {
  const mod = require('../src/providers/openaiCompat.js');
  createOpenAICompatProvider = mod.createOpenAICompatProvider;

  // Capture console.error calls
  originalConsoleError = console.error;
  console.error = (...args) => {
    consoleErrorCalls.push(args.join(' '));
    originalConsoleError.apply(console, args);
  };
});

after(() => {
  console.error = originalConsoleError;
  delete global.fetch;
});

function resetConsoleErrorCalls() {
  consoleErrorCalls = [];
}

describe('Router Provider Error Handling', () => {

  it('401 returns specific API key message and logs one line', async () => {
    global.fetch = async () => ({
      ok: false,
      status: 401,
    });

    const provider = createOpenAICompatProvider({
      name: 'router',
      url: 'https://api.freellmapi.com/v1/chat/completions',
      model: 'auto',
      apiKey: 'test-router-key',
    });

    resetConsoleErrorCalls();
    try {
      await provider.chat([{ role: 'user', content: 'Hello' }]);
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.code === 'PROVIDER_UNAVAILABLE');
      assert.ok(err.message.includes('API key') || err.message.includes('api key'), `Expected API key message, got: ${err.message}`);
      assert.equal(consoleErrorCalls.length, 1, `Expected exactly 1 log line, got ${consoleErrorCalls.length}`);
      assert.ok(consoleErrorCalls[0].includes('router'), 'Log should mention provider name');
      assert.ok(consoleErrorCalls[0].includes('401'), 'Log should include status');
    }
  });

  it('429 returns busy message and logs one line', async () => {
    global.fetch = async () => ({
      ok: false,
      status: 429,
    });

    const provider = createOpenAICompatProvider({
      name: 'router',
      url: 'https://api.freellmapi.com/v1/chat/completions',
      model: 'auto',
      apiKey: 'test-router-key',
    });

    resetConsoleErrorCalls();
    try {
      await provider.chat([{ role: 'user', content: 'Hello' }]);
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.code === 'PROVIDER_UNAVAILABLE');
      // Should include "busy" or "try again in a minute"
      assert.ok(err.message.toLowerCase().includes('busy') || err.message.toLowerCase().includes('try again'), `Expected busy message, got: ${err.message}`);
      assert.ok(err.retryable === true);
      assert.equal(consoleErrorCalls.length, 1, `Expected exactly 1 log line, got ${consoleErrorCalls.length}`);
      assert.ok(consoleErrorCalls[0].includes('router'), 'Log should mention provider name');
      assert.ok(consoleErrorCalls[0].includes('429'), 'Log should include status');
    }
  });

  it('500 returns down message and logs one line', async () => {
    global.fetch = async () => ({
      ok: false,
      status: 500,
    });

    const provider = createOpenAICompatProvider({
      name: 'router',
      url: 'https://api.freellmapi.com/v1/chat/completions',
      model: 'auto',
      apiKey: 'test-router-key',
    });

    resetConsoleErrorCalls();
    try {
      await provider.chat([{ role: 'user', content: 'Hello' }]);
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.code === 'PROVIDER_UNAVAILABLE');
      assert.ok(err.message.toLowerCase().includes('down'), `Expected down message, got: ${err.message}`);
      assert.ok(err.retryable === true);
      assert.equal(consoleErrorCalls.length, 1, `Expected exactly 1 log line, got ${consoleErrorCalls.length}`);
      assert.ok(consoleErrorCalls[0].includes('router'), 'Log should mention provider name');
      assert.ok(consoleErrorCalls[0].includes('500'), 'Log should include status');
    }
  });

  it('network error (ECONNREFUSED) returns unavailable message and logs one line', async () => {
    global.fetch = async () => {
      const err = new Error('connect ECONNREFUSED 127.0.0.1:31415');
      err.code = 'ECONNREFUSED';
      throw err;
    };

    const provider = createOpenAICompatProvider({
      name: 'router',
      url: 'https://api.freellmapi.com/v1/chat/completions',
      model: 'auto',
      apiKey: 'test-router-key',
    });

    resetConsoleErrorCalls();
    try {
      await provider.chat([{ role: 'user', content: 'Hello' }]);
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.code === 'PROVIDER_UNAVAILABLE');
      // Router-specific message: tells the user the router is not running
      assert.ok(err.message.includes('router'), `Expected router message, got: ${err.message}`);
      assert.equal(consoleErrorCalls.length, 1, `Expected exactly 1 log line, got ${consoleErrorCalls.length}`);
      assert.ok(consoleErrorCalls[0].includes('router'), 'Log should mention provider name');
      // Network error log should not leak the URL or key
      assert.ok(!consoleErrorCalls[0].includes('Bearer'), 'Log should not include API key');
      assert.ok(!consoleErrorCalls[0].includes('127.0.0.1'), 'Log should not include internal URL');
    }
  });

  it('successful response returns text', async () => {
    global.fetch = async (url, options) => {
      assert.equal(url, 'https://api.freellmapi.com/v1/chat/completions');
      assert.equal(options.method, 'POST');
      assert.ok(options.headers.Authorization.startsWith('Bearer '));

      return {
        ok: true,
        json: async () => ({
          choices: [{
            message: {
              content: 'Hello from router!',
              reasoning_content: 'Thinking...',
            },
          }],
          usage: { prompt_tokens: 10, total_tokens: 20 },
        }),
      };
    };

    const provider = createOpenAICompatProvider({
      name: 'router',
      url: 'https://api.freellmapi.com/v1/chat/completions',
      model: 'auto',
      apiKey: 'test-router-key',
    });

    const result = await provider.chat([{ role: 'user', content: 'Hello' }]);
    assert.equal(result.reply, 'Hello from router!');
    assert.equal(result.reasoning, 'Thinking...');
    assert.deepEqual(result.usage, { prompt_tokens: 10, total_tokens: 20 });
  });

  it('streaming with network error logs one line', async () => {
    global.fetch = async () => {
      const err = new Error('connect ECONNREFUSED 127.0.0.1:31415');
      err.code = 'ECONNREFUSED';
      throw err;
    };

    const provider = createOpenAICompatProvider({
      name: 'router',
      url: 'https://api.freellmapi.com/v1/chat/completions',
      model: 'auto',
      apiKey: 'test-router-key',
    });

    resetConsoleErrorCalls();
    try {
      await provider.stream(
        [{ role: 'user', content: 'Hello' }],
        {
          onDelta: async (delta) => {},
          onReasoning: async (reasoning) => {},
        }
      );
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.code === 'PROVIDER_UNAVAILABLE');
      assert.equal(consoleErrorCalls.length, 1, `Expected exactly 1 log line, got ${consoleErrorCalls.length}`);
      assert.ok(consoleErrorCalls[0].includes('router'), 'Log should mention provider name');
    }
  });

  it('streaming 429 returns busy message and logs one line', async () => {
    global.fetch = async () => ({
      ok: false,
      status: 429,
    });

    const provider = createOpenAICompatProvider({
      name: 'router',
      url: 'https://api.freellmapi.com/v1/chat/completions',
      model: 'auto',
      apiKey: 'test-router-key',
    });

    resetConsoleErrorCalls();
    try {
      await provider.stream(
        [{ role: 'user', content: 'Hello' }],
        {
          onDelta: async (delta) => {},
          onReasoning: async (reasoning) => {},
        }
      );
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.code === 'PROVIDER_UNAVAILABLE');
      assert.ok(err.message.toLowerCase().includes('busy') || err.message.toLowerCase().includes('try again'), `Expected busy message, got: ${err.message}`);
      assert.ok(err.retryable === true);
      assert.equal(consoleErrorCalls.length, 1, `Expected exactly 1 log line, got ${consoleErrorCalls.length}`);
    }
  });
});

describe('Router Provider 401 message differs by NODE_ENV', () => {
  let originalNodeEnv;

  before(() => {
    originalNodeEnv = process.env.NODE_ENV;
  });

  after(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('in production, 401 message does not expose key details', async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      // Reload config and openaiCompat so they pick up production isProd
      delete require.cache[require.resolve('../src/config/index.js')];
      delete require.cache[require.resolve('../src/providers/interface.js')];
      delete require.cache[require.resolve('../src/providers/openaiCompat.js')];
      const { createOpenAICompatProvider: createProvider } = require('../src/providers/openaiCompat.js');

      global.fetch = async () => ({
        ok: false,
        status: 401,
      });

      const provider = createProvider({
        name: 'router',
        url: 'https://api.freellmapi.com/v1/chat/completions',
        model: 'auto',
        apiKey: 'test-router-key',
      });

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
        assert.fail('Should have thrown');
      } catch (err) {
        // In production, message must be generic (no key hint)
        assert.ok(
          err.message.includes('unavailable right now'),
          `Expected generic message in production, got: ${err.message}`
        );
        assert.ok(!err.message.includes('API key'), `Production message must not mention API key: ${err.message}`);
      }
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      // Reload modules under the test env for subsequent tests
      delete require.cache[require.resolve('../src/config/index.js')];
      delete require.cache[require.resolve('../src/providers/interface.js')];
      delete require.cache[require.resolve('../src/providers/openaiCompat.js')];
    }
  });

  it('in non-production, 401 message mentions the API key', async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'development';
      delete require.cache[require.resolve('../src/config/index.js')];
      delete require.cache[require.resolve('../src/providers/interface.js')];
      delete require.cache[require.resolve('../src/providers/openaiCompat.js')];
      const { createOpenAICompatProvider: createProvider } = require('../src/providers/openaiCompat.js');

      global.fetch = async () => ({
        ok: false,
        status: 401,
      });

      const provider = createProvider({
        name: 'router',
        url: 'https://api.freellmapi.com/v1/chat/completions',
        model: 'auto',
        apiKey: 'test-router-key',
      });

      try {
        await provider.chat([{ role: 'user', content: 'Hello' }]);
        assert.fail('Should have thrown');
      } catch (err) {
        // Non-production: message mentions the key so the dev can fix config
        assert.ok(
          err.message.includes('API key'),
          `Expected API key mention in development, got: ${err.message}`
        );
      }
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      delete require.cache[require.resolve('../src/config/index.js')];
      delete require.cache[require.resolve('../src/providers/interface.js')];
      delete require.cache[require.resolve('../src/providers/openaiCompat.js')];
    }
  });
});

describe('Router Provider URL Normalization', () => {
  // This test proves the one-line fix in src/providers/router.js works:
  // ROUTER_BASE_URL = 'http://127.0.0.1:31415/v1' should become 'http://127.0.0.1:31415/v1/chat/completions'
  let originalRouterBaseUrl;
  let originalRouterApiKey;

  before(() => {
    originalRouterBaseUrl = process.env.ROUTER_BASE_URL;
    originalRouterApiKey = process.env.ROUTER_API_KEY;
    process.env.ROUTER_BASE_URL = 'http://127.0.0.1:31415/v1';
    process.env.ROUTER_API_KEY = 'test-router-key';
  });

  after(() => {
    process.env.ROUTER_BASE_URL = originalRouterBaseUrl;
    process.env.ROUTER_API_KEY = originalRouterApiKey;
    delete require.cache[require.resolve('../src/providers/router.js')];
  });

  it('router provider normalizes base URL to end with /chat/completions', async () => {
    // Reload router module so it picks up our test env
    delete require.cache[require.resolve('../src/providers/router.js')];
    const routerProvider = (await import('../src/providers/router.js')).default;

    let capturedUrl = null;
    global.fetch = async (url, options) => {
      capturedUrl = url;
      assert.equal(options.method, 'POST');
      assert.ok(options.headers.Authorization.startsWith('Bearer '));
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: 'OK', reasoning_content: '' } }],
          usage: { prompt_tokens: 5, total_tokens: 10 },
        }),
      };
    };

    await routerProvider.chat([{ role: 'user', content: 'hi' }]);

    // The fix ensures the posted URL ends with /chat/completions
    assert.ok(capturedUrl.endsWith('/chat/completions'), `Expected URL to end with /chat/completions, got: ${capturedUrl}`);
    assert.equal(capturedUrl, 'http://127.0.0.1:31415/v1/chat/completions');
  });

  it('revert-proof: without the fix, the URL would be wrong (base only)', async () => {
    // This test documents what would happen if the router.js fix were reverted.
    // It temporarily creates a provider WITHOUT the normalization and asserts the bug.
    // We test by manually creating a provider that mimics the OLD (broken) behavior.

    const { createOpenAICompatProvider } = require('../src/providers/openaiCompat.js');
    const brokenUrl = 'http://127.0.0.1:31415/v1'; // base without /chat/completions

    let capturedUrl = null;
    global.fetch = async (url) => {
      capturedUrl = url;
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: 'OK', reasoning_content: '' } }],
          usage: { prompt_tokens: 5, total_tokens: 10 },
        }),
      };
    };

    const provider = createOpenAICompatProvider({
      name: 'router',
      url: brokenUrl, // This is what router.js used to pass before the fix
      model: 'auto',
      apiKey: 'test-router-key',
    });

    await provider.chat([{ role: 'user', content: 'hi' }]);

    // Without the fix, the POST goes to the base URL (which serves the router's web UI)
    // and the provider would get HTML instead of JSON, causing the "AI service unavailable" error.
    assert.equal(capturedUrl, 'http://127.0.0.1:31415/v1', 'Old behavior sends to base URL only');
  });
});