// Provider registry + model catalog.
// Keys are read server-side only; the /api/models endpoint exposes ids and
// availability, never keys.
const config = require('../config');

// Static catalog of the models the UI will offer. `provider` is the registry
// key; `vision: true` marks models that accept image inputs (used by P6).
const MODEL_CATALOG = [
  { id: 'openai/gpt-oss-120b', provider: 'groq', label: 'GPT-OSS 120B (Groq)', vision: false },
  { id: 'llama-3.3-70b-versatile', provider: 'groq', label: 'Llama 3.3 70B (Groq)', vision: false },
  { id: 'openrouter/free', provider: 'openrouter', label: 'OpenRouter Free', vision: false },
  { id: 'openrouter/auto', provider: 'openrouter', label: 'OpenRouter Auto', vision: true },
  { id: 'gemini-2.0-flash', provider: 'gemini', label: 'Gemini 2.0 Flash', vision: true },
  { id: 'gemini-2.5-flash', provider: 'gemini', label: 'Gemini 2.5 Flash', vision: true },
];

const registry = {
  groq: () => require('./groq'),
  openrouter: () => require('./openrouter'),
  gemini: () => require('./gemini'),
};

function getProviderById(id) {
  const factory = registry[id];
  return factory ? factory() : null;
}

// The provider selected via AI_PROVIDER (default). Kept for backwards compat
// with the non-model-picker flow.
function getProvider() {
  return getProviderById(config.aiProvider);
}

function listModels() {
  return MODEL_CATALOG.map(m => {
    const provider = getProviderById(m.provider);
    const enabled = !!(provider && provider.isConfigured());
    return { id: m.id, provider: m.provider, label: m.label, vision: m.vision, enabled };
  });
}

// Resolve the provider module for a given model id from the catalog.
// Falls back to the AI_PROVIDER-selected provider when the model is unknown.
function getProviderForModel(modelId) {
  const entry = MODEL_CATALOG.find(m => m.id === modelId);
  if (!entry) return { provider: getProvider(), model: config.providerModel, entry: null };
  const provider = getProviderById(entry.provider);
  if (!provider) return { provider: null, model: entry.id, entry };
  return { provider, model: entry.id, entry };
}

const GENERIC_PROVIDER_ERROR = 'The AI service is unavailable right now. Please try again later.';

module.exports = { getProvider, getProviderById, getProviderForModel, listModels, GENERIC_PROVIDER_ERROR };
