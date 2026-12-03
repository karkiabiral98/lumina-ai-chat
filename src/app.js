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

// Health check — exempt from rate limiter and other middleware.
app.get('/healthz', (req, res) => res.json({ ok: true }));

// Trust proxy from env, default 0 (off). Set TRUST_PROXY=1 in production
// when behind a reverse proxy (e.g. Render, Render free tier).
const trustProxy = Number(process.env.TRUST_PROXY || 0);
if (trustProxy) app.set('trust proxy', trustProxy);

app.use(httpsRedirect);
app.use(securityHeaders);
app.use(cors);

// Clean URL redirect middleware: /foo.html -> 301 /foo (must run BEFORE static files)
const cleanUrlRedirects = [
  '/privacy-policy.html',
  '/terms-and-conditions.html',
  '/login.html',
  '/register.html',
  '/forgot-password.html',
  '/reset-password.html',
];
app.use((req, res, next) => {
  if (cleanUrlRedirects.includes(req.path)) {
    const clean = req.path.replace(/\.html$/, '');
    return res.redirect(301, clean);
  }
  next();
});

// Static files from public/ (served before API routes so /vendor, /style.css, etc. work)
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

// Attachment routes mount their own larger JSON body limit (base64 uploads);
// they must be registered BEFORE the small global JSON parser.
app.use('/api', attachmentRoutes);
app.use(express.json({ limit: '100kb' }));

// API routes — auth endpoints (no session required)
app.use('/api/auth', authRoutes);

// Authenticated API routes (require session + CSRF on mutations)
app.use('/api', chatRoutes);
app.use('/api/conversations', conversationRoutes);

// Unknown API routes -> JSON 404 (must be LAST among /api routes)
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Everything else -> custom 404 page
app.use((req, res) => res.status(404).sendFile(path.join(__dirname, '..', 'public', '404.html')));

// Generic error handler (no internals to the client)
app.use(errorHandler);

module.exports = app;