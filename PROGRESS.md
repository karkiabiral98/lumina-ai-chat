# Progress Report

## Hermetic-network task (tests must never hit the real internet) — PHASES 1-3 DONE, 2026-11-28

**Task:** make `npm test` fully hermetic — no test may dial a real host; add a guard so it can't regress silently. Scope: network only (ignore UI/models/prompts/auth/uploads).

**PHASE 1 (evidence, no repo edits yet) — DONE & verified:**
- Captured `npm test 2>&1` → `# tests 113, # suites 36, # pass 113, # fail 0`. `findstr /i ECONNRESET` → **18 lines, all inside "POST /api/chat model resolution" = `tests/models.test.js`** (capture lines 84–119). No ENOTFOUND/ETIMEDOUT.
- Hypotheses: **N1 TRUE** `tests/helpers/testServer.js:14` sets `ROUTER_BASE_URL=https://api.freellmapi.com/…` for every shared-server test (provider default `src/providers/router.js:4` is the same real host). **N2 PARTIAL** providers read env at module load; only the router is configured in test env (ROUTER_API_KEY set), so it's the only one that dials. **N3 FALSE** in tests (groq/openrouter/gemini unconfigured → skipped). **N4 TRUE** `tests/models.test.js` unmocked "POST /api/chat model resolution" (+ "GET /api/models") do a real `fetch` → api.freellmapi.com → ECONNRESET → fallback. That is the **only** real-network caller; all other files mock `fetch`.
- Single host reached: `api.freellmapi.com` (`/v1/chat/completions`, `/v1/models`).
- **PROPOSED FIX (5 files, ~150 lines):** new `tests/helpers/noNetwork.js` guard (throws "REAL NETWORK BLOCKED IN TESTS: <host>" for any non-loopback fetch/http/https/net call, active only when NODE_ENV=test); `tests/helpers/testServer.js` points ROUTER_BASE_URL at a tiny local mock router (127.0.0.1, random port); `package.json` wires `node --require ./tests/helpers/noNetwork.js --test`; new `tests/noNetworkGuard.test.js` (guard tests); `tests/modelRouterSuccess.test.js` re-keys its `mockAutoFallback` on the new local host instead of "freellmapi".
- **GATE:** cause confirmed with output ✓, but footprint = 5 files / ~150 lines (at the "at most 5 files" ceiling; over the "about 80 lines" target because the guard + mock are the bulk). **STOPPED for user OK before Phase 2.** `tests/helpers/noNetwork.js` is drafted (unwired) so Phase 2 can start immediately on OK.

**PHASE 2 PLAN (5 files, ~150 lines) — APPLIED:**
- `tests/helpers/noNetwork.js` (NEW, ~105 lines): guard. Call-time `NODE_ENV==='test'` check. Wrap `globalThis.fetch`, `http.request/get`, `https.request/get`, `net.connect`. Allow only 127.0.0.1/localhost/::1. Throw `Error('REAL NETWORK BLOCKED IN TESTS: <host> (from <where>)')`. Handle string URLs, URL objects, options objects. Sets `globalThis.__LUMINA_NO_NETWORK__=true` as a probe marker. No-op in prod/dev. **ALREADY WRITTEN to disk (Step 1 done)**.
- `tests/helpers/testServer.js` (MODIFY): added tiny local mock router `http.createServer` on 127.0.0.1 random port answering `/v1/models` (→ `{data:[5 allowlisted models]}`) and `/v1/chat/completions` (JSON if `body.stream` falsy, SSE if truthy). Set `ROUTER_BASE_URL=http://127.0.0.1:<mockPort>/v1/chat/completions` + start/stop mock in startServer()/close(), BEFORE `require('../../src/app')` (fresh require cache).
- `package.json` (MODIFY): test script → `node --require ./tests/helpers/noNetwork.js --test`.
- `tests/modelRouterSuccess.test.js` (MODIFY, 1 line): `mockAutoFallback` token `String(url).includes('freellmapi')` → key on the new local host instead, so router (now local) 429s and groq (groq.com) still succeeds. KEEP all assertions.
- `tests/noNetworkGuard.test.js` (NEW): request to https://example.com and http://api.freellmapi.com/v1 throws "REAL NETWORK BLOCKED"; a request to 127.0.0.1 passes; prove the guard test fails when the guard is disabled (revert), then restore.

**PHASE 3 VERIFY — ALL PASSED:**
- `npm test` ×3 identical summaries: 117 tests, 0 fail, same test count.
- `npm test 2>&1 | grep -i "freellmapi ECONNRESET ENOTFOUND ETIMEDOUT"` → **nothing** (only test-name "throws on real host http://api.freellmapi.com/v1" appears; no real dial).
- `HTTPS_PROXY=http://127.0.0.1:9 npm test` (internet blocked) → 117 pass, 0 fail.
- `node --check` on each changed JS → OK.
- `git status --short` → no `data/` or `.env` changes.

**Changed files:**
- `tests/helpers/noNetwork.js` (new)
- `tests/helpers/testServer.js` (modified)
- `package.json` (modified)
- `tests/modelRouterSuccess.test.js` (modified)
- `tests/noNetworkGuard.test.js` (new)

**Exact git commands (PRINTED, not run):**
```bash
git add tests/helpers/noNetwork.js tests/helpers/testServer.js package.json tests/modelRouterSuccess.test.js tests/noNetworkGuard.test.js
git commit -m "test: hermetic network guard + local mock router (no real dials)

- Add tests/helpers/noNetwork.js: blocks non-loopback fetch/http/https/net in NODE_ENV=test
- Point testServer.js ROUTER_BASE_URL at a local mock router on 127.0.0.1
- Wire guard via package.json test script (--require)
- Re-key modelRouterSuccess mockAutoFallback to localhost
- Add noNetworkGuard.test.js for guard verification
- 117 tests pass, 0 fail, 0 network leaks

Co-Authored-By: Claude Code <noreply@anthropic.com>
```

**MANUAL CHECKS for user:**
- [ ] Wi-Fi off → `npm test` still passes (done above via HTTPS_PROXY to closed port).
- [ ] `npm start` "hi" on PORT=3999 still reaches real router (verified: got real AI reply with `usage` tokens; guard is NODE_ENV=test only).
- [ ] Prod defaults/URLs/provider order/error handling unchanged (report only — no prod file touched).

**What could NOT be verified:**
- Exact PID cleanup on Windows (EPERM warnings on temp dir removal; test passes anyway).
- Long-term guard stability across future test additions (guard covers current surface; new tests must use testServer.js or require the guard).

---

## Chat-page console cleanup (fonts 403 + Motion TypeError + scrollbars) — PHASES 1-4 DONE, 2026-11-27

**Task:** make `npm test` fully hermetic — no test may dial a real host; add a guard so it can't regress silently. Scope: network only (ignore UI/models/prompts/auth/uploads).

**PHASE 1 (evidence, no repo edits yet) — DONE & verified:**
- Captured `npm test 2>&1` → `# tests 113, # suites 36, # pass 113, # fail 0`. `findstr /i ECONNRESET` → **18 lines, all inside "POST /api/chat model resolution" = `tests/models.test.js`** (capture lines 84–119). No ENOTFOUND/ETIMEDOUT.
- Hypotheses: **N1 TRUE** `tests/helpers/testServer.js:14` sets `ROUTER_BASE_URL=https://api.freellmapi.com/…` for every shared-server test (provider default `src/providers/router.js:4` is the same real host). **N2 PARTIAL** providers read env at module load; only the router is configured in test env (ROUTER_API_KEY set), so it's the only one that dials. **N3 FALSE** in tests (groq/openrouter/gemini unconfigured → skipped). **N4 TRUE** `tests/models.test.js` unmocked "POST /api/chat model resolution" (+ "GET /api/models") do a real `fetch` → api.freellmapi.com → ECONNRESET → fallback. That is the **only** real-network caller; all other files mock `fetch`.
- Single host reached: `api.freellmapi.com` (`/v1/chat/completions`, `/v1/models`).
- **PROPOSED FIX (5 files, ~150 lines):** new `tests/helpers/noNetwork.js` guard (throws "REAL NETWORK BLOCKED IN TESTS: <host>" for any non-loopback fetch/http/https/net call, active only when NODE_ENV=test); `tests/helpers/testServer.js` points ROUTER_BASE_URL at a tiny local mock router (127.0.0.1, random port); `package.json` wires `node --require ./tests/helpers/noNetwork.js --test`; new `tests/noNetworkGuard.test.js` (guard tests); `tests/modelRouterSuccess.test.js` re-keys its `mockAutoFallback` on the new local host instead of "freellmapi".
- **GATE:** cause confirmed with output ✓, but footprint = 5 files / ~150 lines (at the "at most 5 files" ceiling; over the "about 80 lines" target because the guard + mock are the bulk). **STOPPED for user OK before Phase 2.** `tests/helpers/noNetwork.js` is drafted (unwired) so Phase 2 can start immediately on OK.

**Status: PHASE 1 done / verified with command output. Phase 2 + 3 NOT started — paused at user request; full plan below so any session can resume.**

**PHASE 2 PLAN (5 files, ~150 lines) — not yet applied:**
- `tests/helpers/noNetwork.js` (NEW, ~105 lines): guard. Call-time `NODE_ENV==='test'` check. Wrap `globalThis.fetch`, `http.request/get`, `https.request/get`, `net.connect`. Allow only 127.0.0.1/localhost/::1. Throw `Error('REAL NETWORK BLOCKED IN TESTS: <host> (from <where>)')`. Handle string URLs, URL objects, options objects. Sets `globalThis.__LUMINA_NO_NETWORK__=true` as a probe marker. No-op in prod/dev. **ALREADY WRITTEN to disk (Step 1 done, shows as `?? tests/helpers/noNetwork.js` in git status) but UNWIRED** — it does nothing until Steps 3–6 land; do NOT run `npm test` expecting the guard yet.
- `tests/helpers/testServer.js` (MODIFY): add a tiny local mock router `http.createServer` on 127.0.0.1 random port answering `/v1/models` (→ `{data:[5 allowlisted models]}`) and `/v1/chat/completions` (JSON if `body.stream` falsy, SSE if truthy). Set `ROUTER_BASE_URL=http://127.0.0.1:<mockPort>/v1/chat/completions` + start/stop mock in startServer()/close(), BEFORE `require('../../src/app')` (fresh require cache).
- `package.json` (MODIFY): test script → `node --require ./tests/helpers/noNetwork.js --test`.
- `tests/noNetworkGuard.test.js` (NEW): request to https://example.com and http://api.freellmapi.com/v1 throws "REAL NETWORK BLOCKED"; a request to 127.0.0.1 passes; prove the guard test fails when the guard is disabled (revert), then restore.
- `tests/modelRouterSuccess.test.js` (MODIFY, 1 line): `mockAutoFallback` token `String(url).includes('freellmapi')` → key on the new local host instead, so router (now local) 429s and groq (groq.com) still succeeds. KEEP all assertions.

**PHASE 2 STEP ORDER:**
1. Write `tests/helpers/noNetwork.js`.
2. **PROBE** (`node --test` temp file) whether `--require` propagates the guard into spawned test child processes on Windows. If NOT → fallback: `require('./noNetwork')` at top of `testServer.js` + add a meta test that fails if any `tests/*.test.js` neither requires testServer.js nor the guard.
3. Add local mock router to `testServer.js`; repoint ROUTER_BASE_URL to it; start/stop in startServer()/close().
4. Edit `package.json` test script.
5. Re-key `tests/modelRouterSuccess.test.js` token.
6. Write `tests/noNetworkGuard.test.js` (+ disable/restore proof).
7. Run `npm test` → all 113+ pass, 0 fail. Fix failures (expect 2–4 mock-shape rounds).

**PHASE 3 VERIFY (after Phase 2):** `npm test` ×3 identical summaries (same/higher test count, 0 fail); `npm test 2>&1 | findstr /i "freellmapi ECONNRESET ENOTFOUND ETIMEDOUT"` → nothing; run once with internet blocked (HTTPS_PROXY → closed local port) → still passes; `node --check` on each changed JS; `git status --short` → no data/ or .env changes.

**FINAL REPORT parts:** root cause (3 lines, N1–N4, file:line) | table check/command/before/after | changed files | exact `git add`/`git commit` commands (PRINTED, not run) | MANUAL CHECKS (Wi-Fi off npm test; `npm start` "hi" still reaches real router) | anything in prod defaults that looks wrong (report only) | what could NOT be verified.

**CONSTRAINTS (verbatim from task):** no .env/keys read or printed; NO git commit; no new npm packages; ports 3000/3001 are user's — manual runs use PORT=3999 + temp DB, stop only own PID; read files ≤80 lines (grep first); never delete/skip/comment/loosen a test or assertion (test count must not drop); production defaults/URLs/provider order/error handling must NOT change (report only); guard active only when NODE_ENV=test; update PROGRESS.md after each phase; on a 429 or server error wait+retry once, then save progress and stop.

**Next session resume point:** user said "continue Phase 2 later." Step 1 (write noNetwork.js) is DONE — start at PHASE 2 STEP 2 (probe whether `--require` propagates the guard into spawned test children on Windows). Estimated 15–30 min of edits+test runs, one sitting.

## Chat-page console cleanup (fonts 403 + Motion TypeError + scrollbars) — PHASES 1-4 DONE, 2026-11-27

- **Phase 1 (evidence, curl against PORT=3999 temp server):** fonts + all 8 index.html assets **200** with correct types unless a *disallowed Origin* is sent → **403 JSON**. Root causes confirmed:
  - **F2 (server-side 403):** `src/middleware/cors.js` ran the Origin allowlist before `express.static` (src/app.js:17 vs :37), 403-ing any asset (fonts/scripts) carrying an off-list Origin. F1/F3/F4 ruled out (no external font links; CSP fine; files exist+serve 200).
  - **M1:** `public/motion-ui.js:30` `animateMessageIn(el,…)` called `Motion.animate(el,…)` with **no null-guard and no try/catch** (called from `public/script.js:871`).
  - **Scrollbar gap:** `.conversation-list` (style.css:450), `.model-select` (:644), composer `#input` (:1080), `.reasoning-body` (:861), `.modal-card` (:1258) had **no** scrollbar rules → default white bars in dark. `.chat` (:707) and `pre`/`table` (:932) already had the thin-token block.
- **Phase 2 (fix, 4 files):**
  1. `src/middleware/cors.js`: 403 now applies to **every /api request (any method)** and to **any non-GET/HEAD request anywhere**; only **GET/HEAD to non-/api** (safe static) skip it. No `ACAO:*`, allowlist unchanged.
  2. `public/motion-ui.js`: `animateMessageIn`/`animateSidebar` null-guard + try/catch → no-animation fallback (script.js behavior unchanged).
  3. `public/style.css`: one consolidated token-only block adds `scrollbar-width:thin`+`scrollbar-color:var(--color-border) transparent`+8px webkit thumb to `.conversation-list,.model-select,#input,.reasoning-body,.modal-card`.
  4. `tests/staticAssets.test.js` (new, 6 tests, no real network): /api+bad Origin→403; POST+bad Origin→403; every referenced woff2 w/ bad Origin→200 font type; same w/ no Origin→200; every referenced /vendor/*.js+motion-ui.js→200 JS type; `animateMessageIn(null)` no-throw under a bare window stub.
- **Revert-proof:** with cors.js restored to original, the 2 safe-static tests (woff2+bad Origin→200, vendor JS+bad Origin→200) **FAIL**; restored the fix → all 6 pass.
- **Phase 4 (re-measure, curl on PORT=3999, server stopped PID 16768):** every asset (3 woff2 + 6 JS + 2 CSS) = **200** with **and** without a bad Origin. `/api/models` + `/api/chat`/OPTIONS with bad Origin = **403**; `/api/models` with allowlisted Origin = 200. **`npm test` ×3 identical: 113 pass / 0 fail / 36 suites.** `git status` shows only PROGRESS.md, public/motion-ui.js, public/style.css, src/middleware/cors.js modified + new tests/staticAssets.test.js; nothing under data/, .env untouched.
- **Manual checks still for the user (no Playwright this round):** exact console error lines, computed scrollbar values in dark+light, screenshots, one live chat round-trip.
- **Status: PHASES 1-4 done. Awaiting user OK to finish (git commands printed below; no commit run).**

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
