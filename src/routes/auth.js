const express = require('express');
const rateLimiter = require('../middleware/rateLimit');
const { loginRateLimiter } = require('../middleware/loginRateLimit');
const { requireAuth } = require('../middleware/auth');
const ctrl = require('../controllers/authController');

const router = express.Router();

// No session yet — rate-limited hard (per IP + per email), generic errors.
router.post('/register', loginRateLimiter, ctrl.register);
router.post('/login', loginRateLimiter, ctrl.login);
router.post('/forgot-password', loginRateLimiter, ctrl.forgotPassword);
router.post('/reset-password', loginRateLimiter, ctrl.resetPassword);

// Session required (+ CSRF on mutations, enforced inside requireAuth).
router.get('/me', rateLimiter, requireAuth, ctrl.me);
router.patch('/me', rateLimiter, requireAuth, ctrl.updateMe);
router.post('/logout', rateLimiter, requireAuth, ctrl.logout);
router.post('/change-password', rateLimiter, requireAuth, ctrl.changePassword);
router.post('/delete-account', rateLimiter, requireAuth, ctrl.deleteAccount);

module.exports = router;
