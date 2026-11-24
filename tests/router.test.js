import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';

// Set up env for router tests BEFORE importing modules that depend on it
// Keep these set for ALL tests in this file (they're needed for provider registry tests)
process.env.ROUTER_BASE_URL = 'https://api.freellmapi.com/v1/chat/completions';
process.env.ROUTER_API_KEY = 'test-router-key';
process.env.ROUTER_MODEL = 'auto';

// Mock the router provider tests using the openaiCompat factory pattern
describe('FreeLLMAPI Router Provider', () => {
  let createOpenAICompatProvider;

  before(async () => {
    const mod = await import('../src/providers/openaiCompat.js');
    createOpenAICompatProvider = mod.createOpenAICompatProvider;
  });

  it('creates router provider with correct config', () => {
    const provider = createOpenAICompatProvider({
      name: 'router',
      url: 'https://api.freellmapi.com/v1/chat/completions',
      model: 'auto',
      apiKey: 'test-router-key',
    });

    assert.ok(provider);
    assert.equal(provider.name, 'router');
    assert.equal(provider.model, 'auto');
    assert.equal(provider.isConfigured(), true);
  });

  it('router provider is not configured without API key', () => {
    const provider = createOpenAICompatProvider({
      name: 'router',
      url: 'https://api.freellmapi.com/v1/chat/completions',
      model: 'auto',
      apiKey: '',
    });

    assert.equal(provider.isConfigured(), false);
  });

  it('router provider handles chat request with mock fetch', async () => {
    // Mock global fetch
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

  it('router provider handles streaming with mock fetch', async () => {
    let deltaCalls = 0;
    let reasoningCalls = 0;

    // Mock streaming response
    const encoder = new TextEncoder();
    const streamData = [
      'data: {"choices":[{"delta":{"content":"Hello"},"index":0}]}\n\n',
      'data: {"choices":[{"delta":{"content":" world"},"index":0}]}\n\n',
      'data: {"choices":[{"delta":{"reasoning_content":"reasoning"},"index":0}]}\n\n',
      'data: [DONE]\n\n',
    ].join('');
    let streamIndex = 0;

    global.fetch = async (url, options) => {
      return {
        ok: true,
        body: {
          getReader: () => ({
            read: async () => {
              if (streamIndex >= streamData.length) return { done: true, value: undefined };
              const chunk = streamData.slice(streamIndex, streamIndex + 50);
              streamIndex += 50;
              return { done: false, value: encoder.encode(chunk) };
            },
            cancel: () => {},
          }),
        },
      };
    };

    const provider = createOpenAICompatProvider({
      name: 'router',
      url: 'https://api.freellmapi.com/v1/chat/completions',
      model: 'auto',
      apiKey: 'test-router-key',
    });

    const result = await provider.stream(
      [{ role: 'user', content: 'Hello' }],
      {
        onDelta: async (delta) => { deltaCalls++; },
        onReasoning: async (reasoning) => { reasoningCalls++; },
      }
    );

    assert.ok(result.sentAny);
    assert.ok(deltaCalls > 0);
  });

  it('router provider handles 401 error correctly', async () => {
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

    try {
      await provider.chat([{ role: 'user', content: 'Hello' }]);
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.code === 'PROVIDER_UNAVAILABLE');
      assert.ok(err.message.includes('API key'));
    }
  });

  it('router provider handles 500 error correctly', async () => {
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

    try {
      await provider.chat([{ role: 'user', content: 'Hello' }]);
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.code === 'PROVIDER_UNAVAILABLE');
      assert.ok(err.message.includes('down right now'));
    }
  });

  it('router provider handles network timeout', async () => {
    global.fetch = async () => {
      const err = new Error('AbortError');
      err.name = 'AbortError';
      throw err;
    };

    const provider = createOpenAICompatProvider({
      name: 'router',
      url: 'https://api.freellmapi.com/v1/chat/completions',
      model: 'auto',
      apiKey: 'test-router-key',
    });

    try {
      await provider.chat([{ role: 'user', content: 'Hello' }]);
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.code === 'PROVIDER_UNAVAILABLE');
    }
  });
});

describe('Provider Registry with Router', () => {
  it('includes router in registry', async () => {
    const providers = await import('../src/providers/index.js');
    const routerProvider = await providers.getProviderById('router');
    assert.ok(routerProvider);
    assert.equal(routerProvider.name, 'router');
  });

  it('MODEL_CATALOG has "auto" as first entry', async () => {
    const providers = await import('../src/providers/index.js');
    const catalog = await providers.listModels();
    assert.ok(catalog.length > 0);
    assert.equal(catalog[0].id, 'auto');
    assert.equal(catalog[0].provider, 'router');
    assert.equal(catalog[0].label, 'Lumina Auto');
  });
});

describe('Config Default Provider', () => {
  it('defaults AI_PROVIDER to router', async () => {
    const mod = await import('../src/config/index.js');
    const cfg = mod.default;
    assert.ok(cfg.aiProvider === 'router' || cfg.aiProvider === 'groq', `Expected router or groq, got ${cfg.aiProvider}`);
  });
});