// Provider registry + model catalog.
// Keys are read server-side only; the /api/models endpoint exposes ids and
// availability, never keys.
const config = require('../config/index.js');
const fs = require('fs');
const path = require('path');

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

// Models allowed through the local router, kept in a config file so the list
// can change without a code change. Loaded once at module load; a missing or
// broken file simply means no extra router models.
const ALLOWLIST_PATH = path.join(__dirname, '..', '..', 'config', 'models.allowlist.json');
let routerAllowlist = [];
try {
  const raw = fs.readFileSync(ALLOWLIST_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  if (Array.isArray(parsed)) routerAllowlist = parsed;
} catch { /* missing or unreadable file -> no extra router models */ }

const routerAllowlistById = new Map(
  routerAllowlist.filter(m => m && m.id).map(m => [m.id, m]),
);

function routerAllowlistEntry(modelId) {
  const item = routerAllowlistById.get(modelId);
  if (!item) return null;
  return {
    id: item.id,
    provider: 'router',
    label: item.display_name || item.id,
    vision: true,
    enabled: true,
  };
}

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
  // Non-router mode (direct provider): skip the hardcoded MODEL_CATALOG in
  // the dropdown. Offer only "auto" (which resolves to the configured env
  // provider's model) plus the configured provider's own model. This keeps
  // the list honest — never advertise a model we cannot actually reach.
  const hasRouterKey = !!(process.env.ROUTER_API_KEY && process.env.ROUTER_BASE_URL);
  if (!hasRouterKey) {
    const providerName = config.aiProvider; // 'groq' | 'gemini' | ...
    const provider = await getProviderById(providerName);
    // The concrete model id we actually wire requests to: the provider's own
    // configured model, else GEMINI_MODEL, else the shared AI_MODEL, else unknown.
    const wireModel = (provider && provider.model) || process.env.GEMINI_MODEL || config.providerModel || 'unknown';
    // P3: the label must describe the model we ACTUALLY wire requests to.
    // Only a catalog entry whose id EXACTLY matches wireModel may supply a
    // friendly label; otherwise show the raw configured id. (Previously a
    // provider-only fallback could label "gemini-2.0-flash" while
    // GEMINI_MODEL pointed at a different model.)
    const catalogEntry = MODEL_CATALOG.find(m => m.provider === providerName && m.id === wireModel)
      || null;
    const label = catalogEntry ? catalogEntry.label : wireModel;
    const vision = catalogEntry ? !!catalogEntry.vision : false;
    const enabled = !!(provider && provider.isConfigured());
    return [
      { id: 'auto', label: 'Lumina Auto', enabled, provider: providerName, vision: true },
      { id: wireModel, label, enabled, provider: providerName, vision },
    ];
  }

  const catalog = await Promise.all(MODEL_CATALOG.map(async (m) => {
    const provider = await getProviderById(m.provider);
    const enabled = !!(provider && provider.isConfigured());
    return { id: m.id, provider: m.provider, label: m.label, vision: m.vision, enabled };
  }));

  // Add allowlisted router models that are not already in the static catalog.
  const knownIds = new Set(catalog.map(m => m.id));
  for (const entry of routerAllowlist) {
    if (!entry || !entry.id || knownIds.has(entry.id)) continue;
    const provider = await getProviderById('router');
    const enabled = !!(provider && provider.isConfigured());
    catalog.push({
      id: entry.id,
      provider: 'router',
      label: entry.display_name || entry.id,
      vision: true,
      enabled,
    });
  }

  return catalog;
}

// Resolve the provider module for a given model id from the catalog.
// Allowlisted router models are recognized too (they are not in the static
// catalog, so they would otherwise count as "unknown"). Unknown ids fall
// back to the AI_PROVIDER-selected provider.
async function getProviderForModel(modelId) {
  const entry = MODEL_CATALOG.find(m => m.id === modelId) || routerAllowlistEntry(modelId);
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
