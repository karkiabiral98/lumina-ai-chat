// Provider registry + model catalog.
// Keys are read server-side only; the /api/models endpoint exposes ids and
// availability, never keys.
const config = require('../config/index.js');

// Static catalog of the models the UI will offer. `provider` is the registry
// key; `vision: true` marks models that accept image inputs (used by P6).
// "Lumina Auto" (id: "auto") is the first entry — it uses the FreeLLMAPI router.
const MODEL_CATALOG = [
  { id: 'auto', provider: 'router', label: 'Lumina Auto', vision: true },
  { id: 'openai/gpt-oss-120b', provider: 'groq', label: 'GPT-OSS 120B (Groq)', vision: false },
  { id: 'openrouter/free', provider: 'openrouter', label: 'OpenRouter Free', vision: false },
  { id: 'openrouter/auto', provider: 'openrouter', label: 'OpenRouter Auto', vision: true },
  { id: 'gemini-2.0-flash', provider: 'gemini', label: 'Gemini 2.0 Flash', vision: true },
  { id: 'gemini-2.5-flash', provider: 'gemini', label: 'Gemini 2.5 Flash', vision: true },
];

const registry = {
  router: () => import('./router.js').then(m => m.default),
  groq: () => import('./groq.js').then(m => m.default),
  openrouter: () => import('./openrouter.js').then(m => m.default),
  gemini: () => import('./gemini.js').then(m => m.default),
};

async function getProviderById(id) {
  const factory = registry[id];
  return factory ? factory() : null;
}

// The provider selected via AI_PROVIDER (default). Kept for backwards compat
// with the non-model-picker flow.
async function getProvider() {
  return getProviderById(config.aiProvider);
}

async function listModels() {
  const catalog = await Promise.all(MODEL_CATALOG.map(async (m) => {
    const provider = await getProviderById(m.provider);
    const enabled = !!(provider && provider.isConfigured());
    return { id: m.id, provider: m.provider, label: m.label, vision: m.vision, enabled };
  }));
  return catalog;
}

// Resolve the provider module for a given model id from the catalog.
// Falls back to the AI_PROVIDER-selected provider when the model is unknown.
async function getProviderForModel(modelId) {
  const entry = MODEL_CATALOG.find(m => m.id === modelId);
  if (!entry) {
    const provider = await getProvider();
    return { provider, model: config.providerModel, entry: null };
  }
  const provider = await getProviderById(entry.provider);
  if (!provider) return { provider: null, model: entry.id, entry };
  return { provider, model: entry.id, entry };
}

const GENERIC_PROVIDER_ERROR = 'The AI service is unavailable right now. Please try again later.';

module.exports = { getProvider, getProviderById, getProviderForModel, listModels, GENERIC_PROVIDER_ERROR };