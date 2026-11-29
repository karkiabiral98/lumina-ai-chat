// Web search providers (P5). Two OpenAI-compatible-free, key-based APIs:
//   tavily: POST https://api.tavily.com/search        { api_key, query, max_results }
//   brave:  GET  https://api.search.brave.com/res/v1/web/search { q }  + X-Subscription-Token
// The key stays server-side. Never logged, never sent to the browser.
// On failure we throw a generic Error with code 'SEARCH_UNAVAILABLE' — the
// chat flow catches it and answers without search results rather than dying.
const config = require('../config/index.js');

const TIMEOUT_MS = 15000;

class SearchError extends Error {
  constructor(message, code = 'SEARCH_UNAVAILABLE') {
    super(message);
    this.code = code;
  }
}

function isSearchConfigured() {
  return !!config.searchApiKey
    && (config.searchProvider === 'tavily' || config.searchProvider === 'brave');
}

function searchDisabledReason() {
  if (!config.searchApiKey) return 'Web search is not available right now.';
  if (config.searchProvider !== 'tavily' && config.searchProvider !== 'brave') {
    return `Web search provider "${config.searchProvider}" is not supported. Use tavily or brave.`;
  }
  return null;
}

function withTimeout(ms) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  return { ac, timer };
}

async function searchTavily(query, maxResults) {
  const { ac, timer } = withTimeout(TIMEOUT_MS);
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: config.searchApiKey,
        query,
        max_results: maxResults,
        search_depth: 'basic',
        include_answer: false,
      }),
      signal: ac.signal,
    });
    if (!res.ok) {
      console.error(`Search provider (tavily) returned status ${res.status}`);
      throw new SearchError('The search service is unavailable right now. Please try again later.');
    }
    const data = await res.json();
    const results = Array.isArray(data && data.results) ? data.results : [];
    return results.slice(0, maxResults).map((r, i) => ({
      index: i + 1,
      title: String(r.title || '').trim() || 'Untitled',
      url: String(r.url || '').trim(),
      snippet: String(r.content || '').trim().slice(0, 500),
      date: String(r.published_date || r.publishedDate || r.date || '').trim().slice(0, 30),
    })).filter(r => r.url);
  } catch (err) {
    if (err && err.name === 'AbortError') throw new SearchError('The search service timed out. Please try again later.');
    if (err instanceof SearchError) throw err;
    console.error('Search provider (tavily) request failed');
    throw new SearchError('The search service is unavailable right now. Please try again later.');
  } finally {
    clearTimeout(timer);
  }
}

async function searchBrave(query, maxResults) {
  const { ac, timer } = withTimeout(TIMEOUT_MS);
  try {
    const url = new URL('https://api.search.brave.com/res/v1/web/search');
    url.searchParams.set('q', query);
    url.searchParams.set('count', String(maxResults));
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Subscription-Token': config.searchApiKey,
      },
      signal: ac.signal,
    });
    if (!res.ok) {
      console.error(`Search provider (brave) returned status ${res.status}`);
      throw new SearchError('The search service is unavailable right now. Please try again later.');
    }
    const data = await res.json();
    const results = Array.isArray(data && data.web && data.web.results) ? data.web.results : [];
    return results.slice(0, maxResults).map((r, i) => ({
      index: i + 1,
      title: String(r.title || '').trim() || 'Untitled',
      url: String(r.url || '').trim(),
      snippet: String(r.description || '').trim().slice(0, 500),
      date: String(r.page_age || r.published || r.date || '').trim().slice(0, 30),
    })).filter(r => r.url);
  } catch (err) {
    if (err && err.name === 'AbortError') throw new SearchError('The search service timed out. Please try again later.');
    if (err instanceof SearchError) throw err;
    console.error('Search provider (brave) request failed');
    throw new SearchError('The search service is unavailable right now. Please try again later.');
  } finally {
    clearTimeout(timer);
  }
}

// Search the web. Returns a normalized array of { index, title, url, snippet }.
async function searchWeb(query) {
  if (!isSearchConfigured()) {
    throw new SearchError(searchDisabledReason() || 'Web search is not available right now.', 'SEARCH_NOT_CONFIGURED');
  }
  const q = String(query || '').trim().slice(0, 400);
  if (!q) return [];
  const max = config.searchMaxResults;
  return config.searchProvider === 'brave' ? searchBrave(q, max) : searchTavily(q, max);
}

// Build the grounded system prompt fragment fed to the model.
function buildSearchContext(results) {
  if (!results.length) return '';
  const lines = results.map(r => {
    const dateStr = r.date ? ` (date: ${r.date})` : '';
    return `[${r.index}] ${r.title}${dateStr}\nURL: ${r.url}\n${r.snippet}`;
  });
  return [
    '--- LIVE WEB SEARCH RESULTS ---',
    'You have been given live web search results below. Use them to answer the question.',
    'When you use a result, cite it inline with its number in square brackets (e.g. [1]) or source titles.',
    'Only cite sources you actually used.',
    'If the results do not contain the answer, say "I could not find this in the search results" instead of guessing or inventing facts.',
    '',
    lines.join('\n\n'),
    '--- END SEARCH RESULTS ---',
  ].join('\n');
}

module.exports = { SearchError, isSearchConfigured, searchDisabledReason, searchTavily, searchBrave, searchWeb, buildSearchContext };