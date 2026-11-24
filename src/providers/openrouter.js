// OpenRouter provider — OpenAI-compatible. Enabled only when OPENROUTER_API_KEY is set.
const { createOpenAICompatProvider } = require('./openaiCompat.js');

const provider = createOpenAICompatProvider({
  name: 'openrouter',
  url: process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1/chat/completions',
  model: process.env.OPENROUTER_MODEL || 'openrouter/free',
  apiKey: process.env.OPENROUTER_API_KEY || '',
});

module.exports = provider;
