// Groq provider — OpenAI-compatible endpoint, configured via env:
//   AI_PROVIDER_URL / AI_MODEL / AI_API_KEY (or legacy GROQ_API_KEY).
// API key stays server-side.
const config = require('../config');
const { createOpenAICompatProvider } = require('./openaiCompat');

const provider = createOpenAICompatProvider({
  name: 'groq',
  url: config.providerUrl,
  model: config.providerModel,
  apiKey: config.providerApiKey,
});

module.exports = provider;
