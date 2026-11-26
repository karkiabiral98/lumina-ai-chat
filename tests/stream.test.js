const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const { tryProviderChainStream } = require('../src/services/chatService.js');
const providers = require('../src/providers/index.js');

// Mock provider for testing
const mockProvider = {
  name: 'mock',
  model: 'mock-model',
  isConfigured: () => true,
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

describe('Streaming Chat Service', () => {
  describe('tryProviderChainStream', () => {
    it('handles empty stream correctly', async () => {
      const emptyProvider = {
        ...mockProvider,
        stream: async (messages, opts) => ({
          reply: '',
          sentAny: false,
          aborted: false
        })
      };
      const chain = [{ provider: emptyProvider, model: 'empty-model', entry: null, providerName: 'empty' }];
      const messages = [{ role: 'user', content: 'Hello' }];

      // This should not throw an error for empty stream
      const result = await tryProviderChainStream(chain, messages, {
        onDelta: () => {},
        onReasoning: () => {}
      });
      assert.ok(result, 'should return result even for empty stream');
    });

    it('handles long stream with many deltas', async () => {
      const longProvider = {
        ...mockProvider,
        stream: async (messages, opts) => {
          let deltaCount = 0;
          const deltas = [];

          // Simulate a long stream with many small deltas
          for (let i = 0; i < 10; i++) {
            deltas.push(`Part ${i+1} of the long response. `);
          }

          // Mock the stream handlers
          const onDelta = opts.onDelta;
          for (const delta of deltas) {
            await onDelta(delta);
            deltaCount++;
          }

          return {
            reply: deltas.join(''),
            reasoning: 'Mock reasoning',
            usage: { prompt_tokens: 10, total_tokens: 20 }
          };
        }
      };

      let receivedDeltas = [];
      const chain = [{ provider: longProvider, model: 'long-model', entry: null, providerName: 'long' }];
      const messages = [{ role: 'user', content: 'Hello' }];

      await tryProviderChainStream(chain, messages, {
        onDelta: (delta) => {
          receivedDeltas.push(delta);
        },
        onReasoning: () => {}
      });

      assert.equal(receivedDeltas.length, 10, 'should receive all deltas');
      assert.equal(receivedDeltas.join(''), 'Part 1 of the long response. Part 2 of the long response. Part 3 of the long response. Part 4 of the long response. Part 5 of the long response. Part 6 of the long response. Part 7 of the long response. Part 8 of the long response. Part 9 of the long response. Part 10 of the long response. ', 'should receive complete response');
    });

    it('handles reasoning-only stream', async () => {
      const reasoningProvider = {
        ...mockProvider,
        stream: async (messages, opts) => {
          // Simulate a stream with only reasoning
          await opts.onReasoning('Reasoning part 1');
          await opts.onReasoning('Reasoning part 2');

          return {
            reply: '',
            reasoning: 'Complete reasoning',
            usage: { prompt_tokens: 10, total_tokens: 20 }
          };
        }
      };

      let receivedReasoning = [];
      const chain = [{ provider: reasoningProvider, model: 'reasoning-model', entry: null, providerName: 'reasoning' }];
      const messages = [{ role: 'user', content: 'Hello' }];

      await tryProviderChainStream(chain, messages, {
        onDelta: () => {},
        onReasoning: (reasoning) => {
          receivedReasoning.push(reasoning);
        }
      });

      assert.equal(receivedReasoning.length, 2, 'should receive all reasoning parts');
      assert.equal(receivedReasoning.join(''), 'Reasoning part 1Reasoning part 2', 'should receive complete reasoning');
    });

    it('handles early-ended stream', async () => {
      const earlyProvider = {
        ...mockProvider,
        stream: async (messages, opts) => {
          // Simulate an early-ended stream with no content
          return {
            reply: '',
            sentAny: false,
            aborted: false
          };
        }
      };

      const chain = [{ provider: earlyProvider, model: 'early-model', entry: null, providerName: 'early' }];
      const messages = [{ role: 'user', content: 'Hello' }];

      // This should not throw an error for early-ended stream
      const result = await tryProviderChainStream(chain, messages, {
        onDelta: () => {},
        onReasoning: () => {}
      });

      assert.ok(result, 'should return result even for early-ended stream');
    });
  });
});