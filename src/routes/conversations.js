const express = require('express');
const rateLimiter = require('../middleware/rateLimit');
const { requireAuth } = require('../middleware/auth');
const ctrl = require('../controllers/conversationController');
const modePrompts = require('../services/modePrompts');

const router = express.Router();
router.use(rateLimiter, requireAuth); // every conversation route needs a session (+ CSRF on mutations)

router.get('/', ctrl.list);
router.post('/', ctrl.create);
router.post('/clear', ctrl.clearAll);
router.post('/import', ctrl.importLegacy);
// Set mode on existing conversation — must be before /:id routes
router.patch('/:id/mode', ctrl.setMode);
router.get('/:id', ctrl.get);
router.patch('/:id', ctrl.rename);
router.delete('/:id', ctrl.remove);
router.post('/:id/messages', ctrl.addMessage);
router.delete('/:id/messages/:messageId', ctrl.truncateFrom);

module.exports = router;