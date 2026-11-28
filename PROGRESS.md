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

## POLISH PHASE 2 — THEME & UI REFINEMENT (done)

### Contrast Verification

| Theme | Pair | FG | BG | Ratio | Req | Pass |
|-------|------|-----|-----|-------|-----|------|
| light | text on bg (body) | #1A1A1A | #FFFFFF | 17.40 | 4.5 | ✅ |
| light | text on surface | #1A1A1A | #F5F5F5 | 15.96 | 4.5 | ✅ |
| light | muted on bg | #888888 | #FFFFFF | 3.54 | 3.0 | ✅ |
| light | muted on sidebar | #888888 | #F7F7F8 | 3.31 | 3.0 | ✅ |
| light | send icon on button | #FFFFFF | #1A1A1A | 17.40 | 3.0 | ✅ |
| dark | text on bg (body) | #ECECEC | #000000 | 17.78 | 4.5 | ✅ |
| dark | text on surface | #ECECEC | #1A1A1A | 14.73 | 4.5 | ✅ |
| dark | muted on bg | #888888 | #000000 | 5.92 | 3.0 | ✅ |
| dark | muted on sidebar | #888888 | #0A0A0A | 5.58 | 3.0 | ✅ |
| dark | send icon on button | #000000 | #ECECEC | 17.78 | 3.0 | ✅ |

All 10 pairs pass. Dark `--color-text-muted` remains `#888888` (meets 3:1 UI threshold).

### Selector | Before | After

| Selector | Before | After |
|----------|--------|-------|
| `:root` (light tokens) | missing 4 tokens | Added `--border-subtle:#E5E5E5`, `--border-strong:#D0D0D0`, `--surface-hover:#ECECEC`, `--surface-raised:#FFFFFF` |
| `[data-theme="dark"]` tokens | missing 4 tokens | Added `--border-subtle:#262626`, `--border-strong:#3D3D3D`, `--surface-hover:#232323`, `--surface-raised:#212121` |
| `@media (prefers-color-scheme: dark)` tokens | missing 4 tokens | Added same 4 dark tokens |
| `.new-chat-btn` | `border:1px solid var(--bg-tertiary)`, `bg:var(--surface-elevated)`, hover `border-color:var(--accent-primary)` | `bg:var(--surface)`, hover `bg:var(--surface-hover);color:var(--accent-primary)`; no border; keeps `:focus-visible` |
| `.example-prompt` | `border:1px solid var(--bg-tertiary)`, `box-shadow:var(--shadow-soft)`, 0.88rem/600w | `bg:var(--surface)`, 0.9375rem/500w, hover `bg:var(--surface-hover)`; no border/shadow; keeps `:focus-visible` |
| `.sidebar-search` | `border-bottom:1px solid var(--bg-tertiary)` | Removed |
| `.profile` | `border-top:1px solid var(--bg-tertiary)` | Removed |
| `.sidebar-footer` | `border-top:1px solid var(--bg-tertiary)` | `border-top:1px solid var(--border-subtle)` (only divider kept) |
| `.message hr` | `margin:1.5em 0; background:var(--color-border); opacity:0.08` | `margin:1.25rem 0; background:var(--border-subtle)` |
| `.composer` | flex, no wrap, align-items:center | `flex-wrap:wrap; min-height:52px; border-radius:28px; bg:var(--surface); box-shadow:var(--shadow-medium)` |
| `#input` (textarea) | `max-height:160px; padding:8px 0` | `max-height:calc(1.55em*8+20px) (~214px); padding:10px 0` |
| `.search-toggle` | `border:1px solid var(--color-border)`, hover `bg:var(--color-hover)` | `border:none`, hover `bg:var(--surface-hover)`; keeps `:focus-visible` |
| `.attach-btn` | `bg:transparent`, `border:1px solid var(--border)`, hover `bg:var(--bg-tertiary)` | `bg:var(--surface)`, `border:none`, hover `bg:var(--surface-hover);color:var(--text-primary)`; keeps `:focus-visible` |
| `.welcome-title` | `clamp(1.6rem,4vw,2.15rem)` | `clamp(1.75rem,3vw,2rem)` weight 600 |
| `.example-prompt` text | 0.88rem, weight 600 | 0.9375rem, weight 500 |
| `.conversation-item` (sidebar) | default weight | weight 500 |
| `.composer-hint` | 0.7rem | 0.75rem |
| `public/index.html` composer DOM | attach btn inside `.composer-actions` (right side) | attach btn + hidden input moved before textarea → left / textarea middle / send right |
| `public/script.js` `autoGrow` cap | 160px | 214px (matches CSS ~8 lines) |
| `loadSearchStatus` disabled branch | `searchToggle.hidden = false` | `searchToggle.hidden = true` (display:none when disabled) |

### Changed Files

- `public/style.css` — tokens, borders, typography, composer layout, hover/focus states
- `public/index.html` — composer DOM reorder (attach left, textarea middle, send right)
- `public/script.js` — `autoGrow` cap sync; `loadSearchStatus` hidden when disabled

### Verification Results

- `node tests/tools/check-contrast.js` → ✅ All 10 pairs pass (both themes)
- `grep "border: 1px solid var(--bg-tertiary)" public/style.css` → 6 hits remain (scroll-bottom, secondary-btn, text-input, modal-card, settings-row, cookie-banner) — **none on step-2 controls** (new-chat-btn, example-prompt, search-toggle, attach-btn, sidebar-search, sidebar-footer, profile) ✅
- `grep "#[0-9a-fA-F]\{3,8\}" public/style.css` → hex only in `:root`, `[data-theme="dark"]`, `@media` token blocks ✅
- `node --check public/script.js` → ✅ No syntax errors
- `npm test` ×3 → ✅ 118 pass / 0 fail each run
- `git status --short` → no changes under `data/` or `.env` ✅