// Google Gemini provider — via Google's OpenAI-compatible endpoint.
// Enabled only when GEMINI_API_KEY is set.
const { createOpenAICompatProvider } = require('./openaiCompat.js');

const provider = createOpenAICompatProvider({
  name: 'gemini',
  url: process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  model: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
  apiKey: process.env.GEMINI_API_KEY || '',
});

module.exports = provider;
