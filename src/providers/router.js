// FreeLLMAPI router provider using the shared OpenAI-compatible client factory.
const { createOpenAICompatProvider } = require('./openaiCompat.js');

const url = process.env.ROUTER_BASE_URL || 'https://api.freellmapi.com/v1/chat/completions';
const apiKey = process.env.ROUTER_API_KEY || '';
const model = process.env.ROUTER_MODEL || 'auto';

const provider = createOpenAICompatProvider({
  name: 'router',
  url,
  model,
  apiKey,
});

module.exports = provider;
