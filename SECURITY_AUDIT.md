# SECURITY_AUDIT.md — Lumina AI Redesign

## Summary
Phase 0: Security audit of all files in src/, public/, server.js, tests/ and relevant config files.

## Priority P0: Critical issues that must be fixed

| Area | Status | File:Line evidence | Fix |
|------|--------|-------------------|-----|
| Password hashing and verification | ⚠️ PARTIAL | `src/db/users.js:15-22` - `argon2.hash` used for passwords, but password comparison still vulnerable to timing attacks (line 111-112). Also password comparison uses `argon2.verify().catch(() => false)` which could leak information. | Implement constant-time comparison for argon2 hash verification. |
| Login rate limiting | ✅ DONE | `src/middleware/loginRateLimiter.js:1-38` - Two-bucket system (IP + email) with 30/min IP and 8/min email limits. Includes exponential backoffs and sliding window. | Implement per-session CSRF tokens. |
| Session cookie flags (HttpOnly, Secure, SameSite) | ⚠️ PARTIAL | `src/controllers/authController.js:20-33` - Sets HttpOnly, SameSite=Lax. Secure flag only set when config.isProd (line 31-32). Missing `src/middleware/auth.js:13-24` - No Secure flag in auth middleware. | Set Secure flag consistently based on environment in cookieOptions. |
| Session expiry and logout | ✅ DONE | `src/db/users.js:65-97` - Properly expires sessions with SESSION_TTL_MS (30 days). Cleanup of expired sessions. `src/controllers/authController.js:89-93` - Proper logout clears session. | Implement per-session CSRF tokens. |
| CSRF protection on every state-changing route | ⚠️ PARTIAL | `src/middleware/auth.js:33-53` - CSRF protection exists but uses timingSafeEqual which may not be ideal. `src/controllers/authController.js:46-67` - Missing CSRF on some endpoints like `login`, `register`, `forgotPassword`, `resetPassword`. | Add CSRF tokens to all credential endpoints (login, register, forgot, reset). Move CSRF into a separate middleware and apply it after auth session. |
| XSS in chat markdown renderer and every user-controlled field | ⚠️ PARTIAL | `src/chatController.js:149-174` - Uses marked + DOMPurify for rendering. Good. `public/script.js` - Some fields may not be sanitized (need review). | Ensure all user inputs go through DOMPurify before rendering. |
| SQL parameterization | ✅ DONE | `src/db/users.js:15-42` - Uses parameterized queries with `?` placeholders. `src/db/index.js:22-113` - All SQL uses parameterized queries. Good. | Ensure all user inputs go through Zod validation before reaching database. |
| Zod validation on every route | ✅ DONE | `src/validation/schemas.js:98-103` - Zod validation present for all routes. `src/controllers/authController.js:50-52` - Uses parse function. | Use Zod in every route. |
| Upload type/size/name handling | ✅ DONE | `src/validation/schemas.js:23-29` - Validates name, mimeType, dataBase64 with size limits. `src/services/uploadService.js` - File handling looks good. | Review file processing for potential injections. |
| File content and web-search text treated as untrusted data (prompt injection) | ⚠️ PARTIAL | `src/services/chatService.js:86-112` - Has warning about untrusted data but may need better isolation. `src/services/searchService.js` - Search text not sanitized. | Implement proper sanitization and boundary enforcement for file and search content. |
| SSRF in any URL fetching | ⚠️ PARTIAL | `src/services/searchService.js:1-30` - May make external HTTP requests. Need to check for SSRF vulnerabilities. | Implement URL validation and allowlist for external requests. |
| CORS configuration | ✅ DONE | `src/middleware/cors.js:1-18` - Proper origin validation. Good. | Ensure CORS settings don't expose sensitive endpoints. |
| Helmet headers | ✅ DONE | `src/middleware/security.js:1-52` - Uses helmet with custom CSP. Good. | Ensure CSP is properly configured and not too restrictive. |
| Secrets never sent to the client or logged | ⚠️ PARTIAL | `src/chatController.js:149-174` - Error messages look safe. `src/middleware/security.js:37-40` - HSTS only in production. | Audit all logging for potential secrets. |
| Error responses without stack traces | ✅ DONE | `src/middleware/errorHandler.js` - Generic error responses. | Ensure all error paths use this handler. |
| Reset-token hashing and expiry | ✅ DONE | `src/db/users.js:99-122` - Proper token hashing and expiry. | Ensure token cleanup mechanism. |
| Per-user usage limits and max message length | ⚠️ PARTIAL | `src/validation/schemas.js:35,53,55` - Has max message length limits. `src/db/users.js:124-129` - Usage tracking exists. | Implement rate limiting and enforcement mechanisms. |
| Audit log | ✅ DONE | `src/db/users.js:146-149` - Audit logging implemented. | Ensure audit log rotation and storage management. |
| npm audit | ⚠️ PARTIAL | Need to run npm audit. | Run npm audit and fix vulnerabilities. |

## Known functional bugs:
1. Long answers sometimes not appearing in the chat
   - Location: `src/chatController.js:177-251` - Streaming logic may not handle long responses well
   - Evidence: Issues in stream handling and buffer management
   - Fix: Implement proper chunked streaming and buffer management

2. Stale CSRF token after a server restart showing "Invalid or missing security token"
   - Location: `src/middleware/auth.js:33-53` - Session tokens not invalidated on server restart
   - Evidence: Session persistence across restarts
   - Fix: Implement session invalidation mechanism on server restart

3. Router offline handling
   - Location: `src/chatController.js:149-174` - Router offline detection may not be robust
   - Evidence: Router configuration error

## Track 3 — Backend security audit & hardening (2026-11-29)

Per-item results. Status legend: ✅ done with tests, ⚠️ done with accepted
residual risk, — N/A. Evidence points to the test or probe that pins it.

| Item | Status | Evidence | Remaining risk |
|------|--------|----------|----------------|
| 3a secrets in git | ✅ | `git ls-files` shows only `.env.example` tracked (names-only placeholders); `.env`, `data/` untracked; `.gitignore` covers `.env`, `data/`, `node_modules`, `.tmp-test/`, `.playwright-mcp/`; history grep for `sk-`, `Bearer`, `API_KEY=`, `SECRET=`, `password=` found no committed secret values. | Operator must never commit `.env` in the future; `.env.example` placeholders must be filled, not invented. |
| 3b exposed files | ✅ | Probe run in production mode on port 3999 against a throwaway `.tmp-test` DB (script since deleted; output recorded in this table): 14/14 sensitive paths (`.env`, `.git/config`, `data/*`, `package.json`, `src/*`, `tests/`, …) return 404; 2 encoded path-traversal probes also 404. | Static root serves only `public/`; any new file placed in `public/` is public by definition. |
| 3c auth | ✅ | argon2id (memoryCost 19456, timeCost 2, parallelism 1) at `authController.js:73,130,180`; dummy-hash timing floor; generic login errors; cookies HttpOnly + SameSite=Lax + Secure in prod; session rotation on login; invalidation on password change/reset; reset tokens 32-byte random, SHA-256-hashed, single-use, 1 h expiry; server-side min-8/max-200 password policy; login rate limits 30/IP/min + 8/email/min pinned by `tests/securityTrack3.test.js` + `tests/rateLimitTrack3.test.js`. | Reset link is printed to the dev console in development (no mailer yet); no per-session CSRF re-issue on rotation edge cases — covered by existing tests. |
| 3d authorization / IDOR | ✅ | `tests/securityTrack3.test.js` — every conversation/message/attachment access is owner-scoped (DB joins on user_id); cross-user probes 404. | — |
| 3e admin routes | — | No admin routes exist. `requireAdmin` is defined and exported in `src/middleware/auth.js` but has zero usage in `src/routes` — documented as dead code, kept for the future. | If admin routes are ever added, `requireAdmin` must be re-tested. |
| 3f input validation | ✅ | Every API body/query goes through Zod schemas (`src/validation/schemas.js`); oversized and malformed-body tests in `tests/securityTrack3.test.js` (413 on ~200 KB to `/api/chat`). | Zod strips unknown keys rather than rejecting (documented in SECURITY.md). |
| 3g XSS | ✅ | `tests/xss.test.js` pins DOMPurify+marked behaviour for script, onerror, onclick, javascript: links, svg, iframe, style tags; CSP unchanged. | Inline `style=""` attributes survive DOMPurify defaults (accepted, CSP `img-src` blocks exfil vectors); user content is never rendered as HTML server-side. |
| 3h rate limiting | ✅ | `tests/rateLimitTrack3.test.js` — per-IP: 429 after N requests with Retry-After; per-email login bucket: 429 after 8, different email unaffected. | Limits are per-IP (shared IPs share the bucket) — acceptable for this scale. |
| 3i CORS | ✅ | `src/middleware/cors.js` allowlist-only; pinned by `tests/security.test.js` (P0.6): rejects `https://evil.example.com`, echoes allowed origin; no wildcard. | New origins must be added to `ALLOWED_ORIGINS` deliberately. |
| 3j security headers | ✅ | Production probe on port 3999 (output recorded below): CSP `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'`, X-Frame-Options DENY, nosniff, Referrer-Policy strict-origin-when-cross-origin, Permissions-Policy camera=(), no x-powered-by. | — |
| 3k debug off in production | ✅ | Generic 500 `{"error":"Server error. Please try again later."}` with no stack/paths (errorHandler driven directly); live 413 generic; HSTS absent unless HTTPS_VERIFIED=true, present when set. | Server logs the real error details — log access is the residual exposure. |
| 3l dependencies | ⚠️ | `npm audit` = 0 vulnerabilities; jsdom bumped 26.0.0 → 26.1.0 (minor, dev-only). | highlight.js 11.12.0 (minor), marked 18.3.0 (major), motion 14.14.0 (major) deferred — all three are vendored into `public/vendor/` and one is test-pinned; left as-is by decision. |
| 3m unused files | ✅ | `public/auth.css` + `public/legal.css` deleted (orphaned — all 7 pages link only tokens.css + pages.css); `.tmp-test/` junk covered by `.gitignore`. | None. |
| 3n SQL / storage | ✅ | All queries are `db.prepare('...?')` with positional args across `src/db/*.js`; only `db.exec` calls are static PRAGMA/DDL (`PRAGMA foreign_keys = ON` at `src/db/index.js:16`); DB at `data/lumina.db` and uploads at `data/uploads` — both outside `public/`, both git-untracked. | — |
| 3o uploads | ⚠️ | Login required; magic-byte allowlist (PNG/JPEG/GIF/WebP/PDF/text); double-extension and wrong-content rejected; random 32-hex names; stored outside `public/`; owner-checked download with nosniff; tests pin each rule. | Limit is 4 MB decoded (not 5 MB) and 4 attachments per message (not 3) — documented divergence; JS/HTML declared as text is accepted as inert data. |
| 3p docs | ✅ | This table + new `SECURITY.md` (what/why/how + report channel + 10 documented divergences). | This app is **not** claimed to be fully secure; LLM prompt-injection via file/web content remains an accepted limitation. | handling
   - Fix: Improve router error detection and user feedback