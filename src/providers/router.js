// FreeLLMAPI router provider using the shared OpenAI-compatible client factory.
const { createOpenAICompatProvider } = require('./openaiCompat.js');

let url = process.env.ROUTER_BASE_URL || 'https://api.freellmapi.com/v1/chat/completions';
// Accept either base (e.g. http://host/v1) or full completions endpoint.
if (!url.endsWith('/chat/completions')) {
  url = url.replace(/\/+$/, '') + '/chat/completions';
}
const apiKey = process.env.ROUTER_API_KEY || '';
const model = process.env.ROUTER_MODEL || 'auto';

const provider = createOpenAICompatProvider({
  name: 'router',
  url,
  model,
  apiKey,
});

module.exports = provider;
