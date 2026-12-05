// F2: AI auto-title. After the FIRST assistant reply of a conversation whose
// title is still auto-set, the server fires one short non-streaming provider
// call to name the conversation. Guarantees:
//   - never blocks or delays the chat reply (the controller fires it
//     fire-and-forget AFTER the response is sent)
//   - at most one attempt per conversation, ever (DB marker, enforced in SQL)
//   - never overrides a user-renamed title (custom_title guard, in SQL)
//   - never counted toward the daily message limit (no usage_records insert)
//   - ownership: every read and write is scoped to the calling user's id
// Config is read at call time (fresh require) so tests can flip
// AUTO_TITLE_AI live without restarting the app.
const store = require('../db/conversations');
const chatService = require('./chatService');

// Shared cleanup: drop markdown decorations and surrounding quotes, then
// collapse all whitespace (including newlines) to single spaces.
function cleanTitleText(raw) {
  let s = String(raw || '');
  s = s.replace(/`+/g, '');                       // code ticks / code blocks
  s = s.replace(/[*_~]{1,2}/g, '');               // bold / italic / strike markers
  s = s.replace(/^\s*#+\s*/gm, '');            // heading hashes (allow leading spaces)
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');  // [label](url) → label
  s = s.replace(/^["“”'’«»]+|["“”'’«»]+$/g, '');  // surrounding quotes
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

// F2: the AI-proposed title. Cleaned and capped at 60 chars.
function sanitizeTitle(raw) {
  let s = cleanTitleText(raw);
  s = s.replace(/[.,;:!?。，；：！？…]+$/g, ''); // trailing punctuation
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length > 60) s = s.slice(0, 60).replace(/\s+$/, '');
  return s;
}

// F2: the fallback when AI is off or fails — the cleaned first user message,
// max 40 chars, with an ellipsis when cut.
function cleanFallback(raw) {
  let s = cleanTitleText(raw);
  if (s.length > 40) s = s.slice(0, 39) + '…';
  return s;
}

function titlePrompt(firstUserText) {
  return (
    'Write a short title for this conversation: 3-6 words, in the same language the user wrote in.\n' +
    'Title only, no quotes, no punctuation at the end.\n\n' +
    'Conversation so far:\n' + String(firstUserText || '').slice(0, 1000)
  );
}

// The one provider call. Returns '' when AI is disabled, no provider is
// available, or the provider fails — the caller then uses the fallback.
async function buildAiTitle(firstUserText) {
  const cfg = require('../config'); // fresh: tests can flip AUTO_TITLE_AI live
  if (cfg.autoTitleAI === false) return '';
  const chain = await chatService.getFallbackChain('auto');
  if (!chain.length) return '';
  const result = await chatService.tryProviderChain(
    chain,
    [{ role: 'user', content: titlePrompt(firstUserText) }],
    { temperature: 0.2, max_tokens: 16 }
  );
  return sanitizeTitle(result.reply || '');
}

// Entry point called fire-and-forget by conversationController.addMessage.
// Silently no-ops when the conversation is foreign, renamed, or already
// attempted; the SQL guard in setAutoTitle repeats every one of these checks.
async function maybeGenerateTitle(userId, conversationId) {
  const conv = store.getById(userId, conversationId);
  if (!conv) return;
  if (conv.customTitle || conv.titleAttempted) return;

  const firstUser = conv.messages.find(m => m.role === 'user')?.content || '';
  let title = '';
  try {
    title = await buildAiTitle(firstUser);
  } catch {
    title = ''; // any provider failure → fallback below
  }
  if (!title) title = cleanFallback(firstUser) || 'New chat';
  store.setAutoTitle(userId, conversationId, title);
}

module.exports = { sanitizeTitle, cleanFallback, buildAiTitle, maybeGenerateTitle };
