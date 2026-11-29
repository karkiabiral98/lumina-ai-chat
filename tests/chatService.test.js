const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const { buildChatContext, buildSystemPrompt, resolveProvider, getFallbackChain, tryProviderChain } = require('../src/services/chatService.js');
const { buildSearchContext } = require('../src/services/searchService.js');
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

    it('includes BS date line with both English and Devanagari', () => {
      const prompt = buildSystemPrompt();
      assert.ok(prompt.includes('Today\'s Nepali (BS) date:'), 'has BS date line');
      // BS date format: "2083 Mangsir 11, Friday (२०८३ Mangsir ११, शुक्रबार)"
      // Check that it has the English part and Devanagari part in parentheses
      assert.ok(prompt.includes('Today\'s Nepali (BS) date:'), 'has BS date line');
      assert.ok(/Today's Nepali \(BS\) date: \d{4} [A-Za-z]+ \d+, [A-Za-z]+ \([ऀ-ॿ]+/.test(prompt), 'BS date has Devanagari in parentheses');
    });

    it('includes Nepal vocabulary names (Lok Sewa Aayog, Nayab Subba, etc.)', () => {
      const prompt = buildSystemPrompt();
      assert.ok(prompt.includes('Lok Sewa Aayog'), 'has Lok Sewa Aayog');
      assert.ok(prompt.includes('Nayab Subba'), 'has Nayab Subba');
      assert.ok(prompt.includes('Kharidar'), 'has Kharidar');
      assert.ok(prompt.includes('Section Officer'), 'has Section Officer');
      assert.ok(prompt.includes('Bikram Sambat'), 'has Bikram Sambat');
    });

    it('includes "not sure -> point to official source" rule', () => {
      const prompt = buildSystemPrompt();
      assert.ok(prompt.includes('not sure') || prompt.includes('If unsure'), 'has unsure/point to source rule');
      assert.ok(prompt.includes('official source') || prompt.includes('Lok Sewa Aayog official'), 'points to official source');
    });

    it('includes "ask one clarifying question" rule', () => {
      const prompt = buildSystemPrompt();
      assert.ok(prompt.includes('ONE') || prompt.includes('one'), 'has ONE/one in rule');
      assert.ok(prompt.includes('clarifying') || prompt.includes('clarify'), 'has clarifying question');
    });

    it('has no stale digits (no Rs/NPR amounts, no marks patterns)', () => {
      const prompt = buildSystemPrompt();
      // No specific amounts like "Rs 500", "NPR 1000", "50 marks", "100 marks", etc.
      assert.ok(!/\bRs\s*\d+/.test(prompt), 'no Rs with amount');
      assert.ok(!/\bNPR\s*\d+/.test(prompt), 'no NPR with amount');
      assert.ok(!/\b\d+\s*marks?\b/i.test(prompt), 'no marks amounts');
      assert.ok(!/\b\d+\s*percent\b/i.test(prompt), 'no percent amounts');
    });

    it('prompt file is within size limits (≤30 lines, ≤400 words)', () => {
      const fs = require('fs');
      const path = require('path');
      const promptPath = path.join(__dirname, '..', 'config', 'system-prompt.md');
      const content = fs.readFileSync(promptPath, 'utf8');
      const lines = content.trim().split('\n').length;
      const words = content.trim().split(/\s+/).length;
      assert.ok(lines <= 30, `prompt has ${lines} lines (max 30)`);
      assert.ok(words <= 400, `prompt has ${words} words (max 400)`);
    });

    it('uses fallback when config/system-prompt.md is missing', () => {
      // This test verifies the fallback behavior by temporarily moving the file
      const fs = require('fs');
      const path = require('path');
      const promptPath = path.join(__dirname, '..', 'config', 'system-prompt.md');
      const backupPath = promptPath + '.bak';

      // Backup the file
      fs.renameSync(promptPath, backupPath);

      // Need to reload the module to pick up the missing file
      // Since require caches, we test the fallback constant directly
      const chatService = require('../src/services/chatService.js');
      // The fallback should contain the key phrases
      const fallbackPrompt = chatService.buildSystemPrompt();
      assert.ok(fallbackPrompt.includes('Lumina, a helpful and honest AI assistant'), 'fallback has identity');
      assert.ok(fallbackPrompt.includes('Nepali in Devanagari'), 'fallback has Nepali language');
      assert.ok(fallbackPrompt.includes('not sure') || fallbackPrompt.includes('If unsure'), 'fallback has unsure rule');
      assert.ok(fallbackPrompt.includes('ONE') || fallbackPrompt.includes('one'), 'fallback has clarifying question rule');

      // Restore the file
      fs.renameSync(backupPath, promptPath);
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
