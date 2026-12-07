'use strict';
/**
 * P3c — the model dropdown label must equal the ACTUALLY-configured model id.
 *
 * Case: GEMINI_MODEL is a custom id that is NOT in the static catalog.
 * listModels() must show the raw configured id as the label — it must never
 * fall back to another catalog entry's friendly name (the old bug: GEMINI_MODEL
 * pointed at a different model while the dropdown said "Gemini 2.0 Flash").
 *
 * Standalone (no server): NODE_ENV='test' makes config/index.js skip dotenv.
 * gemini.js caches GEMINI_MODEL at require time, so each env case is a file.
 */
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test'; // skip dotenv (never load .env in tests)
process.env.AI_PROVIDER = 'gemini';
process.env.GEMINI_API_KEY = 'mock-gemini-key';
process.env.GEMINI_MODEL = 'gemini-flash-exp'; // NOT in MODEL_CATALOG
delete process.env.ROUTER_API_KEY;
delete process.env.ROUTER_BASE_URL;
delete process.env.GROQ_API_KEY;
delete process.env.AI_API_KEY;

let listModels;

before(async () => {
  ({ listModels } = require('../src/providers/index.js'));
});

describe('P3c: label of the configured model (unknown catalog id)', () => {
  it('an unlisted model id keeps the raw id as its label — no mismatched name', async () => {
    const models = await listModels();
    const entry = models.find((m) => m.id === 'gemini-flash-exp');
    assert.ok(entry, 'the configured model id must be in the list');
    assert.equal(entry.label, 'gemini-flash-exp', 'label must be the raw configured id');
    assert.notEqual(entry.label, 'Gemini 2.0 Flash', 'must NOT borrow another catalog entry\'s label');
    assert.equal(entry.enabled, true, 'a keyed provider must be enabled');
    assert.equal(entry.vision, false, 'an unknown id must not claim a catalog vision flag');
  });
});
