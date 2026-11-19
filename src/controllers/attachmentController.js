// Attachment upload/list/stream handlers (P6).
// Every call is scoped to req.user.id; ownership is enforced by joining
// through the parent conversation — never trusted from the client.
const service = require('../services/uploadService');
const attachments = require('../db/attachments');
const db = require('../db').db;
const { parse, conversationIdParam, attachmentBody } = require('../validation/schemas');
const asyncHandler = require('../utils/asyncHandler');

// POST /api/conversations/:id/attachments — base64 JSON upload.
// The route mounts its own larger express.json() limit; the global stays small.
const upload = asyncHandler(async (req, res) => {
  const id = parse(conversationIdParam, req.params);
  if (id.error) return res.status(400).json({ error: id.error });
  const body = parse(attachmentBody, req.body || {});
  if (body.error) return res.status(400).json({ error: body.error });

  // Ownership: conversation must belong to this user.
  const owner = db.prepare('SELECT id FROM conversations WHERE id = ? AND user_id = ?').get(id.data.id, req.user.id);
  if (!owner) return res.status(404).json({ error: 'Conversation not found' });

  let parsed;
  try {
    parsed = service.validateUpload({ name: body.data.name, mimeType: body.data.mimeType, data: body.data.dataBase64 });
  } catch (err) {
    if (err && err.code === 'UPLOAD_REJECTED') return res.status(400).json({ error: err.message });
    throw err;
  }

  // Persist the file FIRST; if DB insert fails, don't orphan bytes on disk.
  const storedName = service.storeFile(parsed.buf, parsed.mime);
  try {
    const extractedText = service.extractText(parsed.buf, parsed.kind);
    const saved = attachments.insertAttachment({
      conversationId: id.data.id,
      kind: parsed.kind,
      originalName: parsed.name,
      storedName,
      mimeType: parsed.mime,
      sizeBytes: parsed.buf.length,
      extractedText,
    });
    res.status(201).json({ attachment: publicAttachment(saved, parsed.kind, extractedText) });
  } catch (err) {
    service.deleteStored(storedName);
    throw err;
  }
});

function publicAttachment(saved, kind, extractedText) {
  return {
    id: saved.id,
    kind: saved.kind || kind,
    name: saved.name,
    mimeType: saved.mimeType,
    size: saved.size,
    extractedText: extractedText || '',
    extractionFailed: (saved.kind || kind) !== 'image' && !(extractedText || '').trim(),
    time: saved.time,
  };
}

// GET /api/attachments/:id — stream bytes (owner-scoped). Images render
// inline; everything else downloads with a safe filename.
const download = asyncHandler(async (req, res) => {
  const id = parse(conversationIdParam, { id: req.params.id });
  if (id.error) return res.status(400).json({ error: id.error });
  const stored = attachments.getStoredForUser(req.user.id, id.data.id);
  if (!stored) return res.status(404).json({ error: 'Attachment not found' });
  const buf = service.readStored(stored.stored_name);
  if (!buf) return res.status(404).json({ error: 'Attachment not found' });

  const safeName = String(stored.original_name).replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'file';
  res.setHeader('Content-Type', stored.mime_type);
  res.setHeader('Content-Length', String(buf.length));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Images may render inline in <img>; other files are download-only.
  if (stored.kind === 'image') {
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
  } else {
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  }
  res.end(buf);
});

module.exports = { upload, download };
