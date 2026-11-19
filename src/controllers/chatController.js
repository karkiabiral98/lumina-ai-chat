const { resolveProvider, buildChatContext, buildFileNote, safeClientMessage, errorStatus, lastUserQuery } = require('../services/chatService');
const { parse, chatBody } = require('../validation/schemas');
const { insertUsage } = require('../db/users');
const { isSearchConfigured, searchDisabledReason, searchWeb } = require('../services/searchService');
const attachments = require('../db/attachments');
const uploadService = require('../services/uploadService');
const asyncHandler = require('../utils/asyncHandler');

const { listModels } = require('../providers');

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

// GET /api/models — ids, labels, availability. Never exposes keys.
const models = asyncHandler(async (req, res) => {
  res.json({ models: listModels() });
});

// GET /api/search-status — whether the web-search toggle is usable. Never exposes the key.
const searchStatus = asyncHandler(async (req, res) => {
  if (isSearchConfigured()) {
    res.json({ enabled: true, provider: require('../config').searchProvider });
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

  const { provider, model, unknownModel, entry } = resolveProvider(data.model);
  if (unknownModel) return res.status(400).json({ error: 'Unknown model.' });
  const effectiveModel = model || (provider && provider.model);
  if (!provider || (typeof provider.isConfigured === 'function' && !provider.isConfigured())) {
    recordUsage(req, { providerName: provider ? provider.name : 'unknown', model: effectiveModel, status: 'not_configured' });
    return res.status(503).json({ error: 'The AI service is not configured on this server.' });
  }
  const att = resolveAttachments(req.user ? req.user.id : null, data, entry);
  if (att.error) return res.status(att.status).json({ error: att.error });

  const { sources, searchUsed, searchNote } = await resolveSearch(req, data);
  try {
    const { reply, reasoning, usage } = await provider.chat(
      buildChatContext(data.messages, { searchResults: sources, fileNote: att.fileNote, images: att.images }),
      { model },
    );
    recordUsage(req, { providerName: provider.name, model: effectiveModel, usage, status: 'ok' });
    res.json({ reply, reasoning, usage, model: effectiveModel, sources, searchUsed, searchNote });
  } catch (err) {
    recordUsage(req, { providerName: provider.name, model: effectiveModel, status: 'unavailable' });
    res.status(errorStatus(err)).json({ error: safeClientMessage(err) });
  }
});


const stream = asyncHandler(async (req, res) => {
  const { data, error } = parse(chatBody, req.body || {});
  if (error) return res.status(400).json({ error });

  const { provider, model, unknownModel, entry } = resolveProvider(data.model);
  if (unknownModel) return res.status(400).json({ error: 'Unknown model.' });
  const effectiveModel = model || (provider && provider.model);
  const providerName = provider ? provider.name : 'unknown';
  if (!provider || (typeof provider.isConfigured === 'function' && !provider.isConfigured())) {
    recordUsage(req, { providerName, model: effectiveModel, status: 'not_configured' });
    return res.status(503).json({ error: 'The AI service is not configured on this server.' });
  }
  const att = resolveAttachments(req.user ? req.user.id : null, data, entry);
  if (att.error) return res.status(att.status).json({ error: att.error });

  const { sources, searchUsed, searchNote } = await resolveSearch(req, data);

  try {
    // Keep the original SSE wire format so the frontend stays simple.
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    if (searchNote) res.write(`data: ${JSON.stringify({ search: { used: false, note: searchNote } })}\n\n`);

    const abort = new AbortController();
    req.on('close', () => abort.abort());

    let sentAny = false;
    let streamError = null;
    try {
      await provider.stream(
        buildChatContext(data.messages, { searchResults: sources, fileNote: att.fileNote, images: att.images }),
        {
        signal: abort.signal,
        model,
        onDelta: async (delta) => {
          sentAny = true;
          res.write(`data: ${JSON.stringify({ delta })}\n\n`);
        },
        onReasoning: async (reasoning) => {
          sentAny = true;
          res.write(`data: ${JSON.stringify({ reasoning })}\n\n`);
        },
        });
    } catch (err) {
      streamError = err;
    }
    recordUsage(req, { providerName: providerName, model: effectiveModel, status: streamError ? 'unavailable' : 'ok' });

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
        res.write(`data: ${JSON.stringify({ error: safeClientMessage(err) })}\n\n`);
        res.write('data: [DONE]\n\n');
      } catch { /* socket already gone */ }
      return res.end();
    }
    res.status(errorStatus(err)).json({ error: safeClientMessage(err) });
  }
});


module.exports = { models, chat, stream, searchStatus };
