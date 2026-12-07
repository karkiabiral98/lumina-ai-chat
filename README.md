# Lumina

Lumina is a full-stack AI chat application: a clean, fast web interface with streaming answers, study modes, and file attachments, backed by an Express + SQLite server that proxies to multiple AI providers with automatic fallback.

**Try it:** [https://lumina-ai-chat-1.onrender.com](https://lumina-ai-chat-1.onrender.com)
It runs on a free-tier host, so the first load after the app has been idle may take ~1 minute. Register a free account to try it out.

## Screenshots

| | |
|---|---|
| ![Dark theme, tutor mode](docs/screenshots/01-dark-tutor.png) | ![Light theme, chat mode](docs/screenshots/02-light-chat.png) |
| *Dark theme in tutor mode* | *Light theme in chat mode* |

| | |
|---|---|
| ![Quiz mode](docs/screenshots/03-quiz.png) | ![Mode starter chips](docs/screenshots/04-mode-chips.png) |
| *Quiz mode* | *Mode starter chips on an empty conversation* |

| | |
|---|---|
| ![Mobile layout at 390px](docs/screenshots/05-mobile-390.png) | ![Usage meter](docs/screenshots/06-usage-meter.png) |
| *Mobile layout (390px wide)* | *Daily usage meter above the composer* |

## Features

- **Streaming answers with a Stop button** — replies arrive word-by-word over a server-sent event stream; Esc or the Stop button cuts the stream short.
- **Study modes** — each conversation can run in Chat, Tutor, Quiz, Flashcards, or Namglish (Nepali) mode. Modes are fixed server-side prompts chosen from an allowlist; the client can never supply its own system prompt.
- **Smart auto titles** — after the first answer, the AI names the conversation for you (one attempt only, and it never overrides a title you set yourself).
- **Keyboard shortcuts** — `Ctrl+K` searches conversations, `Ctrl+Shift+O` starts a new chat, `Esc` stops a streaming reply, and Enter (configurable) sends.
- **Scroll-to-latest** — a button appears when you scroll up during a reply and jumps you back to the newest message.
- **Usage meter** — a small meter above the composer shows how many messages you've used in the last 24 hours against an optional daily limit; when the limit is hit, the server refuses new messages with a clear "try again tomorrow" message.
- **Dark, light, and system themes** — applied before first paint (no flash of the wrong theme), remembered with your consent via cookies.
- **File attachments** — attach up to 4 images, PDFs, or text files; text is read into context, and images are sent to vision-capable models only.
- **Markdown and code rendering** — answers are rendered as GitHub-flavored Markdown with syntax-highlighted code blocks, sanitized against XSS before display.
- **Model picker with multi-provider fallback** — pick a specific model or "Lumina Auto", which tries a chain of providers and falls back automatically if one is unavailable.
- **Optional web search** — a toggle asks the AI to ground its answer in web search results; off by default until a search key is configured.

## Security

Every control below is implemented in the named file and covered by the test suite:

| Control | Where |
|---|---|
| Argon2id password hashing | `src/controllers/authController.js` |
| DB-backed session cookies with rotation on login | `src/db/users.js`, `src/db/index.js` |
| CSRF protection (double-submit token, `x-csrf-token` header) | `src/middleware/auth.js` |
| Request-body validation with Zod schemas | `src/validation/schemas.js` |
| Rate limiting per IP (default 30/min), plus stricter per-IP *and* per-email limits on credential endpoints | `src/middleware/rateLimit.js`, `src/middleware/loginRateLimit.js` |
| Content-Security-Policy with `script-src 'self'` | `src/middleware/security.js` |
| CORS origin allowlist | `src/middleware/cors.js` |
| Ownership checks at the data layer — all queries are scoped to the logged-in user; a foreign user's conversation or attachment returns **404**, not 403 | `src/db/conversations.js`, tested in `tests/securityTrack3.test.js` |
| Single-use, SHA-256-hashed password-reset tokens (1-hour TTL, stored only as hashes) | `src/db/users.js` |
| Upload checks — magic-byte sniffing (PNG/JPEG/GIF/WEBP/PDF), random 128-bit stored filenames, non-executable 0600 permissions, size caps | `src/services/uploadService.js` |

`npm audit`: 0 vulnerabilities (checked 2026-12-07).

## Architecture

```
Browser (vanilla JS, no build step)
  │  fetch, streamed over SSE
  ▼
Express app            src/app.js
  ├── routes/          auth, chat, conversations, attachments
  ├── middleware/      auth + CSRF, rate limits, CORS, security headers
  ├── controllers/     request handlers
  ├── services/        chat service, auto-titling, uploads, web search, mode prompts
  ├── validation/      Zod schemas for every endpoint
  ├── providers/       router, gemini, groq, openrouter (+ model catalog, fallback chains)
  └── db/              node:sqlite — users, sessions, conversations, messages,
                      attachments, usage records (all queries user-scoped)
```

There are two entry points: `server.js` at the root starts the app, and `src/server.js` additionally seeds an optional demo account.

## Tech stack

- **Node.js** (built-in `node:sqlite`), Express 5, CommonJS
- **Frontend:** plain HTML/CSS/JavaScript in `public/` — no framework, no build step. Markdown, sanitization, and code highlighting use locally served copies of marked, DOMPurify, and highlight.js.
- **Database:** SQLite (WAL mode), zero config, stored under `data/`.

### Run it locally

```bash
npm install
```

```bash
# copy the example env file, then add at least one provider key
copy .env.example .env
```

```bash
npm start
```

```bash
npm test
```

The server then listens on `PORT` (default 3000). You need exactly one AI provider key — `GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY` (all in `.env.example`; `GROQ_API_KEY` is the simplest) — plus optional `PORT`, `RATE_LIMIT`, and `ALLOWED_ORIGINS`. See [DEPLOY.md](DEPLOY.md) for deployment notes.

## Testing

```bash
npm test
```

The suite uses Node's built-in test runner with the network disabled (no real provider calls) and an in-memory SQLite database. A fresh run on 2026-12-07: **342 tests, 342 pass, 0 fail.**

The 37 test files cover: security (CSRF, rate limits, IDOR/ownership, XSS sanitization, response headers), provider resolution and fallback, streaming behavior, auto-titling, the usage meter, keyboard shortcuts, study modes, file uploads, web search, SEO/legal pages, and demo-account seeding.

## Known limitations

- **Free-tier hosting:** the demo sleeps when idle, so the first request after a quiet period can take about a minute.
- **Ephemeral data:** the SQLite database and uploaded files live on the host's disk, which is not guaranteed to persist on the free tier.
- **No email delivery in production:** password reset is unavailable in production because there is no email service.
- **Provider availability varies by region:** some AI providers are not reachable from every country, which is why "Lumina Auto" walks a fallback chain.

### Roadmap

- Persistent database and upload storage (a mounted disk) so data survives redeploys
- Voice input
- PWA (installable, offline shell)

## Author

Built by Abiral Karki
