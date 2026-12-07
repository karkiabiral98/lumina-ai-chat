'use strict';
/**
 * P3c — the model dropdown label must equal the ACTUALLY-configured model id.
 *
 * Case: GEMINI_MODEL is a known catalog id. listModels() must offer the
 * friendly catalog label ("Gemini 2.5 Flash"), not a mismatched one.
 *
 * Standalone (no server): NODE_ENV='test' makes config/index.js skip dotenv,
 * so .env is never read. gemini.js caches GEMINI_MODEL at require time, so
 * each env case lives in its own test file.
 */
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test'; // skip dotenv (never load .env in tests)
process.env.AI_PROVIDER = 'gemini';
process.env.GEMINI_API_KEY = 'mock-gemini-key';
process.env.GEMINI_MODEL = 'gemini-2.5-flash';
delete process.env.ROUTER_API_KEY;
delete process.env.ROUTER_BASE_URL;
delete process.env.GROQ_API_KEY;
delete process.env.AI_API_KEY;

let listModels;

before(async () => {
  ({ listModels } = require('../src/providers/index.js'));
});

describe('P3c: label of the configured model (known catalog id)', () => {
  it('the configured Gemini model gets its exact catalog label', async () => {
    const models = await listModels();
    assert.equal(models.length, 2, 'non-router mode offers auto + the configured model');
    const entry = models.find((m) => m.id === 'gemini-2.5-flash');
    assert.ok(entry, 'the configured model id must be in the list');
    assert.equal(entry.label, 'Gemini 2.5 Flash', 'label must be the catalog label for this id');
    assert.equal(entry.enabled, true, 'a keyed provider must be enabled');
    assert.equal(entry.vision, true, 'gemini-2.5-flash is a vision model in the catalog');
  });

  it('"auto" resolves to the configured provider, first in the list', async () => {
    const models = await listModels();
    assert.equal(models[0].id, 'auto');
    assert.equal(models[0].label, 'Lumina Auto');
    assert.equal(models[0].provider, 'gemini');
  });
});
