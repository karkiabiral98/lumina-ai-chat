// Shared OpenAI-compatible chat/completions client used by every provider
// (Groq, OpenRouter, Gemini's OpenAI endpoint all speak this wire format).
// One implementation, per-provider config. Keys stay server-side.
const { providerNotConfiguredError, providerUnavailableError } = require('./interface.js');

const TIMEOUT_MS = Number(process.env.AI_FETCH_TIMEOUT_MS || 60000);

function handleProviderFailure(name, status) {
  // Log only the status code, never the response body.
  console.error(`AI provider (${name}) returned status ${status}`);
}

function classifyStatus(status) {
  if (status === 401 || status === 403) return { message: 'The AI provider rejected the API key or account (check key/credits on the provider).', retryable: false };
  if (status === 402 || status === 429) return { message: 'The AI provider is out of credits or rate-limited. Please top up or try later.', retryable: true };
  if (status >= 500) return { message: 'The AI provider is down right now. Please try again later.', retryable: true };
  return { message: 'The AI service is unavailable right now. Please try again later.', retryable: false };
}

function isRetryableError(err) {
  // Network errors, timeouts, and 5xx/429 are retryable
  if (err && err.code === 'PROVIDER_UNAVAILABLE') {
    return err.retryable === true;
  }
  if (err && err.name === 'AbortError') return false; // user cancelled
  // Treat network errors as retryable
  if (err && (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND' || err.code === 'ETIMEDOUT' || err.message?.includes('fetch failed'))) {
    return true;
  }
  return false;
}

function createOpenAICompatProvider({ name, url, model, apiKey }) {
  async function post(body, signal) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
    if (signal) {
      if (signal.aborted) ac.abort();
      else signal.addEventListener('abort', () => ac.abort(), { once: true });
    }
    try {
      return await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: ac.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    name,
    model,

    isConfigured() {
      return !!apiKey;
    },

    async chat(messages, opts = {}) {
      if (!this.isConfigured()) throw providerNotConfiguredError();
      const useModel = opts.model || model;
      let response;
      try {
        response = await post({ model: useModel, messages });
      } catch (err) {
        if (err && err.name === 'AbortError') throw providerUnavailableError();
        throw providerUnavailableError();
      }
      if (!response.ok) {
        handleProviderFailure(name, response.status);
        const classified = classifyStatus(response.status);
        const err = new Error(classified.message);
        err.code = 'PROVIDER_UNAVAILABLE';
        err.providerStatus = response.status;
        err.retryable = classified.retryable;
        throw err;
      }
      const data = await response.json();
      const message = data?.choices?.[0]?.message || {};
      const reply = message.content || '';
      const reasoning = message.reasoning_content || message.reasoning || '';
      return { reply, reasoning, usage: data?.usage || null };
    },

    async stream(messages, { onDelta, onReasoning, signal, model: useModelOpt } = {}) {
      if (!this.isConfigured()) throw providerNotConfiguredError();
      const useModel = useModelOpt || model;
      let response;
      try {
        response = await post({ model: useModel, messages, stream: true }, signal);
      } catch (err) {
        if (err && err.name === 'AbortError' && signal && signal.aborted) {
          return { reply: '', sentAny: false, aborted: true };
        }
        throw providerUnavailableError();
      }
      if (!response.ok) {
        handleProviderFailure(name, response.status);
        const classified = classifyStatus(response.status);
        const err = new Error(classified.message);
        err.code = 'PROVIDER_UNAVAILABLE';
        err.providerStatus = response.status;
        err.retryable = classified.retryable;
        throw err;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let sentAny = false;

      if (signal) {
        if (signal.aborted) reader.cancel().catch(() => {});
        else signal.addEventListener('abort', () => reader.cancel().catch(() => {}), { once: true });
      }

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const raw of lines) {
          const line = raw.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') continue;
          try {
            const json = JSON.parse(payload);
            const choice = json?.choices?.[0] || {};
            const delta = choice?.delta?.content || '';
            const reasoning = choice?.delta?.reasoning_content || choice?.delta?.reasoning || '';
            // Handle reasoning-only chunks (no content)
            if (reasoning) {
              sentAny = true;
              if (typeof onReasoning === 'function') await onReasoning(reasoning);
            }
            // Handle content delta (may be empty string - that's fine, just skip)
            if (delta) {
              sentAny = true;
              if (typeof onDelta === 'function') await onDelta(delta);
            }
            // If we got a chunk with neither content nor reasoning but finish_reason,
            // the stream is ending - don't treat as an error
            if (!delta && !reasoning && choice?.finish_reason) {
              // Stream ended normally, no more chunks expected
            }
          } catch { /* skip malformed chunk */ }
        }
      }
      // Early stream end: if we never sent any content but stream completed,
      // return sentAny=true so the caller doesn't show a generic error
      return { reply: '', sentAny };
    },
  };
}

module.exports = { createOpenAICompatProvider };