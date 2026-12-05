'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

// Set up env BEFORE importing modules
process.env.NODE_ENV = 'test';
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

// Helper to create a proper mock Response with text() and clone()
function createMockResponse(status, bodyText) {
  let consumed = false;
  const response = {
    ok: status >= 200 && status < 300,
    status,
    text: async () => {
      if (consumed) throw new Error('Body already consumed');
      consumed = true;
      return bodyText;
    },
    clone() {
      return createMockResponse(status, bodyText);
    },
    json: async () => JSON.parse(bodyText),
  };
  return response;
}

describe('Provider Error Logging - Safe Excerpt', () => {

  it('400 with JSON error containing fake key logs status and message but NOT the fake key or user text', async () => {
    const fakeKey = 'AIzaSyFakeKeyForTesting1234567890';
    const userMessage = 'This is the user private message content';
    const errorBody = JSON.stringify({
      error: {
        message: `Invalid API key: ${fakeKey}. Request failed.`,
        code: 'INVALID_ARGUMENT'
      }
    });

    global.fetch = async () => createMockResponse(400, errorBody);

    const provider = createOpenAICompatProvider({
      name: 'gemini',
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      model: 'gemini-2.0-flash',
      apiKey: 'test-key',
    });

    resetConsoleErrorCalls();
    try {
      await provider.chat([{ role: 'user', content: userMessage }]);
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.code === 'PROVIDER_UNAVAILABLE');
      assert.equal(err.providerStatus, 400);
    }

    // Give the async logging a moment to run
    await new Promise(r => setTimeout(r, 50));

    // Check console.error was called with safe log (2 lines: sync + async)
    assert.ok(consoleErrorCalls.length >= 2, `Expected at least 2 log lines, got ${consoleErrorCalls.length}: ${JSON.stringify(consoleErrorCalls)}`);
    // Find the enhanced log line (contains model= and error=)
    const logLine = consoleErrorCalls.find(l => l.includes('model=') && l.includes('error='));
    assert.ok(logLine, `Enhanced log should mention model and error: ${JSON.stringify(consoleErrorCalls)}`);

    // Should include the status
    assert.ok(logLine.includes('400'), 'Log should include status 400');

    // Should include the model name
    assert.ok(logLine.includes('model=gemini-2.0-flash'), 'Log should include model name');

    // Should include the error message (truncated/redacted)
    assert.ok(logLine.includes('Invalid API key'), 'Log should include error message');
    assert.ok(logLine.includes('code=INVALID_ARGUMENT'), 'Log should include error code');

    // Should NOT include the fake API key
    assert.ok(!logLine.includes(fakeKey), `Log must NOT include fake key: ${logLine}`);

    // Should NOT include the user's message text
    assert.ok(!logLine.includes(userMessage), `Log must NOT include user message: ${logLine}`);

    // Should have redacted the key-like string
    assert.ok(logLine.includes('[REDACTED]'), 'Key-like string should be redacted');
  });

  it('400 with non-JSON error body logs status and safe excerpt', async () => {
    const errorBody = 'Plain text error with a long token a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8 that should be redacted';
    global.fetch = async () => createMockResponse(400, errorBody);

    const provider = createOpenAICompatProvider({
      name: 'gemini',
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      model: 'gemini-2.0-flash',
      apiKey: 'test-key',
    });

    resetConsoleErrorCalls();
    try {
      await provider.chat([{ role: 'user', content: 'Hello' }]);
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.code === 'PROVIDER_UNAVAILABLE');
    }

    await new Promise(r => setTimeout(r, 50));

    const logLine = consoleErrorCalls.find(l => l.includes('model=') && l.includes('error='));
    assert.ok(logLine, `Enhanced log should mention model and error: ${JSON.stringify(consoleErrorCalls)}`);

    // Should include status and model
    assert.ok(logLine.includes('400'), 'Log should include status');
    assert.ok(logLine.includes('model=gemini-2.0-flash'), 'Log should include model');

    // Should include truncated error text
    assert.ok(logLine.includes('Plain text error'), 'Log should include error text');

    // Should NOT include the long hex token (redacted)
    assert.ok(!logLine.includes('a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8'), 'Long hex token should be redacted');
    assert.ok(logLine.includes('[REDACTED]'), 'Redacted marker should appear');
  });

  it('stream error also logs safe excerpt', async () => {
    const fakeKey = 'sk-FakeOpenAIKeyForTesting1234567890';
    const errorBody = JSON.stringify({
      error: {
        message: `Authentication failed for key ${fakeKey}`,
        code: 'UNAUTHENTICATED'
      }
    });

    global.fetch = async () => createMockResponse(401, errorBody);

    const provider = createOpenAICompatProvider({
      name: 'gemini',
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      model: 'gemini-2.0-flash',
      apiKey: 'test-key',
    });

    resetConsoleErrorCalls();
    try {
      await provider.stream(
        [{ role: 'user', content: 'Stream test' }],
        { onDelta: async () => {}, onReasoning: async () => {} }
      );
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err.code === 'PROVIDER_UNAVAILABLE');
    }

    await new Promise(r => setTimeout(r, 50));

    const logLine = consoleErrorCalls.find(l => l.includes('model=') && l.includes('error='));
    assert.ok(logLine, `Enhanced log should mention model and error: ${JSON.stringify(consoleErrorCalls)}`);

    // Should include status and model
    assert.ok(logLine.includes('401'), 'Log should include status');
    assert.ok(logLine.includes('model=gemini-2.0-flash'), 'Log should include model');

    // Should include error message
    assert.ok(logLine.includes('Authentication failed'), 'Log should include error message');
    assert.ok(logLine.includes('code=UNAUTHENTICATED'), 'Log should include error code');

    // Should NOT include the fake key
    assert.ok(!logLine.includes(fakeKey), `Log must NOT include fake key: ${logLine}`);
    assert.ok(logLine.includes('[REDACTED]'), 'Redacted marker should appear');
  });
});