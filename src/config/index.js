// Central configuration. Loads .env exactly once (dotenv), validates
// what's required, and never exposes secrets to routes except through
// server-side handles. Nothing in here is serialized to clients.
if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config();
}
const path = require('path');

const isProd = process.env.NODE_ENV === 'production';

const dbPath = process.env.DB_PATH || path.join(__dirname, '..', '..', 'data', 'lumina.db');

const allowedOrigins = (process.env.ALLOWED_ORIGINS ||
  'http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

module.exports = {
  isProd,
  port: Number(process.env.PORT || 3000),
  allowedOrigins,
  rateLimit: Number(process.env.RATE_LIMIT || 30),
  rateWindowMs: 60 * 1000,

  // SQLite file location. Use ':memory:' for tests.
  dbPath,

  // AI provider selection. AI_PROVIDER selects the module in src/providers/.
  // Default is 'router' (FreeLLMAPI). Falls back to 'groq' if router not configured.
  aiProvider: (process.env.AI_PROVIDER || 'router').toLowerCase(),
  providerUrl: process.env.AI_PROVIDER_URL || 'https://api.groq.com/openai/v1/chat/completions',
  providerModel: process.env.AI_MODEL || 'openai/gpt-oss-120b',
  // Key is used only server-side. Never logged, never sent to the browser.
  providerApiKey: process.env.AI_API_KEY || process.env.GROQ_API_KEY || '',

  // Set HTTPS_VERIFIED=true only after TLS is verified at the proxy/platform.
  httpsVerified: process.env.HTTPS_VERIFIED === 'true',

  // Web search (P5). SEARCH_PROVIDER: 'tavily' | 'brave'. No key → the
  // feature is disabled and the UI explains why.
  searchProvider: (process.env.SEARCH_PROVIDER || 'tavily').toLowerCase(),
  searchApiKey: process.env.SEARCH_API_KEY || '',
  searchMaxResults: Math.max(1, Math.min(10, Number(process.env.SEARCH_MAX_RESULTS || 5))),

  // Generation parameters (Track 4 A2)
  // Temperature: default 0.3, clamp 0-1
  temperature: Math.max(0, Math.min(1, Number(process.env.AI_TEMPERATURE || 0.3))),
  // max_tokens: optional, undefined means provider default
  maxTokens: process.env.AI_MAX_TOKENS ? Number(process.env.AI_MAX_TOKENS) : undefined,

  // Uploads (P6). Stored under data/uploads (gitignored), never executable.
  // Limits are per-file; the base64 upload route has its OWN body limit.
  uploadDir: process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'data', 'uploads'),
  uploadMaxBytes: Math.max(1024, Number(process.env.UPLOAD_MAX_BYTES || 4 * 1024 * 1024)), // 4 MB decoded
  uploadMaxTextChars: Math.max(1000, Number(process.env.UPLOAD_MAX_TEXT_CHARS || 16000)),
};