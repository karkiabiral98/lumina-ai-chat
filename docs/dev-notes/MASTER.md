# MASTER BUILD: finish Lumina as a full AI website

## Context
- Existing Lumina app: Express backend + static frontend in public/
  (dark charcoal + green, sidebar, settings, Privacy Policy, Terms,
  cookie settings). KEEP THE CURRENT LOOK. Only add what is missing.
- I run the app myself on http://localhost:3001. Never start anything on
  port 3000 or 3001. For tests use throwaway ports and shut them down.
- Provider keys live in .env. AI_PROVIDER is env-configurable
  (default groq). OpenRouter may have no credits: never loop-call a
  failing provider.

## Hard rules
1. Never read, print, search inside, or commit .env. Never print keys.
2. Never run taskkill/kill or stop node processes (OmniRoute runs on
   node too). Never run `git commit` (I commit myself).
3. Database is SQLite (node:sqlite on Node 24 if it works, else
   better-sqlite3). No PostgreSQL, no Prisma, no Docker.
4. Ask before installing a package, but batch all packages needed for a
   phase into ONE request. Prefer few dependencies.
5. Server-side everything: validation (Zod), auth checks, ownership
   checks. Never trust user IDs from the frontend.
6. No fake data, no fake auth, no mock AI answers in production code.
   Mocks only inside tests.
7. Do NOT stop between phases. After each phase: run your own tests
   (curl on a throwaway port, node scripts), fix errors, append a short
   entry to PROGRESS.md (what changed, files, how I test it, anything
   needing my input), then continue to the next phase.
8. If you are blocked (missing API key, a decision only I can make),
   write it in PROGRESS.md under "NEEDS MY INPUT", skip that part, and
   continue with the next phase.
9. If PROGRESS.md already exists, read it first and continue from the
   first unfinished phase.

## Phases
P1 Modular backend + SQLite persistence
   - src/config, routes, controllers, services, db, providers,
     validation, middleware. server.js becomes a small entry file.
   - Tables: conversations, messages (FKs, indexes, timestamps).
   - REST: create/list/get/rename/delete/search conversations, save and
     load messages. Frontend sidebar uses the backend, history survives
     refresh. One-time silent import of old localStorage chats.
   - Provider module (src/providers/groq.js) behind AI_PROVIDER.

P2 Chat quality (ChatGPT/Claude level)
   - Streaming responses (SSE), Stop generation (AbortController).
   - Markdown rendering with sanitised HTML (no XSS), code blocks with
     syntax highlight and a Copy button.
   - Regenerate last answer, edit a user message and resend, copy
     message, rename/delete chat (already in P1).
   - Show reasoning/"thinking" text separately if the model returns it.

P3 Multi-provider + model selector (DeepSeek/Gemini style)
   - Common provider interface: listModels, chat, stream, errors.
   - Providers: groq, openrouter, gemini (each only enabled if its key
     exists in .env; never expose keys to the frontend).
   - Model dropdown in the chat header from GET /api/models, remember
     the last choice per user. Clear error messages if a provider is
     down or out of credits. Request timeouts.

P4 Authentication and user isolation
   - Register, login, logout, account settings, delete account.
   - Argon2id (use the `argon2` package; if install fails, use
     scrypt from node:crypto and say so in PROGRESS.md).
   - Server-side sessions in SQLite, HttpOnly + SameSite cookie, Secure
     in production, session rotation after login, expiry, revoke.
   - CSRF protection, login rate limiting, generic error messages.
   - Every conversation belongs to a user; every query filters by the
     session user id. Guests are redirected to login for chat.
   - Password reset: token table, link printed to the server console in
     development (no email service yet), clearly marked in README.
   - UI: login/register pages in the existing Lumina style; real name
     and plan in the sidebar footer instead of "Guest".

P5 Perplexity-style web search mode
   - A "Search the web" toggle in the composer. Backend calls a search
     API chosen by an env var (SEARCH_PROVIDER, SEARCH_API_KEY; support
     Tavily and Brave). If no key is set, disable the toggle and show
     why.
   - Feed the top results to the model and show numbered source
     citations with links under the answer.

P6 Files and images
   - Upload images and text/PDF files (size/type limits, server-side
     validation, stored in data/uploads, never executable).
   - Text files: include extracted text in the prompt.
   - Images: only send to a model that supports vision (flag it per
     model); otherwise show a clear message.

P7 Usage, admin, safety
   - usage_records table (user, provider, model, tokens if the provider
     reports them, status, time). Per-user daily limit from env.
   - Roles user/admin. Admin dashboard: users, conversations, message
     and request counts, provider availability. Admins must NOT read
     users' conversation text. Audit log for admin actions.
   - Helmet, strict CORS allowlist, body size limits, rate limits,
     safe error responses, no stack traces to the client.

P8 Legal, deploy prep, tests
   - Update Privacy Policy and Terms to match what is really
     implemented. Contact details: placeholder marked for my
     confirmation. No invented compliance claims.
   - .env.example (no real values), .gitignore, README.md (setup, run,
     env vars, how to deploy to Render/Railway, backup of the SQLite
     file), /health endpoint, graceful shutdown, structured logging.
   - Automated tests (node:test or vitest) for: auth, user isolation,
     conversation/message persistence, validation, rate limiting, CSRF,
     provider errors with mocked providers. Run them.
   - Do not claim HTTPS or "completely secure". Add a SECURITY.md
     checklist listing what is and is not covered.

## Final report (after P8)
Short list: what works, how to test each phase in the browser at
http://localhost:3001, env vars I must set, known limitations.