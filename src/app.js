const express = require('express');
const path = require('path');
const config = require('./config');
const { securityHeaders, httpsRedirect } = require('./middleware/security');
const cors = require('./middleware/cors');
const errorHandler = require('./middleware/errorHandler');
const chatRoutes = require('./routes/chat');
const conversationRoutes = require('./routes/conversations');
const authRoutes = require('./routes/auth');
const attachmentRoutes = require('./routes/attachments');

const app = express();
if (config.isProd) app.set('trust proxy', 1);

app.use(httpsRedirect);
app.use(securityHeaders);
app.use(cors);
// Attachment routes mount their own larger JSON body limit (base64 uploads);
// they must be registered BEFORE the small global JSON parser.
app.use('/api', attachmentRoutes);
app.use(express.json({ limit: '100kb' }));

// API routes
app.use('/api/auth', authRoutes);
app.use('/api', chatRoutes);
app.use('/api/conversations', conversationRoutes);

// Legal pages (extensionless); auth pages too (login/register are public)
for (const [route, file] of [
  ['/privacy-policy', 'privacy-policy.html'],
  ['/terms-and-conditions', 'terms-and-conditions.html'],
  ['/login', 'login.html'],
  ['/register', 'register.html'],
  ['/forgot-password', 'forgot-password.html'],
  ['/reset-password', 'reset-password.html'],
]) {
  app.get(route, (req, res) => res.sendFile(path.join(__dirname, '..', 'public', file)));
}

// Static frontend
app.use(express.static(path.join(__dirname, '..', 'public')));

// Unknown API routes -> JSON 404
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
// Everything else -> 404
app.use((req, res) => res.status(404).send('Not found'));

// Generic error handler (no internals to the client)
app.use(errorHandler);

module.exports = app;
