const express = require('express');
const rateLimiter = require('../middleware/rateLimit');
const { requireAuth } = require('../middleware/auth');
const ctrl = require('../controllers/chatController');

const router = express.Router();
// GET /api/models is public for dropdown; other chat routes require auth
router.use(rateLimiter);

// Apply auth to mutating routes only. GET routes are public for the model
// dropdown and search-status toggle; POST /chat and POST /chat/stream both
// require a valid session.
router.get('/models', (req, res, next) => {
  // Allow GET /api/models for dropdown
  next();
}, ctrl.models);
router.get('/search-status', ctrl.searchStatus);
router.post('/chat', requireAuth, ctrl.chat);
router.post('/chat/stream', requireAuth, ctrl.stream);
// F5 — read-only usage meter. Rate-limited by router.use above; GET needs
// no CSRF token. Requires a session so it can only return the caller's data.
router.get('/usage', requireAuth, ctrl.usage);

module.exports = router;
