// Conversation REST handlers. All SQL stays in src/db/conversations, and
// every call here is scoped to req.user.id — ownership is enforced at the
// data layer, never trusted from the client.
const service = require('../services/conversationService');
const attachments = require('../db/attachments');
const autoTitleService = require('../services/autoTitleService');
const modePrompts = require('../services/modePrompts');
const { parse, conversationIdParam, renameBody, searchQuery, messageBody, messageCreateBody, importBody, parseMode } = require('../validation/schemas');
const asyncHandler = require('../utils/asyncHandler');

const list = asyncHandler(async (req, res) => {
  const { data, error } = parse(searchQuery, req.query);
  if (error) return res.status(400).json({ error });
  res.json({ conversations: service.list(req.user.id, data.search) });
});

const create = asyncHandler(async (req, res) => {
  // A POST that declares Content-Type json but carries no payload leaves
  // req.body undefined (Express 5). Guard it: no body / {} → default 'chat'.
  const body = req.body || {};
  const mode = body.mode || 'chat';
  // Validate mode against allowlist
  if (!modePrompts[mode]) {
    return res.status(400).json({ error: 'Invalid mode. Must be one of: chat, tutor, quiz, flashcards, namglish' });
  }
  res.status(201).json({ conversation: service.create(req.user.id, mode) });
});

const get = asyncHandler(async (req, res) => {
  const { data, error } = parse(conversationIdParam, req.params);
  if (error) return res.status(400).json({ error });
  const conversation = service.getById(req.user.id, data.id);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  res.json({ conversation });
});

const rename = asyncHandler(async (req, res) => {
  const id = parse(conversationIdParam, req.params);
  if (id.error) return res.status(400).json({ error: id.error });
  const body = parse(renameBody, req.body || {});
  if (body.error) return res.status(400).json({ error: body.error });
  const conversation = service.rename(req.user.id, id.data.id, body.data.title);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  res.json({ conversation });
});

const remove = asyncHandler(async (req, res) => {
  const { data, error } = parse(conversationIdParam, req.params);
  if (error) return res.status(400).json({ error });
  const ok = service.remove(req.user.id, data.id);
  if (!ok) return res.status(404).json({ error: 'Conversation not found' });
  res.json({ ok: true });
});

// Save a single message to an existing conversation.
const addMessage = asyncHandler(async (req, res) => {
  const id = parse(conversationIdParam, req.params);
  if (id.error) return res.status(400).json({ error: id.error });
  const body = parse(messageCreateBody, req.body || {});
  if (body.error) return res.status(400).json({ error: body.error });
  const conversation = service.addMessage(req.user.id, id.data.id, body.data.role, body.data.content, body.data.reasoning, body.data.sources);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  // F2: after the FIRST assistant reply of a still-auto-titled
  // conversation, fire-and-forget a one-shot AI auto-title. It is never
  // awaited, so it can't delay this response. The one-attempt,
  // don't-override-user-rename and ownership guards are enforced in SQL
  // (db/conversations.setAutoTitle).
  if (body.data.role === 'assistant' && !conversation.customTitle && !conversation.titleAttempted) {
    autoTitleService.maybeGenerateTitle(req.user.id, id.data.id).catch(() => {});
  }
  // Link any pending attachments to the newest message in this conversation.
  if (Array.isArray(body.data.attachmentIds) && body.data.attachmentIds.length) {
    const last = conversation.messages[conversation.messages.length - 1];
    if (last) {
      for (const attId of body.data.attachmentIds) {
        attachments.linkToMessage(req.user.id, attId, last.id, id.data.id);
      }
    }
    // Re-fetch so linked attachments appear on the message payload.
    const refreshed = service.getById(req.user.id, id.data.id);
    return res.status(201).json({ conversation: refreshed });
  }
  res.status(201).json({ conversation });
});

// Delete a message and everything after it (Regenerate / edit-and-resend).
const truncateFrom = asyncHandler(async (req, res) => {
  const id = parse(conversationIdParam, req.params);
  if (id.error) return res.status(400).json({ error: id.error });
  const msg = parse(conversationIdParam, { id: req.params.messageId });
  if (msg.error) return res.status(400).json({ error: msg.error });
  const result = service.deleteFromMessage(req.user.id, id.data.id, msg.data.id);
  if (result === null) return res.status(404).json({ error: 'Conversation not found' });
  res.json({ conversation: service.getById(req.user.id, id.data.id) });
});

// Delete all of THIS user's conversations (Settings → Clear history).
const clearAll = asyncHandler(async (req, res) => {
  const deleted = service.clearAll(req.user.id);
  res.json({ ok: true, deleted });
});

// Set mode on existing conversation.
const setMode = asyncHandler(async (req, res) => {
  const { data: idData, error: idError } = parse(conversationIdParam, req.params);
  if (idError) return res.status(400).json({ error: idError });
  const { data: bodyData, error: bodyError } = parse(parseMode, req.body || {});
  if (bodyError) return res.status(400).json({ error: bodyError });
  const mode = bodyData.mode;
  const conversation = service.setMode(req.user.id, idData.id, mode);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  res.json({ conversation });
});

const importLegacy = asyncHandler(async (req, res) => {
  const body = parse(importBody, req.body || {});
  if (body.error) return res.status(400).json({ error: body.error });
  const title = body.data.title
    || (body.data.messages.find(m => m.role === 'user')?.content || 'New chat').replace(/\s+/g, ' ').trim().slice(0, 48);
  const conversation = service.createWithMessages(req.user.id, title, body.data.messages);
  res.status(201).json({ conversation });
});

module.exports = { list, create, get, rename, remove, addMessage, truncateFrom, clearAll, importLegacy, setMode };
