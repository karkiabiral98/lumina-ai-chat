const express = require('express');
const rateLimiter = require('../middleware/rateLimit');
const { requireAuth } = require('../middleware/auth');
const ctrl = require('../controllers/chatController');

const router = express.Router();
router.use(rateLimiter, requireAuth); // chat is for signed-in users only

router.get('/models', ctrl.models);
router.get('/search-status', ctrl.searchStatus);
router.post('/chat', ctrl.chat);
router.post('/chat/stream', ctrl.stream);

module.exports = router;
