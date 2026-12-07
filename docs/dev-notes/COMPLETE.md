# COMPLETE.md — Lumina AI Project Checklist

## Step 1 Tasks (A–E)
- [x] **A1** BS date year bug: Add Devanagari output in `src/utils/nepaliDate.js`, inject both English and Devanagari strings into system prompt, add test
- [x] **A2** Long answers must always render: Mocked-stream tests for long/empty/reasoning-only/early-ended streams; visible UI error on empty stream; fix root cause
- [x] **A3** Silent CSRF token refresh and one retry after a stale token
- [ ] **A4** Request timeout and a Stop button that aborts the upstream request
- [ ] **B1** Fix every P0 item in SECURITY_AUDIT.md one at a time with tests
- [ ] **B2** Fix every P1 item in SECURITY_AUDIT.md with tests
- [ ] **B3** XSS tests of the chat markdown renderer with hostile input, cookie flags, no stack traces in errors
- [ ] **C1** Finish or cleanly revert half-done uploads (size and type limits, file text treated as untrusted data)
- [ ] **C2** Per-plan usage limits and max message length with clear UI messages
- [ ] **C3** Roles user/admin, minimal admin dashboard (users, usage, disable user) and an audit log
- [ ] **C4** Password reset and email verification in dev mode where the link is printed only to the server console, never in an API response, plus delete-my-account
- [ ] **D1** Every unchecked task in UI_TASKS.md in order
- [ ] **E1** Privacy policy and terms updated to say chats go to third-party AI providers that may keep or train on prompts, plus a contact/takedown page
- [ ] **E2** GET /health, graceful shutdown, README with run steps and honest note about router hosting, SECURITY.md
- [ ] **E3** Run full test suite twice, npm audit, grep repo for secrets, write FINAL_REPORT.md
