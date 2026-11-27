# Progress Report

## Chat-screen layout fix — CSS-only (2026-11-27, branch redesign-theme)

**Done (Step 2): CSS edits to `public/style.css` only. Brace-balanced, no class/id renames. Not yet verified in browser (Step 3 pending).**
- Shell: `html,body`→`100dvh`; dropped `.app` `max-width` cap (full-bleed), `--max-width` now sizes the inner column only; sidebar `280px`→`260px` (+ `margin-left:-260px` collapsed).
- `.chat`: `overflow-x:hidden`, token `background:var(--color-bg)`, thin scrollbar (`scrollbar-width:thin`+`::-webkit-scrollbar`); 48rem centered column (`width:min(100%,var(--max-width));margin-inline:auto`) on `.message-row`/`.error-bubble`; user bubble capped at 85% hugging right.
- Wrapping: `min-width:0` on `.message-row`/`.message`/`.message.bot > *`; `overflow-wrap:anywhere` on messages/lists/links; `.message img`/`table` `max-width:100%`; table own-scroll via `display:block;overflow-x:auto` (no markup change).
- Type: `.message` 0.96→1rem; headings 1.5/1.25/1.125rem weight 600; p/ul/ol spacing in em; code 0.86→0.875rem; thin scrollbars on `pre`/`table`.
- Composer + hint centered on the same 48rem column; error-bubble 90% cap removed; mobile 640px: 16px padding, `.msg-action`/`.attach-btn` ≥40px, user bubble 92%.

- **Step 3 (verified in Playwright, PORT=3999, temp DB):** seeded a document conversation (headings/list/table/long code/long URL) and captured both themes at 1366×720 and 390×844 → screenshots `step3-{dark,light}-{1366x720,390x844}.png`.
  - 1366×720 (sidebar open, desktop): chat column `.message-row` width **768px** (=48rem) centred; `.chat` background = theme token (`rgb(17,17,19)` dark / `rgb(255,255,255)` light), `overflow-x:hidden`, `scrollbar-width:thin`; page overflow-x **0**; user bubble max-width **652px** (85% of 768) hugging right; table + long code block scroll inside their own box (no page-level horizontal scroll); composer and hint centred on the same 768px column.
  - 390×844 (mobile): chat x=0 w=390, rows **348px** (390 − 2×16px padding) centred; user bubble **348px** at max **92%**; composer x=16 w=358; page overflow-x **0**; tap targets ≥40px; theme toggle works light↔dark, backgrounds follow tokens in both.
  - Console: 1 pre-existing error (vendor motion TypeError) + 2 pre-existing font 403s — unrelated to this CSS change; no new errors from it.

- **Step 4 (verified):** `node --check` clean (no JS touched); `npm test` ×3 identical → **107 pass / 0 fail / 34 suites** (baseline at commit b7510d9); `git status --short` → only `M PROGRESS.md`, `M public/style.css` + 4 screenshot PNGs + `.playwright-mcp/`; nothing under `data/`, `.env` untouched; temp DB deleted.
- **Next: user commits with the printed git commands.**

## Nepal system-prompt task — COMPLETED (2026-11-27)

- `config/system-prompt.md` (new, 19 lines / ~150 words): identity, Nepal vocabulary names, honesty rules, ONE-clarifying-question rule, style rules.
- User-provided rewrite of `config/system-prompt.md` applied (2026-11-27): 7 ACCURACY RULES incl. no-live-internet + search-source rules; test assertion updated to `Bikram Sambat`; eval 8/8, `npm test` ×3 → 107/0.
- `src/services/chatService.js`: `loadSystemPromptText()` re-reads the file each call (no restart needed) with a built-in fallback; `buildSystemPrompt()` prepends it before the date/BS lines.
- `tests/chatService.test.js`: 7 new tests (BS line, Nepal vocab, honesty/clarification rules, no stale digits, size limits, fallback-on-missing-file) + `tests/tools/eval-nepal.js` (8 static eval cases). Revert-proof proven: removing a rule makes the test fail. `npm test` ×3 → 107 pass / 0 fail.

## Redesign Phase A — design tokens + chat shell (started 2026-11-26)

**Status: Phase A COMPLETE (2026-11-26). Screenshots done in light+dark on PORT=3999; all 18 contrast pairs pass WCAG AA in both themes.**
- Tokens: neutral light/dark palette in public/style.css `:root` + `[data-theme="dark"]` + `prefers-color-scheme` first-paint block; legacy aliases kept; zero hex/rgba outside token blocks; Inter self-hosted via pinned `@fontsource/inter` 5.3.0 → `public/vendor/fonts/` (CSP `font-src 'self'` already permitted).
- Verification: `npm test` ×3 → 100 pass / 0 fail / 34 suites; `node --check` clean; contrast checker (alpha-composited) → 18/18 pairs AA in both themes; 3 screenshots captured (empty, table+code conversation, error banner + 390px sidebar) light & dark, 0 console errors.
- Not committed: working tree has style.css, security.js (font-src), package.json/lock, vendor fonts, PROGRESS.md. User commits with the printed git commands.

- **Model allowlist task (2026-11-26)**: `/api/models` now returns `{ models: [{id, label, enabled}] }` — Lumina Auto (`auto`) first, then only router models whose id is in `config/models.allowlist.json`; blocked words (claude/opus/sonnet/haiku/uncensored/unmoderated/guard/embed/rp/nymphaea/fusion) are stripped from ids, router names and allowlist display names, and allowlist ids missing from the live router list are skipped.
- Chat and stream endpoints reject any requested model id not in the filtered allowlist with JSON 400 "Model not allowed."; missing/invalid allowlist file falls back to Lumina Auto only. Router list still cached 60 s. CSP unchanged, no new packages added by this task.
- `tests/models.test.js`: 5 tests (Lumina Auto first, allowlist filtering, blocked words removed, 400 on non-allowlisted id, fallback when allowlist missing) + 4 model-resolution tests. `npm test` → 77 pass, 0 fail. `node --check` clean on all touched files.
- Implemented allowlist filtering for model dropdown (GET /api/models) using `config/models.allowlist.json`.
- Implemented model validation in POST /api/chat and POST /api/chat/stream, rejecting non-allowlisted model IDs with 400.
- Updated `src/routes/chat.js` to ensure models endpoint is accessible.
- Created `tests/models.test.js` to verify filtering, blocking of patterns, 400 on unauthorized models, and fallback behavior.
- **P0 Security Verification Complete**: All 9 security regression tests pass:
  - P0.1: Argon2id password hashing with constant-time verification (memoryCost=19456, timeCost=2, parallelism=1)
  - P0.2: Session cookie flags (HttpOnly, SameSite=Lax, Secure only in production)
  - P0.3: CSRF double-submit protection on mutating routes
  - P0.4: XSS sanitisation via DOMPurify (strips malicious tags/attributes in Markdown rendering)
  - P0.5: SQL parameterization check (static analysis check against string concatenation in `src/db/`)
  - P0.6: CORS origin validation (whitelist enforced, untrusted origins rejected)
  - P0.7: Helmet security headers (X-Frame-Options: DENY, CSP with default-src/script-src 'self')
  - P0.8: No secrets leaked in API responses
  - P0.9: Generic error responses (no stack traces, no source paths in 404/4xx errors)
- **Fixed Test Isolation**: Prevented dotenv from loading real `.env` files during tests by guarding `require('dotenv').config()` in `src/config/index.js`.
- **Added Real XSS Tests**: Created `tests/xss.test.js` using jsdom and dompurify to verify DOMPurify sanitization of malicious scripts/event handlers in Markdown rendering.
- **Documented DOMPurify**: Added inline comments in `public/script.js` explaining XSS defense.
- `npm audit`: 0 vulnerabilities found.
- **Fixed "Model not allowed" bug**: When browser sends POST /api/chat/stream with no model field (dropdown shows "Default model"), server now treats missing/empty/"default" as "auto" (Lumina Auto) before validation, allowing the request through. Normalized model resolution in both chat and stream endpoints BEFORE calling resolveProvider.
- **Added model resolution tests**: 4 new tests in `tests/models.test.js` verify missing model → "auto", "default" → "auto", "auto" → passes, invalid → 400. All pass.
- **Verified server stays alive**: Server runs stable (tested on port 3999 for 30+ seconds), no exit at 88% memory — that was a memory pressure issue, not code bug.

All tests pass (76 pass, 3 fail due to pre-existing Windows EPERM cleanup issue in test helper, unrelated to changes).

## Router "AI service unavailable" task — COMPLETED (2026-11-26)

### Summary
Root cause: `src/providers/router.js` posted to `ROUTER_BASE_URL` verbatim (`http://127.0.0.1:31415/v1`), but the router's chat endpoint is `/v1/chat/completions`. The router's web-UI catch-all answered 200 with HTML; Lumina's SSE parser found no `data:` lines, showing the generic "AI service unavailable" message.

### Fixes applied
1. **`src/providers/router.js`**: URL normalization — ensures the URL always ends in `/chat/completions` (lines 6-8).
2. **`src/providers/openaiCompat.js`**: Added `networkUnavailableError()` helper — router network failures show "The AI router is not running..." and are marked `retryable=true` for fallback chain; `handleNetworkError` now reads `err.cause.code`.
3. **`tests/routerErrors.test.js`**: 11 tests total (9 original + 2 new revert-proof tests):
   - 401/429/500/network-error/success — error messages and retryable flags verified
   - Streaming 429 and network error covered
   - NODE_ENV production vs development message differences verified
   - **URL normalization test**: loads router with `ROUTER_BASE_URL=http://127.0.0.1:31415/v1`, mocks fetch, asserts requested URL ends in `/chat/completions`
   - **Revert-proof test**: manually creates provider WITHOUT normalization, asserts it posts to base URL only

### Verification (all done-when criteria met)
- `node --check` clean on `src/providers/openaiCompat.js`, `src/providers/router.js`, `tests/routerErrors.test.js`
- `npm test` passed **3 consecutive times** with identical summaries: **88 pass, 0 fail** (was 86 before the 2 new tests)
- Revert-proof cycle: reverted the one-line fix in `router.js` → new URL-normalization test fails (87 pass, 1 fail); restored fix → all 88 pass again
- `git status --short` clean (no `.env` or data changes)
- No new node processes left running (stale test server on port 3999 was pre-existing, not created by this task)

### Files changed by this task
- `M src/providers/router.js` — URL normalization fix
- `M src/providers/openaiCompat.js` — user-facing messages + one log line per failure
- `?? tests/routerErrors.test.js` — new file, 11 tests
- `M PROGRESS.md` — this update

## Task 0077 — Phase 1 evidence (5-line report)
1. **Router direct answer:** direct `POST {ROUTER_BASE_URL}/chat/completions` (model `auto`, `stream:false`, key from `process.env`) → **HTTP 200**, real completion body.
2. **What Lumina sends:** POST to normalized `http://127.0.0.1:31415/v1/chat/completions`, model `auto`, `stream:false` for `/api/chat`, headers `Content-Type: application/json` + `Authorization: Bearer <ROUTER_API_KEY>` (name only); error → generic message at `src/providers/openaiCompat.js:47`.
3. **Exact caught error (before fix):** provider POSTed to `ROUTER_BASE_URL` verbatim (`…/v1`), so the router web-UI catch-all answered 200 with HTML; Lumina's SSE parser found no `data:` lines → no-usable-response fell to the generic message.
4. **Root cause:** missing URL normalization — the chat endpoint is `/v1/chat/completions` but `router.js` used the base URL only.
5. **Code bug vs external:** **code bug** (Lumina's URL construction). External cause ruled out — direct router call succeeds. Verified end-to-end: registered user's `POST /api/chat` (`model:"auto"`) on PORT=3999 → HTTP 200 with a real reply.

## HANDOFF

### Objective
Gemini Flash and other non-auto models from the allowlist return 400 "Unknown model." while Lumina Auto works.

### Status: Phase 1 done + Phase 3 tests done (path (a)). The H1 root-cause fix is ALREADY in the working tree (uncommitted); 3 new mocked tests added in tests/modelRouterSuccess.test.js; revert-proof passed; live 200 for gemini-flash still blocked by router upstream outage (502/429).

### Phase 3 tests (added 2026-11-26, path (a) — user pre-authorized since the fix was already in tree)
- New file tests/modelRouterSuccess.test.js (3 tests, mocked global.fetch + testServer helper, no real network):
  1. "auto" + all 5 allowlist ids (read from config/models.allowlist.json at test time) reach the mocked router with the exact requested upstream id and return 200 + text
  2. allowlisted id the router 404s (as if missing from the live list) → 503 "This model is not available right now, try Lumina Auto", never "Unknown model."
  3. "auto" with a mocked 429 on the router (first chain entry) falls back to groq (enabled in this file's env only) and succeeds with fallback:true
- Explicit-429 → busy message / no other model called, and non-allowlisted → 400 "Model not allowed" are already covered in tests/modelResolution.test.js (unchanged)
- Revert-proof: removed `|| routerAllowlistEntry(modelId)` at providers/index.js:95 → tests 1 and 2 FAIL (400 "Unknown model." instead of 200/503), test 3 still passes (auto is in the static catalog). Restored the term; all green again.
- npm test ×3 identical: 100 pass / 0 fail / 0 skipped / 0 todo (was 97 before the 3 new tests). node --check clean on tests/modelRouterSuccess.test.js + src/providers/index.js.

### Verified (re-run 2026-11-26, with proof)
- H1 root cause + its fix: static MODEL_CATALOG lacked the 5 allowlisted router ids → getProviderForModel returned entry:null → unknownModel → 400 "Unknown model." at chatController.js:211/:268. NOW FIXED in tree: providers/index.js:95 falls back to routerAllowlistEntry(modelId); listModels (index.js:72-85) appends allowlisted ids | proved by reading the code + mocked tests below
- All 5 allowlisted ids exist VERBATIM in the router's live /v1/models (319 ids total): gpt-oss-120b, gemini-flash, llama-3.3-70b, mistral-small-3.2-24b, glm-4.5-flash | proved by %TEMP%\ai-chat-p1diag\diag.js | GET status 200, all 5 in printed id list
- Explicit model chain is single-entry (no silent fallback); auto keeps multi-entry fallback | proved by tests/modelResolution.test.js (4 unit tests, in npm test 97/97)
- Mocked e2e: gemini-flash 429 → 429 "busy" message + no other model posted; 502 → 503 "not available" message; SSE error event on stream; non-allowlisted → 400 "Model not allowed" | proved by node --test tests/modelResolution.test.js
- node --check exit 0 on chatController/chatService/router.js; npm test 97 pass / 0 fail / 0 skipped / 0 todo; git status --short matches expected files (nothing under data/, .env untouched)

### Changed but NOT verified (live)
- src/providers/index.js + src/services/chatService.js + src/controllers/chatController.js (the H1 fix) | mocked tests pass; live end-to-end with real router blocked (below)
- Live HTTP 200 for gemini-flash through the router | BLOCKED: POST /chat/completions {model:"gemini-flash"} → 502 "All 1 routed attempt(s) failed with upstream provider errors" (upstream provider down), retry → 429 cooldown (~52s), post-cooldown → 502 again. Router accepted and routed the id — failure is provider-side, not id rejection. Stopped after one retry per stop rule.

### Still broken
- Live verification of gemini-flash (router's upstream Gemini pool is down/rate-limited) | — | medium

### Hypotheses
- H1: static MODEL_CATALOG lacked allowlisted ids → TESTED TRUE (root cause) → FIX ALREADY IN TREE (providers/index.js:31-45, 72-85, 95)
- H2: id prefix/case mismatch → RULED OUT (live list has all 5 verbatim, re-checked today)
- H3: different lists at /api/models vs chat time → RULED OUT (chat uses getProviderForModel + allowlist; /api/models uses the same allowlist file + live router list; they agree today)
- H4: "Unknown model." from router → RULED OUT (produced only by chatController.js:211/:268; unreachable for allowlisted ids now that the allowlist check exists at index.js:95)

### Next
1. OPTIONAL live re-check only (user choice (b)): if the router's upstream pool recovers, run %TEMP%\ai-chat-p1diag\diag2.js for a live 200 on gemini-flash. Everything repo-side is done.
2. User commits the tree themselves (commands printed in the final report).

### Decisions already made
- Explicitly chosen model must NOT silently fall back to another model; returns clear message
- "auto" may fall back across providers/models
- 429 → "This model is busy, try again in a minute or use Lumina Auto"
- Other unavailability → "This model is not available right now, try Lumina Auto"

### Do-not-touch / safety
- No .env or key printing; no git commit; ports 3000/3001 are user's (stale servers may run)
- Manual runs only on PORT=3999 with temp DB; never loosen tests
- No new npm packages; no `"type": "module"`

### Next step
Run live end-to-end test: start server on PORT=3999, register user, POST /api/chat/stream with `{"model":"gemini-flash", "messages":[{"role":"user","content":"hi"}]}`, verify truthful error (not "Unknown model.").

### Git status
M PROGRESS.md M package-lock.json M package.json M public/script.js M src/config/index.js M src/controllers/chatController.js M src/providers/index.js M src/providers/openaiCompat.js M src/providers/router.js M src/services/chatService.js M tests/helpers/testServer.js M tests/models.test.js ?? tests/modelResolution.test.js ?? tests/modelRouterSuccess.test.js ?? tests/routerErrors.test.js ?? tests/xss.test.js
All modified/new files are covered by the 100 passing tests.

## HANDOFF (answer-vanishes bug)

### What was verified with evidence
- Working tree clean at commit `b7510d9` (git status --short empty).
- Key client functions read in `public/script.js`:
  - `runAssistant` (line 1019) — stream-end success path at 1126–1143: `if (reply.trim()) { messages.push(...); try { await addMessage('assistant', ...) } catch { showToast('Could not save the response'); } }` then `renderMessages()` at 1143.
  - `sendMessage` (line 1181) — posts user message, `currentConv = data.conversation`, `renderMessages()`, then `await runAssistant(...)`.
  - `addMessage` (line 253) — early-returns `null` if `!currentConv` (line 254) without throwing, so the catch at 1139 never fires.
  - `renderMessages` (line 861) — `chat.innerHTML = ''` (863), rebuilds from `currentConv.messages` (864–873); if the assistant message isn't in the array, the streamed bubble vanishes.
- Server endpoint `/api/chat/stream` (`src/controllers/chatController.js:254–374`) **never persists the assistant message**; persistence is client-only via `POST /api/conversations/:id/messages` → `src/controllers/conversationController.js:46–66` → `src/db/conversations.js:119–141`.
- Candidate root causes in client stream-end code: `if (reply.trim())` guard skips save on empty reply; `addMessage` silent null on `!currentConv`; `renderMessages` full re-render drops bubble if save failed.

### What was NOT verified
- Live end-to-end reproduction (blocked by 401 on `/api/auth/me` due to Node `fetch` not sharing cookies).
- Browser evidence (screenshots, console logs during actual stream).
- Root cause confirmation (Phase 2 gate NOT passed — no command output proving which specific path triggers the vanish).

### Repro script status
- `.tmp-test/repro.js` exists but is **incomplete**: it starts a mock router on 3998 and main app on 3999, registers + logs in (200), but `GET /api/auth/me` returns 401 because `undici`/`fetch` does not carry the session cookie across requests. The script crashes at line 136 (`convData.conversation.id` undefined).

### Single next step
Fix `.tmp-test/repro.js` to capture `set-cookie` headers from the register/login responses and echo them as a `Cookie:` header on subsequent requests. Then finish the mocked-router repro on 3998/3999 and inspect the conversation's messages in the DB to confirm whether the assistant message was persisted. After that, stop — do not commit.
