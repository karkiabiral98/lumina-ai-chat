const express = require('express');
const rateLimiter = require('../middleware/rateLimit');
const { requireAuth } = require('../middleware/auth');
const ctrl = require('../controllers/conversationController');

const router = express.Router();
router.use(rateLimiter, requireAuth); // every conversation route needs a session (+ CSRF on mutations)

// Order matters: /import and /clear must be registered before /:id routes.
router.get('/', ctrl.list);
router.post('/', ctrl.create);
router.post('/clear', ctrl.clearAll);
router.post('/import', ctrl.importLegacy);
router.get('/:id', ctrl.get);
router.patch('/:id', ctrl.rename);
router.delete('/:id', ctrl.remove);
router.post('/:id/messages', ctrl.addMessage);
router.delete('/:id/messages/:messageId', ctrl.truncateFrom);

module.exports = router;
