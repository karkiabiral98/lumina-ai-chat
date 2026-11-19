// Uploads data access for P6. Ownership always flows through the parent
// conversation — an attachment can never be read/linked/deleted without
// proving the conversation belongs to the requesting user.
const db = require('./index').db;

function rowToAttachment(row) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    messageId: row.message_id || null,
    kind: row.kind,
    name: row.original_name,
    mimeType: row.mime_type,
    size: row.size_bytes,
    extractedText: row.extracted_text || '',
    time: row.created_at,
  };
}

function insertAttachment({ conversationId, messageId = null, kind, originalName, storedName, mimeType, sizeBytes, extractedText = '' }) {
  const now = Date.now();
  const info = db.prepare(
    `INSERT INTO attachments (conversation_id, message_id, kind, original_name, stored_name, mime_type, size_bytes, extracted_text, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(conversationId, messageId, kind, originalName, storedName, mimeType, sizeBytes, String(extractedText || ''), now);
  return getById(Number(info.lastInsertRowid));
}

function getById(id) {
  const row = db.prepare('SELECT * FROM attachments WHERE id = ?').get(id);
  return row ? rowToAttachment(row) : null;
}

// Owner-scoped lookup: attachment joined through its conversation's owner.
function getForUser(userId, id) {
  const row = db.prepare(
    `SELECT a.* FROM attachments a JOIN conversations c ON c.id = a.conversation_id
     WHERE a.id = ? AND c.user_id = ?`
  ).get(id, userId);
  return row ? rowToAttachment(row) : null;
}

// Fetch stored_name too — needed to stream the raw bytes.
function getStoredForUser(userId, id) {
  const row = db.prepare(
    `SELECT a.* FROM attachments a JOIN conversations c ON c.id = a.conversation_id
     WHERE a.id = ? AND c.user_id = ?`
  ).get(id, userId);
  return row || null;
}

function listForUser(userId, ids) {
  const clean = (Array.isArray(ids) ? ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 10);
  if (!clean.length) return [];
  const placeholders = clean.map(() => '?').join(',');
  const rows = db.prepare(
    `SELECT a.* FROM attachments a JOIN conversations c ON c.id = a.conversation_id
     WHERE a.id IN (${placeholders}) AND c.user_id = ?`
  ).all(...clean, userId);
  return rows.map(rowToAttachment);
}

// Link an attachment to a message. Restricted to the same conversation the
// message lives in — an attachment can never be moved across conversations.
function linkToMessage(userId, attachmentId, messageId, conversationId) {
  const info = db.prepare(
    `UPDATE attachments SET message_id = ?
     WHERE id = ?
       AND conversation_id = ?
       AND conversation_id IN (SELECT id FROM conversations WHERE user_id = ?)
       AND ? IN (SELECT id FROM messages WHERE conversation_id = ?)`
  ).run(messageId, attachmentId, conversationId, userId, messageId, conversationId);
  return Number(info.changes) > 0;
}

module.exports = { insertAttachment, getById, getForUser, getStoredForUser, listForUser, linkToMessage };
