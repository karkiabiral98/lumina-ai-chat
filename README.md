# Lumina AI Chat

A full-stack AI chat application with streaming responses, model selection, and web search integration.

## Quick Start

### Install Dependencies
```bash
npm install
```

### Run the Server
```bash
node server.js
```

The server runs on `PORT` (default 3000) and serves the frontend at `http://localhost:3000`.

### Run Tests
```bash
npm test
```

### With FreeLLMAPI Router

Set the following environment variables in `.env` (never commit .env to git):

```env
# FreeLLMAPI Router (primary AI provider)
ROUTER_API_KEY=your_router_key_here
ROUTER_BASE_URL=https://api.freellmapi.com/v1/chat/completions
ROUTER_MODEL=auto

# Your preferred Groq key as fallback (optional)
GROQ_API_KEY=your_groq_api_key_here
```

The router is configured as the default AI provider. When the router is unavailable or has no API key, the system falls back to Groq.

## Architecture

### Frontend (`public/`)
- Static HTML/CSS/vanilla JavaScript (no build step)
- Conversation history persists in browser `localStorage`
- Real-time streaming responses via Server-Sent Events (SSE)
- Markdown rendering with DOMPurify and syntax highlighting

### Backend (`server.js`)
- Express server serving frontend and API endpoints
- Proxies chat requests to AI providers (FreeLLMAPI router → Groq)
- Rate limiting, CORS allowlist, security headers
- Model selection and provider management

### Features

#### Model Selection
- AI provider selection via `AI_PROVIDER` env var (defaults to 'router')
- Dynamic model catalog with live router models
- Vision-capable model detection for image attachments

#### Web Search
- Integrated web search toggle (Tavily or Brave)
- Search results appear inline in chat
- Disabled when `SEARCH_API_KEY` is not configured

#### File Attachments
- Support for text files and images (vision models only)
- Upload service with size limits
- File content included in chat context

#### Session Management
- User sessions with activity tracking
- Usage statistics recording
- 30-day session lifetime (configurable)

## Configuration

Copy `.env.example` to `.env` and fill in your keys:

```bash
# Provider keys (set only one to enable that provider)
GROQ_API_KEY=your_groq_key
ROUTER_API_KEY=your_router_key
OPENROUTER_API_KEY=your_openrouter_key
GEMINI_API_KEY=your_gemini_key

# Server settings
PORT=3000
ALLOWED_ORIGINS=http://localhost:3000
RATE_LIMIT=30

# Provider selection (default: router)
AI_PROVIDER=router

# Web search
SEARCH_PROVIDER=tavily
SEARCH_API_KEY=your_search_key

# Uploads
UPLOAD_MAX_BYTES=4194304
```

### Environment Variables

| Variable | Purpose | Required |
|----------|---------|----------|
| `ROUTER_API_KEY` | FreeLLMAPI router key (enables router) | No (fallback to Groq) |
| `GROQ_API_KEY` | Groq API key (fallback provider) | No |
| `AI_PROVIDER` | Default AI provider module | No (defaults to router) |
| `PORT` | Server port | No (default: 3000) |
| `ALLOWED_ORIGINS` | CORS allowlist | No (localhosts included) |
| `RATE_LIMIT` | Requests per IP per minute | No (default: 30) |
| `SEARCH_API_KEY` | Web search API key | No (disables search feature) |
| `SEARCH_PROVIDER` | Search provider: `tavily` or `brave` | No (default: `tavily`) |
| `SEARCH_MAX_RESULTS` | Max results per search (clamped 1–10) | No (default: 5) |

### NEEDS MY OK — Search Setup (Tavily or Brave)

**You must do this before web search works. The app will not leak keys — they stay server-side only.**

1. **Pick one provider:**
   - **Tavily** — free tier: 1,000 searches/month at tavily.com → "Get API Key"
   - **Brave Search** — free tier: 2,000 queries/month at brave.com/search/api → "Get Started" → "API Key"

2. **Add to your `.env` (copy from `.env.example` and edit):**
   ```env
   SEARCH_PROVIDER=tavily          # or 'brave'
   SEARCH_API_KEY=your_key_here    # paste the key you got
   SEARCH_MAX_RESULTS=5            # optional, 1–10 (default 5)
   ```

3. **Restart the server** so the new env vars are read:
   ```bash
   # Ctrl+C to stop, then:
   node server.js
   ```

4. **Verify it works:**
   - Open the chat UI.
   - The search toggle (magnifier icon) should be visible and enabled.
   - Send a message with search on — you should see "Searching..." then sources appear.
   - If the toggle is hidden, check the server console for "Search provider (tavily/brave) request failed" — the key may be invalid or the provider unreachable.

> **Security:** The key never leaves the server. `/api/search-status` returns only the provider name (`tavily` or `brave`) and `enabled: true/false` — never the key value or env var name.

## Development

### Running Locally

```bash
# Start server with environment variables
NODE_ENV=development PORT=3001 ALLOWED_ORIGINS=http://localhost:3001 npm start
```

### Production Mode

Set `NODE_ENV=production` to enable HTTP→HTTPS redirect and HSTS (requires TLS at your proxy/platform).

### Adding New AI Providers

1. Create a new provider module in `src/providers/` following the OpenAI-compatible pattern
2. Export the provider from `src/providers/index.js` in the registry
3. Update `.env.example` with the provider's required environment variables
4. The system automatically picks up new providers based on environment variable presence

## Security

- Never commit `.env` to version control
- All API keys are kept server-side only
- Input validation and sanitization
- Security headers (CSP, HSTS when configured)
- Rate limiting per IP

## Code Structure

- `public/` - Frontend static assets
- `server.js` - Express application entry point
- `src/` - Source code:
  - `controllers/` - API endpoint handlers
  - `providers/` - AI provider integrations
  - `services/` - Business logic services
  - `utils/` - Utility functions
  - `validation/` - Request validation schemas
- `tests/` - Node.js test suite

## License

This project is part of the Lumina redesign effort. See [REDESIGN.md](./REDESIGN.md) for design specifications.