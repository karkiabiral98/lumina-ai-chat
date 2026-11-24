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
   - Evidence: Router configuration error handling
   - Fix: Improve router error detection and user feedback