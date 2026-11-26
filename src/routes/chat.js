const express = require('express');
const rateLimiter = require('../middleware/rateLimit');
const { requireAuth } = require('../middleware/auth');
const ctrl = require('../controllers/chatController');

const router = express.Router();
// GET /api/models is public for dropdown; other chat routes require auth
router.use(rateLimiter);

// Apply auth to mutating routes only
router.get('/models', (req, res, next) => {
  // Allow GET /api/models for dropdown
  next();
}, ctrl.models);
router.get('/search-status', ctrl.searchStatus);
router.post('/chat', requireAuth, ctrl.chat);
router.post('/chat/stream', requireAuth, ctrl.stream);

router.get('/models', (req, res, next) => {
  // Allow GET /api/models for dropdown
  next();
}, ctrl.models);
router.get('/search-status', ctrl.searchStatus);
router.post('/chat', ctrl.chat);
router.post('/chat/stream', ctrl.stream);

module.exports = router;
