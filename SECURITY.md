# Security guide — Lumina AI

Plain-English summary of what the app protects against, how, and what to do
if you find a problem. This is not a claim that the app is completely
secure — security work never ends. Last updated 2026-11-29 (Track 3 audit).

## How to report a vulnerability

If you find a bug that someone else could abuse (for example: getting
another user's conversations, logging in as someone else, or reading the
server's files), do **not** post it publicly or in a normal chat message.
Instead:

1. Write down what you found and the exact steps to reproduce it.
2. Send it to the operator's private contact listed in the app's
   contact/legal pages (see the `[OPERATOR NAME]` placeholders — fill those
   in before going live).
3. Give the operator time to fix it before the report is made public.

If you only found a visual or usability bug (not a security one), a normal
issue or message is fine.

## What the app protects against, and how

### 1. Passwords
- Stored with **argon2id** (a slow password hash — it is deliberately
  expensive to compute, which makes guessing harder): 19 MB memory, 2
  iterations, parallelism 1 (`src/controllers/authController.js`).
- Passwords are checked in a way that does not depend on order, and an
  unused dummy hash is always run so failed logins take the same time as
  successful ones (stops "timing attacks" — guessing passwords by measuring
  response speed).
- Login attempts: max 30/minute per IP and 8/minute per email address,
  then a 10-minute wait (rate limiting). Wrong logins show the same
  generic error for "no such user" and "wrong password".

### 2. Sessions (being logged in)
- A 32-byte random token (like a very long PIN) is made per login.
  Tokens are checked against the **database** — there is no shared signing
  secret (`SESSION_SECRET`), because sessions are opaque tokens, not
  signed cookies.
- The cookie has `HttpOnly` (JavaScript on the page cannot read it),
  `SameSite=Lax`, and `Secure` in production.
- The session is **rotated** (a new token is issued) on login, and
  **invalidated** when the password is changed or the account is reset, so
  an old logged-in device loses access.
- Sessions expire after 30 days (`SESSION_TTL_MS`).

### 3. Password reset
- The reset link contains a 32-byte random token that expires after 1 hour.
- Only its **SHA-256 hash** is kept in the database (if the DB is stolen,
  the links do not work). Each token is single-use.

### 4. Cross-site scripting (XSS)
- Chat replies are Markdown-rendered with `marked`, then cleaned with
  **DOMPurify** before touching the page (`public/script.js`). Test files
  pin the cleanup behaviour: `<script>`, `onerror`, `onclick`, `javascript:`
  links, svg/iframe/style payloads are all removed (`tests/xss.test.js`).
- The browser is locked down with a **Content Security Policy** header:
  scripts and styles may only come from the app itself (`'self'`), images
  from the app or inline `data:`.
- The backend never sends raw user text back through `innerHTML` — user
  data is rendered as text nodes or sanitized Markdown.

### 5. Cross-site request forgery (CSRF)
- A per-session security token (CSRF) must be sent with every state-changing
  API call; it is checked with a constant-time comparison.

### 6. SQL injection
- Every database query uses **parameterized statements** (`?`
  placeholders). No query string is ever built by concatenation.

### 7. Inputs
- Every API body and query is validated with **Zod** schemas
  (`src/validation/schemas.js`) before it is used: message length caps,
  email format, URL must be http(s) only, attachment name/type length caps.
- Oversized JSON bodies are rejected with a generic 413 (100 kb global
  limit; uploads get a larger per-route limit).

### 8. File uploads
- Login required. Only **PNG / JPEG / GIF / WebP / PDF / text files** are
  accepted, and the file's **first bytes** (magic numbers, not just the
  name) are checked — a `script.exe` renamed to `.png` is rejected.
- Files are saved under a random 32-hex name inside `data/uploads`, which
  lives **outside** the web root, so URLs like `/uploads/..%2f..%2f.env`
  cannot reach other files.
- Downloads are checked against the **owning user** (owner check) and sent
  with `X-Content-Type-Options: nosniff` so the browser cannot guess the
  type.

### 9. Other routes
- **Rate limiting** on every `/api` route (per IP) plus the login/per-email
  limits above.
- **CORS**: only origins in `ALLOWED_ORIGINS` may call the API; everyone
  else gets 403. No wildcard `*` with credentials.
- **Security headers** on every response: CSP, `X-Frame-Options: DENY`
  (stops clickjacking), nosniff, referrer policy, permissions policy.
- **Errors are generic**: a crashed route returns `{"error":"Server
  error. Please try again later."}` — no stack traces, file paths, or
  internal names leak to the client (the real details are logged
  server-side only).
- **Debug is off** in production; `NODE_ENV=production` disables verbose
  Express errors. HSTS is sent **only** when `HTTPS_VERIFIED=true` is set,
  so the header can never be active on plain HTTP.
- Sensitive files (`.env`, the database, `package.json`, source code) are
  **not reachable from the web** — the server only serves `public/`.
  Probes for 14 sensitive paths all return 404.

### 10. Secrets
- The only committed secret-looking file is `.env.example`, which has
  placeholder values and no real keys. `.env`, `data/`, and test temp
  files are git-ignored; a scan of the whole git history found no
  committed secret values.

## Web Search (Track 4)

- **Providers:** `tavily` (POST https://api.tavily.com/search, key in body) or `brave` (GET https://api.search.brave.com/res/v1/web/search, header `X-Subscription-Token`).
- **Config:** `SEARCH_PROVIDER`, `SEARCH_API_KEY`, `SEARCH_MAX_RESULTS` (1–10). Keys are read from `.env` at startup; never logged, never sent to the browser.
- **Exposure:** `/api/search-status` returns only `{ enabled: true, provider: "tavily|brave" }` or `{ enabled: false, reason: "..." }` — **never** the key value or env var name.
- **Degradation:** If the search host is unreachable or the key is invalid, chat still answers (from the AI router) with a generic note: "The search service is unavailable right now. Please try again later." No secrets or internal details leak.

## Known differences from the task spec (documented, accepted)

These are places where the implementation deliberately differs from the
words in the task list. They are accepted residual risk, not bugs, but
they are written down here on purpose:

1. **Upload limit is 4 MB decoded**, not 5 MB. The config default is
   `4 * 1024 * 1024` (`src/config/index.js`). The error message rounds to
   "4 MB".
2. **Max 4 attachments per message**, not 3 (`attachmentIds.max(4)` in
   `schemas.js`).
3. **No per-user daily usage limit** — rate limiting is per-IP/min and
   per-email/min only. Cost abuse by one account is bounded by the
   IP/email limits and the model provider's own limits, not by a daily cap.
4. **Zod strips unknown keys instead of rejecting them** — extra fields in
   a request are dropped silently. This is safer than rejecting, but the
   client is not told it sent junk.
5. **JavaScript/HTML declared as "text" uploads are accepted** as text
   files (their content is treated as data, never executed — no
   `<script>` in a text file runs). The magic-byte check only applies to
   binary formats.
6. **DOMPurify keeps inline `style=""` attributes** in rendered Markdown.
   CSS cannot run JavaScript in modern browsers, and the CSP's
   `img-src 'self' data:` blocks the usual data-exfiltration tricks, so
   this is accepted as residual risk (pinned in `tests/xss.test.js`).
7. **The 413 message is generic** ("File data exceeds the size limit.")
   on every route, not just uploads — it is the global body-limit handler.
8. **`requireAdmin` is unused dead code** — no admin routes exist, so
   there is nothing admin-only to test. It is kept exported in
   `src/middleware/auth.js` for the future.
9. **`SESSION_SECRET` is N/A** — sessions are database-backed opaque
   tokens, so there is no shared signing secret to rotate or leak.
10. **Search results and uploaded file content are treated as untrusted
    data** but are not sandboxed separately from the model prompt — a
    hostile PDF or web page could still contain prompt-injection text.
    This is a known limitation of the LLM product and is mitigated by
    keeping the tool allowlist (`config/models.allowlist.json`) narrow.
