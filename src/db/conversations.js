// Data access for conversations. All SQL lives here.
// Every query is scoped to a user — the frontend never supplies ownership.
const db = require('./index').db;

function rowToConversation(row, messages = []) {
  return {
    id: row.id,
    title: row.title,
    customTitle: !!row.custom_title,
    titleAttempted: !!row.title_attempted,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    mode: row.mode,
    messages,
  };
}

function rowToMessage(row) {
  let sources = [];
  try {
    sources = row.sources ? JSON.parse(row.sources) : [];
    if (!Array.isArray(sources)) sources = [];
  } catch { sources = []; }
  return { id: row.id, role: row.role, content: row.content, reasoning: row.reasoning || '', sources, attachments: [], time: row.created_at };
}

function list(userId, search = '') {
  let rows;
  if (search) {
    const q = `%${search}%`;
    rows = db.prepare(
      `SELECT c.* FROM conversations c
       WHERE c.user_id = ?
         AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id)
         AND c.title LIKE ?
       ORDER BY c.updated_at DESC`
    ).all(userId, q);
  } else {
    rows = db.prepare(
      `SELECT c.* FROM conversations c
       WHERE c.user_id = ?
         AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id)
       ORDER BY c.updated_at DESC`
    ).all(userId);
  }
  return rows.map(r => rowToConversation(r));
}

// Fetch only when owned by userId — ownership is the query's WHERE clause.
function getById(userId, id) {
  const row = db.prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?').get(id, userId);
  if (!row) return null;
  const messages = db.prepare(
    'SELECT * FROM messages WHERE conversation_id = ? ORDER BY id'
  ).all(id).map(rowToMessage);
  // Attachments live in the attachments table; join them into their messages.
  const byMsg = new Map();
  for (const m of messages) byMsg.set(m.id, m);
  if (messages.length) {
    const attRows = db.prepare(
      'SELECT * FROM attachments WHERE conversation_id = ? ORDER BY id'
    ).all(id);
    for (const a of attRows) {
      const msg = a.message_id ? byMsg.get(a.message_id) : null;
      const att = {
        id: a.id, kind: a.kind, name: a.original_name, mimeType: a.mime_type,
        size: a.size_bytes, time: a.created_at,
      };
      if (msg) {
        if (!Array.isArray(msg.attachments)) msg.attachments = [];
        msg.attachments.push(att);
      }
    }
  }
  return rowToConversation(row, messages);
}

function create(userId, mode = 'chat') {
  const now = Date.now();
  const info = db.prepare(
    'INSERT INTO conversations (user_id, title, custom_title, created_at, updated_at, mode) VALUES (?, \'New chat\', 0, ?, ?, ?)'
  ).run(userId, now, now, mode);
  return getById(userId, Number(info.lastInsertRowid));
}

function createWithMessages(userId, title, messages, mode = 'chat') {
  const now = Date.now();
  const safeTitle = (title || 'New chat').trim().slice(0, 48) || 'New chat';
  const custom = title && title !== safeTitle ? 1 : 0;
  const info = db.prepare(
    'INSERT INTO conversations (user_id, title, custom_title, created_at, updated_at, mode) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(userId, safeTitle, custom, now, now, mode);
  const convId = Number(info.lastInsertRowid);
  const ins = db.prepare(
    'INSERT INTO messages (conversation_id, role, content, reasoning, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  for (const [i, m] of messages.entries()) {
    ins.run(convId, m.role, m.content, String(m.reasoning || ''), now + i);
  }
  return getById(userId, convId);
}

function rename(userId, id, title) {
  const clean = String(title).replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!clean) return null;
  const now = Date.now();
  const info = db.prepare('UPDATE conversations SET title = ?, custom_title = 1, updated_at = ? WHERE id = ? AND user_id = ?')
    .run(clean, now, id, userId);
  if (Number(info.changes) === 0) return null;
  return getById(userId, id);
}

function remove(userId, id) {
  const info = db.prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?').run(id, userId);
  return Number(info.changes) > 0;
}

// Saves the assistant-or-user message; returns the full updated conversation.
// Ownership is checked here (WHERE user_id = ?) — a message can never be
// appended to another user's conversation.
function addMessage(userId, conversationId, role, content, reasoning = '', sources = []) {
  const owner = db.prepare('SELECT id, custom_title FROM conversations WHERE id = ? AND user_id = ?').get(conversationId, userId);
  if (!owner) return null;

  const now = Date.now();
  const src = Array.isArray(sources) && sources.length ? JSON.stringify(sources.slice(0, 10)) : '';
  db.prepare(
    'INSERT INTO messages (conversation_id, role, content, reasoning, sources, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(conversationId, role, content, String(reasoning || ''), src, now);

  if (!owner.custom_title && role === 'user') {
    const firstUser = db.prepare(
      `SELECT content FROM messages
       WHERE conversation_id = ? AND role = 'user' ORDER BY id LIMIT 1`
    ).get(conversationId);
    const title = (firstUser?.content || 'New chat').replace(/\s+/g, ' ').trim().slice(0, 48) || 'New chat';
    db.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?')
      .run(title, now, conversationId);
  } else {
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, conversationId);
  }
  return getById(userId, conversationId);
}

// F2: store the AI auto-title. One attempt per conversation, ever:
//   - only when the user has NOT renamed it (custom_title = 0)
//   - only when no attempt has been recorded (title_attempted = 0)
//   - ownership via WHERE user_id = ? — a foreign user's call is a no-op.
// The marker is set on success AND on failure-with-fallback, so a broken
// provider can never spam the title prompt on every message.
// Returns true if the title was written, false otherwise.
function setAutoTitle(userId, id, title) {
  const clean = String(title || '').replace(/\s+/g, ' ').trim();
  if (!clean) return false;
  const now = Date.now();
  const info = db.prepare(
    'UPDATE conversations SET title = ?, title_attempted = 1, updated_at = ? WHERE id = ? AND user_id = ? AND custom_title = 0 AND title_attempted = 0'
  ).run(clean.slice(0, 60), now, id, userId);
  return Number(info.changes) > 0;
}

// Delete a message and everything after it (Regenerate / edit-and-resend).
function deleteFromMessage(userId, conversationId, messageId) {
  const owner = db.prepare('SELECT id FROM conversations WHERE id = ? AND user_id = ?').get(conversationId, userId);
  if (!owner) return null;
  const now = Date.now();
  const info = db.prepare('DELETE FROM messages WHERE conversation_id = ? AND id >= ?').run(conversationId, messageId);
  db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, conversationId);
  return Number(info.changes);
}

// Delete every conversation of this user (Settings → Clear history).
function clearAll(userId) {
  const info = db.prepare('DELETE FROM conversations WHERE user_id = ?').run(userId);
  return Number(info.changes);
}

// Set mode on a conversation. Ownership checked via WHERE user_id = ?.
function setMode(userId, id, mode) {
  const now = Date.now();
  const info = db.prepare('UPDATE conversations SET mode = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(mode, now, id, userId);
  if (Number(info.changes) === 0) return null;
  return getById(userId, id);
}

// Bootstrap helper: migrate any pre-auth conversations (user_id NULL) to the
// given user. Idempotent — only touches unowned rows. Returns count moved.
function claimOrphanedConversations(userId) {
  const info = db.prepare('UPDATE conversations SET user_id = ? WHERE user_id IS NULL').run(userId);
  return Number(info.changes);
}

module.exports = { list, getById, create, createWithMessages, rename, remove, addMessage, deleteFromMessage, clearAll, claimOrphanedConversations, setAutoTitle, setMode };
