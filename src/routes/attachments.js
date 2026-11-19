const express = require('express');
const rateLimiter = require('../middleware/rateLimit');
const { requireAuth } = require('../middleware/auth');
const ctrl = require('../controllers/attachmentController');

const router = express.Router();
// Per-route middleware (NOT router.use) so non-matching /api requests fall
// through to the rest of the app untouched.

// Per-route larger body limit ONLY for uploads (base64 inflates 4/3 + slack).
// The global express.json limit elsewhere stays small (100kb).
const uploadJsonLimit = Math.ceil(require('../config').uploadMaxBytes * 1.5) + 1024;
const uploadJson = express.json({ limit: uploadJsonLimit });

// POST /api/conversations/:id/attachments — upload a file to a conversation.
router.post('/conversations/:id/attachments', rateLimiter, requireAuth, uploadJson, ctrl.upload);
// GET /api/attachments/:id — stream bytes (owner-scoped).
router.get('/attachments/:id', rateLimiter, requireAuth, ctrl.download);

module.exports = router;
