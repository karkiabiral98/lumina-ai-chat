const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { tryProviderChainStream } = require('../src/services/chatService.js');

// Mock provider that supports abort signal
const createAbortableMockProvider = (delayMs = 10) => ({
  name: 'abortable-mock',
  model: 'abortable-model',
  isConfigured: () => true,
  stream: async (messages, opts = {}) => {
    const { onDelta, signal } = opts;
    let aborted = false;
    let deltaCount = 0;
    let reply = '';

    // Simulate streaming with small delays between deltas.
    // Contract (matches openaiCompat.js:150-151, 171-172): on external abort
    // the provider STOPS and returns {aborted: true}, it does not throw.
    for (let i = 1; i <= 10; i++) {
      // Check for abort before each delta
      if (signal && signal.aborted) {
        aborted = true;
        break;
      }

      // Wait for delayMs, or until the signal aborts
      if (signal) {
        await new Promise(resolve => {
          const timeout = setTimeout(resolve, delayMs);
          const onAbort = () => { clearTimeout(timeout); resolve(); };
          if (signal.aborted) onAbort();
          else signal.addEventListener('abort', onAbort, { once: true });
        });
      } else {
        await new Promise(resolve => setTimeout(resolve, delayMs));
      }

      if (signal && signal.aborted) {
        aborted = true;
        break;
      }

      deltaCount++;
      if (typeof onDelta === 'function') {
        await onDelta(`Delta ${deltaCount} `);
      }
      reply += `Delta ${deltaCount} `;
    }

    return {
      reply,
      sentAny: deltaCount > 0,
      aborted,
      usage: { prompt_tokens: 5, total_tokens: deltaCount * 2 }
    };
  }
});

describe('F1: tryProviderChainStream abort signal propagation', () => {
  it('abort signal reaches provider and returns aborted:true', async () => {
    const provider = createAbortableMockProvider(5); // 5ms per delta
    const chain = [{ provider, model: 'abortable-model', entry: null, providerName: 'abortable' }];
    const messages = [{ role: 'user', content: 'Test abort' }];

    const abort = new AbortController();

    // Abort immediately
    abort.abort();

    const result = await tryProviderChainStream(chain, messages, {
      onDelta: () => {},
      onReasoning: () => {}
    }, { signal: abort.signal });

    assert.ok(result.aborted === true, 'should return aborted:true when signal aborted before start');
    assert.equal(result.sentAny, false, 'sentAny should be false');
  });

  it('abort signal mid-stream stops provider and returns partial', async () => {
    const provider = createAbortableMockProvider(10); // 10ms per delta
    const chain = [{ provider, model: 'abortable-model', entry: null, providerName: 'abortable' }];
    const messages = [{ role: 'user', content: 'Test mid-stream abort' }];

    const abort = new AbortController();
    let deltaCount = 0;

    // Start the stream, then abort after a short delay
    const promise = tryProviderChainStream(chain, messages, {
      onDelta: () => { deltaCount++; },
      onReasoning: () => {}
    }, { signal: abort.signal });

    // Wait until at least 2 deltas are actually emitted so the abort lands
    // genuinely mid-stream, not on a pre-abort. Bounded so the test can't
    // hang under load; on a fast machine we still abort long before the
    // provider's 10 deltas could finish (10ms each = 100ms total).
    const deadline = Date.now() + 500;
    while (deltaCount < 2 && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    abort.abort();

    const result = await promise;

    assert.ok(result.aborted === true, 'should return aborted:true');
    assert.ok(deltaCount >= 2, `some deltas processed before abort, got ${deltaCount}`);
    assert.ok(deltaCount < 10, 'stream must stop early, not run to completion');
    assert.ok(result.sentAny, 'sentAny should be true when deltas were sent');
  });

  it('normal stream without abort completes fully', async () => {
    const provider = createAbortableMockProvider(2); // fast
    const chain = [{ provider, model: 'abortable-model', entry: null, providerName: 'abortable' }];
    const messages = [{ role: 'user', content: 'Test normal' }];

    const result = await tryProviderChainStream(chain, messages, {
      onDelta: () => {},
      onReasoning: () => {}
    }, { signal: new AbortController().signal });

    assert.ok(result.aborted !== true, 'should not be aborted');
    assert.ok(result.sentAny, 'sentAny should be true');
    assert.ok(result.reply.length > 20, 'should have full reply');
  });
});