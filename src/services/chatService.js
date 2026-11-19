// Chat use-case layer shared by the streaming and non-streaming endpoints.
const providers = require('../providers');
const { getProviderForModel } = providers;
const { buildSearchContext } = require('./searchService');
const config = require('../config');

// Build the provider message list.
//   searchResults — web-search sources → numbered system message
//   fileNote      — attachment extracted-text system message
//   images        — OpenAI-style image_url parts for the FINAL user message
function buildChatContext(messages, { searchResults = [], fileNote = '', images = [] } = {}) {
  const list = (messages || []).map(m => ({ role: m.role, content: m.content }));
  if (fileNote) {
    list.unshift({ role: 'system', content: fileNote });
  }
  if (searchResults && searchResults.length) {
    list.unshift({ role: 'system', content: buildSearchContext(searchResults) });
  }
  if (images.length) {
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].role === 'user' && typeof list[i].content === 'string') {
        list[i] = {
          role: 'user',
          content: [{ type: 'text', text: list[i].content }, ...images],
        };
        break;
      }
    }
  }
  return list;
}

// Latest user message content — the search query when the search toggle is on.
function lastUserQuery(messages) {
  for (let i = (messages || []).length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') return messages[i].content;
  }
  return '';
}

// System-message text describing attached files (extracted text + honest
// notes for files that had none). Capped at uploadMaxTextChars overall.
function buildFileNote(attachments) {
  const parts = [];
  let budget = config.uploadMaxTextChars;
  for (const a of attachments || []) {
    if (a.kind === 'image') {
      parts.push(`--- IMAGE: ${a.name} (attached to this message) ---`);
      continue;
    }
    const text = (a.extractedText || '').trim();
    if (text && budget > 0) {
      const slice = text.length > budget ? text.slice(0, budget) + '\n[...truncated]' : text;
      parts.push(`--- FILE: ${a.name} ---\n${slice}\n--- END FILE ---`);
      budget -= slice.length;
    } else if (text) {
      parts.push(`--- FILE: ${a.name} ---\n[Text omitted — context limit reached]\n--- END FILE ---`);
    } else {
      parts.push(`--- FILE: ${a.name} ---\n[No readable text could be extracted from this file (for example, a scanned or image-only PDF). Tell the user you cannot read its contents.]\n--- END FILE ---`);
    }
  }
  if (!parts.length) return '';
  return `The user attached the following file(s). Use their contents to answer the user's question. If a file has no readable text, say so plainly instead of guessing.\n\n${parts.join('\n\n')}`;
}

// Resolve the provider+model for a request model id.
// - no model id  → the server-default provider (AI_PROVIDER)
// - unknown id   → { unknownModel: true } (callers turn this into a 400;
//                   we never silently bill the default provider)
// - known id     → that provider, with the catalog model id + catalog entry
function resolveProvider(modelId) {
  if (!modelId) {
    const provider = providers.getProvider();
    if (!provider) return { provider: null, model: undefined, entry: null };
    return { provider, model: undefined, entry: null };
  }
  const { provider, model, entry } = getProviderForModel(modelId);
  if (!entry) return { provider: null, model: null, unknownModel: true, entry: null };
  return { provider, model, entry };
}

function errorStatus(err) {
  if (err && err.code === 'PROVIDER_NOT_CONFIGURED') return 503;
  if (err && err.code === 'PROVIDER_UNAVAILABLE') return 502;
  return 500;
}

function safeClientMessage(err) {
  if (err && (err.code === 'PROVIDER_NOT_CONFIGURED' || err.code === 'PROVIDER_UNAVAILABLE')) {
    return err.message;
  }
  return 'Server error. Please try again later.';
}

module.exports = { buildChatContext, buildFileNote, lastUserQuery, errorStatus, safeClientMessage, resolveProvider, getProvider: providers.getProvider };
