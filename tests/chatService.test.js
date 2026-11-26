const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const { buildChatContext, buildSystemPrompt, resolveProvider, getFallbackChain, tryProviderChain } = require('../src/services/chatService.js');
const providers = require('../src/providers/index.js');

// Mock provider for testing
const mockProvider = {
  name: 'mock',
  model: 'mock-model',
  isConfigured: () => true,
  chat: async (messages, opts) => ({
    reply: 'Mock response',
    reasoning: 'Mock reasoning',
    usage: { prompt_tokens: 10, total_tokens: 20 }
  }),
  stream: async (messages, opts) => ({
    reply: 'Mock stream response',
    reasoning: 'Mock stream reasoning',
    usage: { prompt_tokens: 10, total_tokens: 20 }
  })
};

// Mock provider registry
const mockRegistry = {
  getProvider: async () => mockProvider,
  getProviderById: async (id) => id === 'mock' ? mockProvider : null,
  listModels: async () => [
    { id: 'mock-model', provider: 'mock', enabled: true },
    { id: 'auto', provider: 'router', enabled: true }
  ]
};

// Override the actual provider registry with our mock
providers.getProvider = mockRegistry.getProvider;
providers.getProviderById = mockRegistry.getProviderById;
providers.listModels = mockRegistry.listModels;

describe('Chat Service', () => {
  describe('buildSystemPrompt', () => {
    it('includes today\'s date in both English and Nepali formats', () => {
      const prompt = buildSystemPrompt();
      assert.ok(prompt.includes('Current date and time in Nepal'), 'includes Nepal time');
      assert.ok(prompt.includes('Today\'s Nepali (BS) date:'), 'includes BS date');
    });
  });

  describe('buildChatContext', () => {
    it('builds context with system message first', () => {
      const messages = [{ role: 'user', content: 'Hello' }];
      const context = buildChatContext(messages);
      assert.equal(context[0].role, 'system', 'system message first');
    });

    it('includes search results when provided', () => {
      const messages = [{ role: 'user', content: 'Search for this' }];
      const searchResults = [{ title: 'Result', url: 'http://example.com', snippet: 'Snippet' }];
      const context = buildChatContext(messages, { searchResults });
      assert.ok(context[0].content.includes('Snippet'), 'includes search snippet');
    });
  });

  describe('resolveProvider', () => {
    it('returns default provider when no model specified', async () => {
      const { provider, model } = await resolveProvider();
      assert.equal(provider.name, 'mock', 'default provider');
      assert.equal(model, undefined, 'no model specified');
    });

    it('returns unknownModel for invalid model id', async () => {
      const result = await resolveProvider('invalid-model');
      assert.ok(result.unknownModel, 'unknown model flag');
    });
  });

  describe('getFallbackChain', () => {
    it('builds fallback chain excluding router', async () => {
      const chain = await getFallbackChain('mock-model');
      assert.equal(chain.length, 1, 'single provider in chain');
      assert.equal(chain[0].provider.name, 'mock', 'mock provider in chain');
    });

    it('returns empty chain for unknown model', async () => {
      const chain = await getFallbackChain('unknown-model');
      assert.equal(chain.length, 0, 'empty chain for unknown model');
    });
  });

  describe('tryProviderChain', () => {
    it('returns response from first provider', async () => {
      const chain = [{ provider: mockProvider, model: 'mock-model', entry: null, providerName: 'mock' }];
      const messages = [{ role: 'user', content: 'Hello' }];
      const result = await tryProviderChain(chain, messages);
      assert.equal(result.reply, 'Mock response', 'mock response');
      assert.equal(result.providerName, 'mock', 'provider name');
    });

    it('falls back to next provider on retryable error', async () => {
      const failingProvider = {
        ...mockProvider,
        chat: async () => {
          const err = new Error('Rate limited');
          err.retryable = true;
          throw err;
        }
      };
      const chain = [
        { provider: failingProvider, model: 'failing-model', entry: null, providerName: 'failing' },
        { provider: mockProvider, model: 'mock-model', entry: null, providerName: 'mock' }
      ];
      const messages = [{ role: 'user', content: 'Hello' }];
      const result = await tryProviderChain(chain, messages);
      assert.equal(result.reply, 'Mock response', 'fallback response');
      assert.equal(result.providerName, 'mock', 'fallback provider');
      assert.ok(result.fallback, 'fallback flag set');
    });
  });
});
