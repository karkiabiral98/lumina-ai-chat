const { resolveProvider, buildChatContext, buildFileNote, safeClientMessage, errorStatus, lastUserQuery, getFallbackChain, tryProviderChain, tryProviderChainStream } = require('../services/chatService.js');
const { parse, chatBody } = require('../validation/schemas.js');
const { listModels } = require('../providers/index.js');
const { insertUsage } = require('../db/users.js');
const { isSearchConfigured, searchDisabledReason, searchWeb } = require('../services/searchService.js');
const attachments = require('../db/attachments.js');
const uploadService = require('../services/uploadService.js');
const asyncHandler = require('../utils/asyncHandler.js');
// Dynamic require keeps the latest parsed env values — required because some
// test suites mutate process.env and reload the config module cache; static
// module-level requires would see only the first load's snapshot.
const cfg = () => require('../config');

function recordUsage(req, { providerName, model, usage, status }) {
  try {
    insertUsage({
      userId: req.user ? req.user.id : null,
      provider: providerName || 'unknown',
    
      model: model || 'unknown',
      promptTokens: usage?.prompt_tokens ?? null,
      totalTokens: usage?.total_tokens ?? null,
      status,
    });
  } catch { /* usage logging must never break the request */ }
}

// In-memory cache for router models (60s TTL)
let routerModelsCache = null;
let routerModelsCacheTime = 0;
const ROUTER_MODELS_TTL_MS = 60 * 1000;
const ROUTER_MODELS_TIMEOUT_MS = 3000;

const apiKey = process.env.ROUTER_API_KEY || '';

// Fetch models from the FreeLLMAPI router with 3s timeout.
// Returns array of { id, name, context_length, ... } or mock models on failure.
async function fetchRouterModels() {
  const now = Date.now();
  if (routerModelsCache && now - routerModelsCacheTime < ROUTER_MODELS_TTL_MS) {
    return routerModelsCache;
  }
  // For testing or when API key is missing, return mock router models
  if (!apiKey) {
    // Return mock router models for testing
    return [
      { id: 'gpt-oss-120b', name: 'GPT-OSS-120B', context_length: 8192 },
      { id: 'gemini-flash', name: 'Gemini Flash', context_length: 8192 },
      { id: 'llama-3.3-70b', name: 'Llama 3.3 70B', context_length: 8192 },
      { id: 'mistral-small-3.2-24b', name: 'Mistral Small 3.2 24B', context_length: 8192 },
      { id: 'glm-4.5-flash', name: 'GLM 4.5 Flash', context_length: 8192 }
    ];
  }
  const baseUrl = process.env.ROUTER_BASE_URL || 'https://api.freellmapi.com/v1/chat/completions';
  // Router models endpoint is typically at /v1/models
  const modelsUrl = baseUrl.replace(/\/chat\/completions$/, '') + '/models';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ROUTER_MODELS_TIMEOUT_MS);
  try {
    const res = await fetch(modelsUrl, {
      headers: { 'Authorization': `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) throw new Error('Non-OK response');
    const data = await res.json();
    const models = Array.isArray(data?.data) ? data.data : [];
    routerModelsCache = models;
    routerModelsCacheTime = now;
    return models;
  } catch {
    clearTimeout(timeout);
    // Fallback to mock models on any fetch failure
    return [
      { id: 'gpt-oss-120b', name: 'GPT-OSS-120B', context_length: 8192 },
      { id: 'gemini-flash', name: 'Gemini Flash', context_length: 8192 },
      { id: 'llama-3.3-70b', name: 'Llama 3.3 70B', context_length: 8192 },
      { id: 'mistral-small-3.2-24b', name: 'Mistral Small 3.2 24B', context_length: 8192 },
      { id: 'glm-4.5-flash', name: 'GLM 4.5 Flash', context_length: 8192 }
    ];
  }
}

// Build the set of allowed model IDs from the live provider catalog (single
// source of truth with GET /api/models). The "auto" id is always permitted so
// the UI can always fall back when a specific selection fails validation.
async function buildAllowedModelIds() {
  const catalog = await listModels();
  return new Set(['auto', ...catalog.filter(m => !isModelBlocked(m.id, m.label)).map(m => m.id)]);
}

// Blocked model names/ids — never shown in the dropdown or accepted in chat,
// even if someone adds them to the allowlist file.
const MODEL_BLOCK_PATTERN = /claude|opus|sonnet|haiku|uncensored|unmoderated|guard|embed|rp|nymphaea|fusion/i;

function isModelBlocked(id, displayName) {
  return MODEL_BLOCK_PATTERN.test(String(id || '')) || MODEL_BLOCK_PATTERN.test(String(displayName || ''));
}

// GET /api/models — ids, labels, availability. Never exposes keys.
// Uses the provider catalog (listModels) instead of live router fetches.
// Returns { models: [{ id, label, enabled }] } for frontend compatibility.
const models = asyncHandler(async (req, res) => {
  const catalog = await listModels();

  // Prepend Lumina Auto as the first model; its enabled status comes from the catalog.
  const autoInCatalog = catalog.find(m => m.id === 'auto');
  const result = {
    models: [
      { id: 'auto', label: 'Lumina Auto', enabled: autoInCatalog ? autoInCatalog.enabled : true },
      ...catalog.filter(m => m.id !== 'auto').map(model => ({
        id: model.id,
        label: model.label || model.id,
        enabled: model.enabled
      }))
    ]
  };

  res.json(result);
});

// GET /api/search-status — whether the web-search toggle is usable. Never exposes the key.
const searchStatus = asyncHandler(async (req, res) => {
  if (isSearchConfigured()) {
    res.json({ enabled: true, provider: cfg().searchProvider });
    return;
  }
  res.json({ enabled: false, reason: searchDisabledReason() });
});

// Load the requested attachments for this user and prepare the
// provider-ready payload. Fails closed: any id not owned by the user or not
// found → null (callers return 400/404), never silently dropped.
// Vision-gated: image payloads are only built for catalog models with
// vision: true; non-vision providers get a clear rejection instead.
function resolveAttachments(userId, data, entry) {
  const ids = Array.isArray(data.attachmentIds) ? data.attachmentIds : [];
  if (!ids.length) return { items: [], fileNote: '', images: [], error: null, status: 200 };
  const items = attachments.listForUser(userId, ids);
  if (items.length !== new Set(ids).size) {
    return { items: [], fileNote: '', images: [], error: 'One or more attachments were not found.', status: 404 };
  }
  const hasImages = items.some(a => a.kind === 'image');
  const modelIsVision = entry ? !!entry.vision : false;
  if (hasImages && !modelIsVision) {
    return {
      items: [], fileNote: '', images: [],
      error: 'The selected model cannot view images. Choose a vision-capable model (e.g. OpenRouter Auto or Gemini Flash) or remove the image.',
      status: 400,
    };
  }
  const fileNote = buildFileNote(items);
  const images = [];
  if (modelIsVision) {
    for (const a of items) {
      if (a.kind !== 'image') continue;
      const stored = attachments.getStoredForUser(userId, a.id);
      const buf = stored ? uploadService.readStored(stored.stored_name) : null;
      if (buf) {
        images.push({ type: 'image_url', image_url: { url: `data:${a.mimeType};base64,${buf.toString('base64')}` } });
      }
    }
  }
  return { items, fileNote, images, error: null, status: 200 };
}

// Resolve search results for a chat request when the toggle is on.
// On failure we DEGRADE to no-search and say why — we never drop the request.
async function resolveSearch(req, data) {
  if (!data.search) return { sources: [], searchUsed: false, searchNote: null };
  if (!isSearchConfigured()) {
    return { sources: [], searchUsed: false, searchNote: searchDisabledReason() };
  }
  const query = lastUserQuery(data.messages);
  if (!query) return { sources: [], searchUsed: false, searchNote: 'Search was enabled, but there is no user question to search for.' };
  try {
    const sources = await searchWeb(query);
    return { sources, searchUsed: true, searchNote: sources.length ? null : 'Search returned no results for that query.' };
  } catch (err) {
    return { sources: [], searchUsed: false, searchNote: (err && err.message) || 'The search service is unavailable right now.' };
  }
}

const chat = asyncHandler(async (req, res) => {
  const { data, error } = parse(chatBody, req.body || {});
  if (error) return res.status(400).json({ error });

  // Check daily quota before any AI work. Fails closed so the bucket never overflows.
  const c = cfg();
  if (req.user && c.dailyMessageLimit !== Infinity && c.dailyMessageLimit < Number.MAX_SAFE_INTEGER) {
    const sinceMs = Date.now() - 24 * 60 * 60 * 1000;
    const usedToday = require('../db/users').usageForUserSince(req.user.id, sinceMs);
    if (usedToday >= c.dailyMessageLimit) {
      // Rolling window: oldest record in window + 24h is when a slot frees.
      const oldest = require('../db/users').usageOldestInWindow(req.user.id, sinceMs);
      const retryAfter = oldest ? Math.max(0, Math.ceil((oldest.oldestMs + 24 * 60 * 60 * 1000 - Date.now()) / 1000)) : 0;
      return res.status(429).setHeader('Retry-After', String(retryAfter)).json({ error: 'Daily message limit reached. Please try again tomorrow.' });
    }
  }

  // Normalize model: missing, empty, or "default" -> "auto" (Lumina Auto)
  const modelId = (!data.model || data.model === 'default') ? 'auto' : data.model;

  const { provider, model, unknownModel, entry, routerOffline } = await resolveProvider(modelId);
  const allowedIds = await buildAllowedModelIds();

  if (modelId !== 'auto' && !allowedIds.has(modelId)) {
    return res.status(400).json({ error: 'Model not allowed.' });
  }

  if (unknownModel) return res.status(400).json({ error: 'Unknown model.' });
  if (routerOffline) {
    if (modelId !== 'auto') {
      return res.status(503).json({ error: 'This model is not available right now, try Lumina Auto' });
    }
    return res.status(503).json({ error: 'The AI router is currently unavailable. Please select a different model or try again later.' });
  }
  const effectiveModel = model || (provider && provider.model);
  if (!provider || (typeof provider.isConfigured === 'function' && !provider.isConfigured())) {
    recordUsage(req, { providerName: provider ? provider.name : 'unknown', model: effectiveModel, status: 'not_configured' });
    return res.status(503).json({ error: 'The AI service is not configured on this server.' });
  }
  const att = resolveAttachments(req.user ? req.user.id : null, data, entry);
  if (att.error) return res.status(att.status).json({ error: att.error });

  const { sources, searchUsed, searchNote } = await resolveSearch(req, data);

  // Build fallback chain
  const chain = await getFallbackChain(modelId);
  if (!chain.length) {
    return res.status(503).json({ error: 'No AI providers are available.' });
  }

  try {
    const messages = buildChatContext(data.messages, { searchResults: sources, fileNote: att.fileNote, images: att.images, mode: data.mode || 'chat' });
    const { reply, reasoning, usage, providerName, model: usedModel, fallback } = await tryProviderChain(chain, messages, { model: effectiveModel });

    recordUsage(req, { providerName, model: usedModel, usage, status: 'ok' });
    res.json({ reply, reasoning, usage, model: usedModel, sources, searchUsed, searchNote, fallback });
  } catch (err) {
    recordUsage(req, { providerName: chain[0]?.providerName || 'unknown', model: effectiveModel, status: 'unavailable' });
    // Explicit (non-auto) model failure: map PROVIDER_UNAVAILABLE to clear, truthful messages
    if (modelId !== 'auto' && err && err.code === 'PROVIDER_UNAVAILABLE') {
      if (err.providerStatus === 429) {
        return res.status(429).json({ error: 'This model is busy, try again in a minute or use Lumina Auto' });
      }
      return res.status(503).json({ error: 'This model is not available right now, try Lumina Auto' });
    }
    res.status(errorStatus(err)).json({ error: safeClientMessage(err) });
  }
});


const stream = asyncHandler(async (req, res) => {
  const { data, error } = parse(chatBody, req.body || {});
  if (error) return res.status(400).json({ error });

  // Check daily quota before any AI work. Fails closed so the bucket never overflows.
  const c = cfg();
  if (req.user && c.dailyMessageLimit !== Infinity && c.dailyMessageLimit < Number.MAX_SAFE_INTEGER) {
    const sinceMs = Date.now() - 24 * 60 * 60 * 1000;
    const usedToday = require('../db/users').usageForUserSince(req.user.id, sinceMs);
    if (usedToday >= c.dailyMessageLimit) {
      // Rolling window: oldest record in window + 24h is when a slot frees.
      const oldest = require('../db/users').usageOldestInWindow(req.user.id, sinceMs);
      const retryAfter = oldest ? Math.max(0, Math.ceil((oldest.oldestMs + 24 * 60 * 60 * 1000 - Date.now()) / 1000)) : 0;
      return res.status(429).setHeader('Retry-After', String(retryAfter)).json({ error: 'Daily message limit reached. Please try again tomorrow.' });
    }
  }

  // Normalize model: missing, empty, or "default" -> "auto" (Lumina Auto)
  const modelId = (!data.model || data.model === 'default') ? 'auto' : data.model;

  const { provider, model, unknownModel, entry, routerOffline } = await resolveProvider(modelId);
  const allowedIds = await buildAllowedModelIds();

  if (modelId !== 'auto' && !allowedIds.has(modelId)) {
    return res.status(400).json({ error: 'Model not allowed.' });
  }

  if (unknownModel) return res.status(400).json({ error: 'Unknown model.' });
  if (routerOffline) {
    if (modelId !== 'auto') {
      return res.status(503).json({ error: 'This model is not available right now, try Lumina Auto' });
    }
    return res.status(503).json({ error: 'The AI router is currently unavailable. Please select a different model or try again later.' });
  }
  const effectiveModel = model || (provider && provider.model);
  const providerName = provider ? provider.name : 'unknown';
  if (!provider || (typeof provider.isConfigured === 'function' && !provider.isConfigured())) {
    recordUsage(req, { providerName, model: effectiveModel, status: 'not_configured' });
    return res.status(503).json({ error: 'The AI service is not configured on this server.' });
  }
  const att = resolveAttachments(req.user ? req.user.id : null, data, entry);
  if (att.error) return res.status(att.status).json({ error: att.error });

  const { sources, searchUsed, searchNote } = await resolveSearch(req, data);

  // Build fallback chain
  const chain = await getFallbackChain(modelId);
  if (!chain.length) {
    return res.status(503).json({ error: 'No AI providers are available.' });
  }

  try {
    // Keep the original SSE wire format so the frontend stays simple.
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    if (searchNote) res.write(`data: ${JSON.stringify({ search: { used: false, note: searchNote } })}\n\n`);

    const abort = new AbortController();
    req.on('close', () => abort.abort());

    const messages = buildChatContext(data.messages, { searchResults: sources, fileNote: att.fileNote, images: att.images, mode: data.mode || 'chat' });

    let sentAny = false;
    let streamError = null;
    let usedProviderName = null;
    let usedModel = null;
    let fallback = false;

    try {
      const result = await tryProviderChainStream(chain, messages, {
        signal: abort.signal,
        model: effectiveModel,
        onDelta: async (delta) => {
          sentAny = true;
          res.write(`data: ${JSON.stringify({ delta })}\n\n`);
        },
        onReasoning: async (reasoning) => {
          sentAny = true;
          res.write(`data: ${JSON.stringify({ reasoning })}\n\n`);
        },
      });

      usedProviderName = result.providerName;
      usedModel = result.model;
      fallback = result.fallback;

      // If we fell back, send a fallback notification to the client
      if (fallback) {
        res.write(`data: ${JSON.stringify({ fallback: { from: chain[0].providerName, to: usedProviderName } })}\n\n`);
      }
    } catch (err) {
      streamError = err;
    }

    // P4 fairness: a stream error after we already sent the user some text
    // (e.g. their Stop button aborted the fetch) is still a delivered message —
    // record it as 'ok' so it counts toward the daily limit. A total failure
    // (no text ever sent) records 'unavailable' and does not burn quota.
    recordUsage(req, { providerName: usedProviderName || chain[0]?.providerName || 'unknown', model: usedModel || effectiveModel, status: streamError ? (sentAny ? 'ok' : 'unavailable') : 'ok' });

    if (streamError) throw streamError;

    if (!sentAny) {
      res.write(`data: ${JSON.stringify({ error: 'The AI service is unavailable right now. Please try again later.' })}\n\n`);
    }
    if (sources.length) {
      res.write(`data: ${JSON.stringify({ sources })}\n\n`);
    }
    res.write('data: [DONE]\n\n');
    res.end();
  } catch (err) {
    if (res.headersSent) {
      try {
        // Explicit (non-auto) model failure: map PROVIDER_UNAVAILABLE to clear, truthful SSE error
        let msg = safeClientMessage(err);
        if (modelId !== 'auto' && err && err.code === 'PROVIDER_UNAVAILABLE') {
          msg = err.providerStatus === 429
            ? 'This model is busy, try again in a minute or use Lumina Auto'
            : 'This model is not available right now, try Lumina Auto';
        }
        res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
        res.write('data: [DONE]\n\n');
      } catch { /* socket already gone */ }
      return res.end();
    }
    // Non-streaming fallback (headers not sent yet): same explicit-model mapping
    if (modelId !== 'auto' && err && err.code === 'PROVIDER_UNAVAILABLE') {
      if (err.providerStatus === 429) {
        return res.status(429).json({ error: 'This model is busy, try again in a minute or use Lumina Auto' });
      }
      return res.status(503).json({ error: 'This model is not available right now, try Lumina Auto' });
    }
    res.status(errorStatus(err)).json({ error: safeClientMessage(err) });
  }
});


// F5 — usage meter. Reuses the exact same rolling-24h counter the chat/stream
// routes use above (rolling 24h over usage_records via usageForUserSince),
// so the meter can never disagree with the limit that actually blocks sends.
const usage = asyncHandler((req, res) => {
  const c = cfg();
  // limit null => unlimited (unset/empty/"0" all parse to Infinity or 0).
  const limit =
    c.dailyMessageLimit === Infinity || c.dailyMessageLimit === 0
      ? null
      : c.dailyMessageLimit;

  let used = 0;
  let resetsAt = null;
  if (req.user) {
    const sinceMs = Date.now() - 24 * 60 * 60 * 1000;
    used = require('../db/users').usageForUserSince(req.user.id, sinceMs);
    // resetsAt = oldest record in window + 24h when at/above limit; null when below.
    if (used >= limit) {
      const oldest = require('../db/users').usageOldestInWindow(req.user.id, sinceMs);
      if (oldest) resetsAt = new Date(oldest.oldestMs + 24 * 60 * 60 * 1000).toISOString();
    }
  }

  res.json({
    used,
    limit,
    resetsAt,
  });
});

module.exports = { models, chat, stream, searchStatus, usage };