// Shared OpenAI-compatible chat/completions client used by every provider
// (Groq, OpenRouter, Gemini's OpenAI endpoint all speak this wire format).
// One implementation, per-provider config. Keys stay server-side.
const { providerNotConfiguredError, providerUnavailableError } = require('./interface.js');
const config = require('../config/index.js');

const TIMEOUT_MS = Number(process.env.AI_FETCH_TIMEOUT_MS || 60000);

// Redaction patterns for API keys / tokens
const KEY_PATTERNS = [
  /\bAIza[0-9A-Za-z\-_]{20,}\b/g,       // Google API keys
  /\bsk-[0-9A-Za-z]{20,}\b/g,            // OpenAI-style keys
  /\bBearer\s+[0-9A-Za-z\-_]{20,}\b/gi,  // Bearer tokens
  /\b[0-9a-f]{32,}\b/gi,                 // Long hex tokens
];

function redactSecrets(text) {
  if (!text) return '';
  let out = String(text);
  for (const re of KEY_PATTERNS) {
    out = out.replace(re, '[REDACTED]');
  }
  return out;
}

// Truncate to max length and redact
function safeExcerpt(text, maxLen = 200) {
  if (!text) return '';
  const redacted = redactSecrets(text);
  if (redacted.length <= maxLen) return redacted;
  return redacted.slice(0, maxLen) + '…';
}

function handleProviderFailure(name, status, response, model) {
  // Synchronous log (for existing tests / backward compatibility)
  console.error(`AI provider (${name}) returned status ${status}`);

  // Enhanced async log with safe excerpt — only if response has a readable body.
  // Deferred to next tick so it doesn't affect existing test assertions.
  if (response && typeof response.text === 'function') {
    setImmediate(async () => {
      let excerpt = '';
      try {
        const text = await response.text();
        if (text) {
          let parsed = null;
          try { parsed = JSON.parse(text); } catch { /* not JSON */ }
          // Try common error shapes: { error: { message, code } } or { message, code }
          const errMsg = parsed?.error?.message || parsed?.message || parsed?.error || '';
          const errCode = parsed?.error?.code || parsed?.code || '';
          const parts = [];
          if (errMsg) parts.push(String(errMsg));
          if (errCode) parts.push(`code=${errCode}`);
          excerpt = parts.join('; ') || text;
        }
      } catch { /* ignore read/parse errors */ }
      // Only log enhanced line if we extracted something useful
      if (excerpt) {
        const safe = safeExcerpt(excerpt);
        const modelPart = model ? ` model=${model}` : '';
        console.error(`AI provider (${name}) returned status ${status}${modelPart}${safe ? ` error="${safe}"` : ''}`);
      }
    });
  }
}

function handleNetworkError(name, err) {
  // Log the provider name and a short reason code only — never URLs,
  // request bodies or keys. undici wraps network failures in a TypeError
  // whose `cause` carries the real code (ECONNREFUSED, ENOTFOUND, ...).
  const detail = err?.cause;
  const reason = detail?.code || err?.code || detail?.name || 'network error';
  console.error(`AI provider (${name}) failed: ${reason}`);
}

// Build the error thrown when a provider request fails before a response.
// Router network failures get a specific "router is not running" message;
// other providers keep the generic unavailable message. Network failures
// are retryable so the fallback chain can try the next provider.
function networkUnavailableError(name, cause) {
  handleNetworkError(name, cause);
  const err = providerUnavailableError();
  err.retryable = true;
  if (name === 'router') {
    err.message = 'The AI router is not running. Please make sure the router is running, then try again.';
  }
  return err;
}

function classifyStatus(status, isProd) {
  if (status === 401 || status === 403) {
    // In production, don't expose key details to users
    if (isProd) {
      return { message: 'The AI service is unavailable right now. Please try again later.', retryable: false };
    }
    return { message: 'The AI provider rejected the API key or account (check key/credits on the provider).', retryable: false };
  }
  if (status === 402 || status === 429) return { message: 'The AI is busy, try again in a minute.', retryable: true };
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

  // Build the common request body with generation parameters
  function buildRequestBody(messages, useModel, opts = {}) {
    // temperature: use opts if a number was passed, else config default (0.3).
    // Always clamp to [0, 1] so a bad config or a bad opts value never leaks
    // through to the provider.
    const rawTemp = typeof opts.temperature === 'number' ? opts.temperature : config.temperature;
    const clampedTemp = Math.max(0, Math.min(1, rawTemp));

    const body = {
      model: useModel,
      messages,
      temperature: clampedTemp,
    };
    // Per-call override (F2 title call passes a small cap like 16).
    // Falls back to the static config value; neither set → provider default.
    if (typeof opts.max_tokens === 'number' && Number.isFinite(opts.max_tokens) && opts.max_tokens > 0) {
      body.max_tokens = Math.max(1, Math.floor(opts.max_tokens));
    } else if (typeof config.maxTokens === 'number' && config.maxTokens > 0) {
      body.max_tokens = config.maxTokens;
    }
    if (opts.stream === true) {
      body.stream = true;
    }
    return body;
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
        response = await post(buildRequestBody(messages, useModel, opts));
      } catch (err) {
        if (err && err.name === 'AbortError') throw providerUnavailableError();
        throw networkUnavailableError(name, err);
      }
      if (!response.ok) {
        // Clone response for logging if possible; fall back to the original.
        let logResponse = response;
        try { if (typeof response.clone === 'function') logResponse = response.clone(); } catch { logResponse = response; }
        handleProviderFailure(name, response.status, logResponse, useModel);
        const isProd = config.isProd === true;
        const classified = classifyStatus(response.status, isProd);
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
        response = await post(buildRequestBody(messages, useModel, { stream: true }), signal);
      } catch (err) {
        if (err && err.name === 'AbortError' && signal && signal.aborted) {
          return { reply: '', sentAny: false, aborted: true };
        }
        throw networkUnavailableError(name, err);
      }
      if (!response.ok) {
        // Clone response for logging if possible; fall back to the original.
        let logResponse = response;
        try { if (typeof response.clone === 'function') logResponse = response.clone(); } catch { logResponse = response; }
        handleProviderFailure(name, response.status, logResponse, useModel);
        const isProd = config.isProd === true;
        const classified = classifyStatus(response.status, isProd);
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