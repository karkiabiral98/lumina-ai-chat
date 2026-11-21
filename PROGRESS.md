# PROGRESS.md — Lumina multi-phase build

Rules from MASTER.md: SQLite only, no PostgreSQL/Prisma/Docker; server-side
validation/ownership; never read or print `.env`; never run taskkill/kill/git
commit; tests on throwaway ports only (never 3000/3001); nothing killed that I
didn't start; phases run without stopping; if blocked, note NEEDS MY INPUT and
continue.

---

## P1 — Modular backend + SQLite persistence — DONE (2026-11-19)

What changed:
- Split the monolithic `server.js` into `src/config`, `src/db`, `src/validation`,
  `src/middleware`, `src/providers`, `src/services`, `src/controllers`,
  `src/routes`, `src/app.js`; root `server.js` is now a thin entrypoint
  (`./src/app` + `config.port`).
- SQLite via built-in `node:sqlite` (`DatabaseSync`, WAL, foreign keys ON).
  Tables `conversations` and `messages` (FK ON DELETE CASCADE, timestamps,
  indexes on `conversations(updated_at)` and `messages(conversation_id, id)`).
  DB path from `DB_PATH` (default `./data/lumina.db`).
- REST: list/create/get/rename/delete/search conversations, load/save messages,
  one-time legacy import (`POST /api/conversations/import`), plus
  `DELETE /:id/messages/:messageId` (truncate from a message — powers
  Regenerate) and `POST /api/conversations/clear` (Settings → Clear history).
- Inputs validated with Zod; unknown API routes return JSON 404; generic error
  handler (no stack traces to client).
- Frontend (`public/script.js`): sidebar history now loads from the backend
  (server-side search, 200ms debounce), conversations survive refresh,
  `localStorage` only keeps `ai-chat:currentId` (UI pointer) and the
  `ai-chat:imported` flag. One-time silent import of the legacy
  `ai-chat:conversations` localStorage store runs at boot (localStorage copy
  left intact). Delete/rename/new-chat/select/clear-history are API-backed.
- AI provider behind `src/providers/groq.js` with `AI_PROVIDER` env var
  (default `groq`). Keys server-side only; nothing new exposed to the browser.
- `.gitignore` gains `data/`; `.env.example` documents `DB_PATH` and
  `AI_PROVIDER`.

Files: `src/config/index.js`, `src/db/{index,conversations}.js`,
`src/validation/schemas.js`, `src/middleware/{security,cors,rateLimit,errorHandler}.js`,
`src/providers/{interface,groq,index}.js`, `src/services/{chatService,conversationService}.js`,
`src/controllers/{chatController,conversationController}.js`,
`src/routes/{chat,conversations}.js`, `src/app.js`, `src/server.js`,
`server.js` (thin), `public/script.js`, `.gitignore`, `.env.example`.

How to test at http://localhost:3001 (your instance, already running or restarted
by you):
1. Hard-refresh. Existing localStorage history is imported silently once
   (watch Network tab for POST /api/conversations/import); "New chat" button
   and Ctrl/Cmd+N create a conversation via POST /api/conversations.
2. Send a message — user + assistant bubbles persist; sidebar shows the
   derived title; refresh the page — the conversation and messages reload.
3. Search box filters server-side (try a keyword). Rename (pencil), delete
   (trash), and Settings → Clear conversation history all hit the API.
4. Regenerate still works (now via truncate-at-message + re-ask; needs a
   working provider to actually produce a new answer).
Note: npm must have `zod` installed (`npm install` — done). No other packages.

Verified on a throwaway instance (port 3107, `DB_PATH=:memory:`): conversation
create, message add, truncation-from-message, clear-all, Zod 400s on bad input,
404 JSON on unknown API routes. Not yet verified in a browser (needs your
restart of :3001 and your eye on the UI).

API behavior preserved: CSP/security headers, CORS allowlist, rate limiter,
legal extensionless routes, static serving, HTTP→HTTPS redirect in production,
HSTS only with `HTTPS_VERIFIED=true`.

NEEDS MY INPUT:
- AI provider: your Groq key hit "credits exhausted" earlier (server-side 401).
  The app works; chat itself needs a working key/credits. OpenRouter cannot be
  tested without credits either. Do NOT loop-call the provider — one failed
  probe is enough.
- Your instance on :3001 runs the OLD monolith until you restart it. I never
  start/stop it.

---

## P2 — Chat quality — DONE (2026-11-19)

What changed:
- DB migration: `messages.reasoning` column (additive `ALTER TABLE` for existing
  DBs; `''` default). Messages round-trip reasoning text.
- Groq provider extracts reasoning from `message.reasoning_content`/`reasoning`
  (chat) and `delta.reasoning_content`/`reasoning` (stream). Frontend renders it
  in a collapsible "Thinking" block, auto-collapsed when the answer arrives.
- SSE now forwards `{ reasoning }` events in addition to `{ delta }`; same
  wire format otherwise. Non-stream `/api/chat` returns `{ reply, reasoning, usage }`.
- "Edit and resend" button on user messages (truncates from that message
  onward server-side via `DELETE /api/conversations/:id/messages/:messageId`,
  then re-sends the edited text). "Regenerate" uses the same truncation.
- Copy button now on EVERY message (user and assistant). Regenerate/copy/edit
  buttons wired via one `makeActionButton` helper.
- Assistant replies persist with their reasoning; Abort (Stop) path persists it
  too. Streaming error paths and the unconfigured-provider SSE path return
  generic errors only.

Files: `src/db/index.js`, `src/db/conversations.js`, `src/validation/schemas.js`,
`src/providers/groq.js`, `src/controllers/chatController.js`,
`src/controllers/conversationController.js`, `public/script.js`,
`public/style.css` (`.reasoning-block`).

How to test at :3001 (after restart):
1. Send a message — answer streams; if the model emits reasoning, a
   "Thinking" section appears above the bubble and auto-collapses.
2. Reload — reasoning is still there (persisted).
3. Pencil icon on one of YOUR messages — edit → resend; everything after it
   is replaced.
4. Copy icon on any bubble copies its text; regenerate still works.

Verified: reasoning round-trip through the API on a throwaway instance
(201 + stored + returned). Unconfigured provider returns SSE `{error}` event
with generic text. Not yet verified: live reasoning display in a browser
(needs your restart + a model that emits reasoning; groq `openai/gpt-oss-120b`
does emit it).

NEEDS MY INPUT:
- Live provider test still pending your working key/credits.

---

## P3 — Multi-provider + model selector — DONE (2026-11-19)

What changed:
- Shared OpenAI-compatible client (`src/providers/openaiCompat.js`) with
  timeouts (AbortController, `AI_FETCH_TIMEOUT_MS` default 60s) and per-status
  client-safe error text (401/403 key/credits, 402/429 out-of-credits or
  rate-limit, 5xx provider down). Keys server-side only.
- Providers now env-configurable per key, not just AI_PROVIDER:
  - `groq`  → GROQ_API_KEY / AI_API_KEY (default URL/model overridable via
    AI_PROVIDER_URL / AI_MODEL)
  - `openrouter` → OPENROUTER_API_KEY (OPENROUTER_MODEL, OPENROUTER_BASE_URL)
  - `gemini` → GEMINI_API_KEY (GEMINI_MODEL, GEMINI_BASE_URL)
- Static model catalog in `src/providers/index.js` (6 models across the three
  providers) + `GET /api/models` returning `{ id, provider, label, vision, enabled }`.
  `enabled` reflects key presence; no keys are ever serialized.
- Chat endpoints accept `model` in the body (validated as a string, matched
  against the catalog). Unknown model → 400 (never silently falls back to
  the default provider). Missing key for the chosen provider → 503 JSON.
- Header dropdown (`#model-select`, Lumina-styled, `<select>` = keyboard
  accessible) lists the catalog; disabled models are shown greyed with
  "unavailable"; the last choice is remembered per browser via
  `ai-chat:model` localStorage key (consent-gated like other prefs — note:
  stored only when functional cookies are allowed).
- Stream path sends `{ messages, model }` only when a non-default model is
  selected; otherwise the server default applies.

Files: `src/providers/{index,openaiCompat,groq,openrouter,gemini}.js`,
`src/services/chatService.js`, `src/controllers/chatController.js`,
`src/validation/schemas.js`, `src/routes/chat.js`, `public/index.html`,
`public/script.js`, `public/style.css` (`.model-select`), `.env.example`.

How to test at :3001 (after restart):
1. Header shows a model dropdown; the two Groq models are selectable,
   OpenRouter/Gemini entries read "unavailable" until you set their keys.
2. Switch model — next request uses it (stream and non-stream).
3. Refresh — the choice persists (needs functional cookie consent enabled).
4. `curl /api/models` — enabled flags match your env keys.

Verified on a throwaway instance: unknown model → 400; known model without key
→ 503; `/api/models` lists 2 enabled (groq) + 4 disabled; no keys in output.

NEEDS MY INPUT:
- To make OpenRouter/Gemini selectable, set their keys in `.env` and restart.
- OpenRouter still reports credits exhausted for your account — chat quality
  through that route will need a top-up.

---

## Helmet hardening (2026-11-19, per explicit instruction)

What changed:
- Installed `helmet@^8.3.0` (only new package; no other deps touched).
- `src/middleware/security.js`: helmet wired in `securityHeaders` with
  `contentSecurityPolicy: false` (our CSP below, unchanged),
  `strictTransportSecurity: false` (HSTS only when HTTPS_VERIFIED=true, unchanged),
  `referrerPolicy: false` (strict-origin-when-cross-origin), `xFrameOptions: false`
  (DENY). Helmet contributes: COOP, CORP, Origin-Agent-Cluster,
  X-DNS-Prefetch-Control, X-Download-Options, X-Permitted-Cross-Domain-Policies,
  X-XSS-Protection: 0, and removes X-Powered-By.
- Our CSP verbatim, exactly once: default-src 'self'; script-src 'self'
  https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline'
  https://fonts.googleapis.com https://cdnjs.cloudflare.com; font-src
  https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'

How to test at :3001: restart your instance, then check response headers
(curl -D -) — CSP once, COOP/CORP/etc present, no X-Powered-By. Fonts and
CDN assets are covered by the CSP (stylesheet link from fonts.googleapis.com,
font files from fonts.gstatic.com, highlight.js CSS/scripts from cdnjs,
no inline <script> anywhere in public/). Hard-refresh and watch the console.

Verified: headers on a fresh throwaway port (3150) show the full set, CSP
exactly once, X-Powered-By absent. NOTE: an earlier check appeared to show
helmet "missing" because port 3107 was held by a stale throwaway instance
running pre-helmet code — not a code bug.
Not verified: real browser console (no browser automation on this machine);
please hard-refresh :3001 and confirm no CSP violations in DevTools.

HOUSEKEEPING (needs attention, not mine to fix):
- Port 3107 is held by an orphaned throwaway instance from my testing
  (node.exe "server.js", PID 23480, started 2026-11-19 14:40:55). I don't
  kill node processes per your standing rule. You can close it or tell me
  to proceed differently.

---

## P4 — Accounts: register/login/logout/me/settings/delete + user isolation — DONE (code + API-verified 2026-11-19)

### Task 1 — CSP: moved forgot/reset inline scripts to external JS (2026-11-21)
- Created `public/forgot-password.js` and `public/reset-password.js`, moved the inline `<script>` bodies from `public/forgot-password.html` and `public/reset-password.html` respectively (same pattern as `login.js`/`register.js`).
- Added `method="post" action="/api/auth/forgot-password"` to `#forgot-form` and `method="post" action="/api/auth/reset-password"` to `#reset-form` so a blocked script can never leak form values into the URL.
- Grep sweep of `public/*.html` for inline `<script>` / `onclick=`: all HTML files now reference only external scripts (`/auth.js`, `/login.js`, `/register.js`, `/forgot-password.js`, `/reset-password.js`, `/script.js`, plus CDN libs for `marked`/`DOMPurify`/highlight.js). No inline event handlers remain anywhere.
- `index.html` already clean.

### Task 2 — Llama 3.3 70B (Groq) removed from model catalog (2026-11-21)
- Removed `{ id: 'llama-3.3-70b-versatile', provider: 'groq', label: 'Llama 3.3 70B (Groq)', vision: false }` from the model catalog in `src/providers/index.js`.
- The UI at `POST /api/models` now returns only 5 models (was 6). Unconfigured providers still show as `enabled: false / unavailable` in the dropdown, matching the expected behavior (key-gating, not code-removal).
- No remaining `llama` references anywhere in the codebase.


What changed:
- Installed `argon2@^0.45.2` (argon2id). Works natively on this machine;
  scrypt fallback NOT needed.
- New: `src/db/users.js` (users, sessions, password_reset_tokens,
  usage_records, audit_logs; sliding-expiry sessions, token rotation,
  single-use reset tokens, all-sessions-revoked on password change/reset/delete).
- New: `src/middleware/auth.js` (`requireAuth`, `requireAdmin`, cookie parse,
  CSRF double-submit check with timingSafeEqual). Mutating methods require
  the `x-csrf-token` header to match the session's csrf_token (403 otherwise).
  Exempt: register/login/forgot/reset (rate-limited hard instead).
- New: `src/middleware/loginRateLimit.js` — 10-min window, 30/IP + 8/email.
- New: `src/controllers/authController.js` — register (409 generic), login
  (constant-time-ish floor, rotateSession), logout, me (`{user, csrfToken}`),
  updateMe (displayName), changePassword (verifies current, revokes OTHER
  sessions), deleteAccount (verifies password, cascades user+conversations+
  messages+sessions, audit log), forgotPassword (always 200 generic; link
  printed to SERVER CONSOLE only when NODE_ENV=development), resetPassword
  (single-use token, all sessions revoked).
- New: `src/routes/auth.js` (mounted at /api/auth; limiter on the four
  anonymous routes). Chat + conversations routers now mount `requireAuth`
  at the top — guests get 401 everywhere under /api/chat and
  /api/conversations.
- Rewritten: `src/controllers/conversationController.js` now passes
  `req.user.id` into every service call; every conversations query filters
  by user_id at the SQL layer. P4 started with these broken (old no-userId
  signatures) — fixed and verified.
- Rewritten: `src/controllers/chatController.js` records usage_records per
  request (status ok|unavailable|not_configured); logging never breaks a
  request.
- Frontend: new `public/login.html`, `register.html`, `forgot-password.html`,
  `reset-password.html` (existing Lumina style, noindex), `public/auth.css`,
  `public/auth.js` (shared authRequest + wireAuthForm; `?next=` validated to
  same-origin absolute path). `public/index.html` sidebar profile now shows
  avatar initials + display name + plan + sign-out icon; new "Account"
  settings section (profile display-name form, change-password form,
  delete-account button + confirm modal). `public/script.js`: `api()` and the
  SSE stream fetch send `credentials:'same-origin'` + `x-csrf-token`; 401 →
  redirect to /login?next=…; session probe at boot; logout buttons; account
  forms wired. Theme/sidebar/model prefs unchanged.
- Sessions: opaque 32-byte hex id; `lumina_sid` cookie, HttpOnly,
  SameSite=Lax, Secure when NODE_ENV=production; 30-day sliding expiry
  (touched on every request); rotation on login; revocation on
  password change/reset/account delete.
- `.env.example` documents SESSION_TTL_MS. `.gitignore` gains `.tmp-test/`.

How to test at :3001 (after restart — your instance is stale until you restart):
1. http://localhost:3001/login — sign in or register.
2. Sidebar footer shows your avatar/name/plan; sign-out icon works.
3. Settings → Account: change display name; change password (other sessions
   get signed out); delete account (requires password; irreversible).
4. Register a second browser/private window user — each sees ONLY their own
   conversations; cross-user access returns 404, not data.
5. Forgot password: in development the reset link prints to the server
   console (never in production); the link is single-use, 1-hour TTL.

Verified (throwaway ports, in-memory SQLite): 401 unauthenticated on
conversations/chat; 403 without CSRF header; register→me→create→message→
list round-trip; logout→401; wrong password→401; two-user isolation (404 on
read/rename/delete/addMessage/truncate across users; scoped lists);
dev reset-link flow end-to-end (link printed, token consumed once → 200,
reuse → 400, old password → 401, new password → 200).

NEEDS MY INPUT:
- No mail transport is configured anywhere. Password reset links are printed
  to the dev server console ONLY when NODE_ENV=development; in production the
  request is accepted but nothing is delivered. Wire a mail provider (or a
  webhook) before inviting real users, or reset stays unusable in prod.
- Browser verification of the new pages/sidebar/session boot is not done
  (no browser automation on this machine) — hard-refresh :3001 after restart
  and check the console.

HOUSEKEEPING (needs your attention, not mine to fix):
- My throwaway test instances are still listening (they run throwaway data
  dirs, none touch 3000/3001): 3161 (PID 5844), 3162 (PID 1324),
  3163 (PID 1347), 3164 (PID 1379, NODE_ENV=development). I don't kill node
  processes per your standing rule. Close them or tell me otherwise.
- Port 3107 remains held by the older orphan (PID 23480, flagged earlier).

---

## P5 — Perplexity-style web search — DONE (code + API-verified 2026-11-19)

What changed:
- New: `src/services/searchService.js` — Tavily (POST api.tavily.com/search)
  and Brave (GET api.search.brave.com/res/v1/web/search, X-Subscription-Token).
  One normalized shape: { index, title, url, snippet }. 15s timeout; errors
  become generic SEARCH_UNAVAILABLE / SEARCH_NOT_CONFIGURED (never leak the
  key or provider bodies). Key is server-side only.
- Config: SEARCH_PROVIDER (tavily|brave, default tavily), SEARCH_API_KEY,
  SEARCH_MAX_RESULTS (1-10, default 5) in src/config + .env.example.
- `GET /api/search-status` → { enabled, provider } or { enabled: false, reason }.
  Never exposes the key. The UI shows the reason inline when disabled.
- `chatBody` gains `search: z.boolean()` (default false).
- Chat/stream handlers: when `search: true`, the latest user message is the
  query; on search failure/absence the request DEGRADES to a normal answer and
  the SSE stream (or JSON) carries a `search: { used: false, note }` frame /
  `searchNote` field explaining why — the request is never dropped.
- Grounded answers: when results exist, a system message with the sources
  (numbered, with URLs) and the citation instruction ("cite inline as [n]") is
  prepended to the provider messages.
- Sources round-trip: additive `messages.sources` column (JSON array,
  ALTER TABLE migration guarded by PRAGMA table_info); `messageBody` accepts
  optional `sources[]` — **http/https URLs only** (rejects javascript:/data:);
  stored per assistant message; returned by the conversations API.
  Frontend renders a "Sources" list under the assistant bubble with
  noopener/nofollow links (defense-in-depth scheme check client-side too).
- UI: "Search" pill toggle in the composer (aria-pressed), disabled with an
  inline reason when the server says search is not configured; enabled state
  shows a short "Searching the web…" hint. SSE `sources` frames render the
  "Sources" block live; persisted on reload via the messages API.
- Toggle choice is NOT persisted (deliberate: per-question opt-in, no
  surprise search costs).

Files: src/services/searchService.js, src/services/chatService.js
(buildChatContext takes sources; lastUserQuery), src/controllers/
chatController.js (resolveSearch, searchStatus, both endpoints), src/routes/
chat.js, src/validation/schemas.js (chatBody.search, messageBody.sources),
src/db/index.js (sources column), src/db/conversations.js (rowToMessage,
addMessage), src/controllers/conversationController.js, public/index.html
(toggle + hint), public/script.js (toggle state, SSE frames, sources block,
persistence), public/style.css, .env.example.

How to test at :3001 (after restart):
1. Send a question with "Search" toggled ON without SEARCH_API_KEY set —
   the composer shows why search is off; the answer still arrives; a small
   italic note explains the degrade.
2. Set SEARCH_API_KEY (+ optionally SEARCH_PROVIDER=brave) in .env, restart —
   the toggle becomes enabled; ask a current-events question; numbered
   "Sources" appear under the answer and survive reload.
3. `curl /api/search-status` — enabled:true, no key in the output.

Verified (throwaway in-memory instances): /api/search-status disabled reason
without key; stream emits {"search":{used:false,note}} frame then completes
(real Groq response "pong"); sources persisted + returned by the API;
javascript:/data: source URLs → 400 both; Brave + Tavily normalizers and
429/401 classification with stubbed fetch (test-only stub, not in prod code);
grounded system-prompt injection contains numbered results + citation rule.
Not verified: a REAL successful search against the live Tavily/Brave API
(no key on this machine) and a real browser render of the toggle/sources —
please restart :3001, hard-refresh, and try both.

NEEDS MY INPUT: provide SEARCH_API_KEY (Tavily or Brave) to enable the live
path; otherwise the toggle stays disabled by design.
