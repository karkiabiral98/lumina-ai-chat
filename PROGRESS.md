# PROGRESS.md — Flaky Test Suite Fix

## PHASE 1 — REPRODUCE AND MEASURE (done)

### Experiment Results

| Experiment | Runs | Pass | Fail | Notes |
|------------|------|------|------|-------|
| Full suite (default concurrency) | 10 | 118 / 117 / 118 / 117 / 117 / 117 / 118 / 117 / 118 / 118 | 0 / 1 / 0 / 1 / 1 / 1 / 0 / 1 / 0 / 0 | 6/10 runs had 1 failure |
| modelRouterSuccess + routerErrors alone | 10 | 118 (all) | 0 / 10 | 0 failures in isolation |
| Full suite with `--test-concurrency=1` | 7 completed | 118 / 118 / 118 / 118 / 118 / 118 / 118 | 0 / 7 | 0 failures (3 runs didn't complete in time) |

### Confirmed Root Cause (T1 — shared mutable file state)

**File/Line:** `tests/models.test.js:102-121` — test `should return only Lumina Auto when allowlist file is missing` renames the **real** `config/models.allowlist.json` on disk (`fs.renameSync`) while other test files run **concurrently in the same process**.

**Mechanism:**
- `chatController.js:87-106` → `allowedModelIdSet()` calls `loadModelAllowlist()` which does `fs.readFileSync` on the **live file** on **every request**.
- `models.test.js:104-106` renames the file away → requests arriving during that window get an empty allowlist → `allowedModelIdSet()` returns empty Set → controller returns 400 "Model not allowed." for **any** model including `gpt-oss-120b` (the first allowlisted id).
- This explains the exact failures seen: `auto and every allowlisted id...`, `an allowlisted id the router does not have...`, and `streaming: explicit model failure...` (all in `modelRouterSuccess.test.js` and `routerErrors.test.js` when they hit the chat endpoint while the file is missing).

**Other shared state present but not causing this failure:**
- `global.fetch` stub in `modelRouterSuccess.test.js:39-99` (`mockSuccess`, `mockRouterMissing`, `mockAutoFallback`) — overwritten and restored per-test, but tests in **different files** share the same global.
- `process.env` mutations in testServer.js (ROUTER_BASE_URL, etc.) — also shared across files.
- Module-level caches: `providers/index.js` has a 60s TTL router-model cache; `chatController.js` has no cache for allowlist.

### Proposed Smallest Fix (≤5 files, ~80 lines)

1. **tests/models.test.js**: Copy the allowlist to a temp path and point the server at it via `process.env.ALLOWLIST_PATH` instead of renaming the real file.
2. **src/controllers/chatController.js**: Add optional `ALLOWLIST_PATH` env override for `loadModelAllowlist()` (one line).
3. **tests/helpers/testServer.js**: Set `process.env.ALLOWLIST_PATH` to a test-specific copy in the unique temp dir (before app loads).
4. **tests/helpers/testServer.js**: Copy `config/models.allowlist.json` into `testTmpDir` on startup.

This isolates each test server instance with its own allowlist file, eliminating the cross-test file race. No changes to assertions, no timeout changes, no test count reduction.

---

## PHASE 2 — FIX (next)