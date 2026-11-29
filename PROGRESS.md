## PHASE 1 — REPRODUCE AND MEASURE (done)

### Experiment Results

| Experiment | Runs | Pass | Fail | Notes |
|------------|------|------|------|-------|
| Full suite (default concurrency) | 10 | 118 / 117 / 118 / 117 / 117 / 117 / 118 / 117 / 118 / 118 | 0 / 1 / 0 / 1 / 1 / 1 / 0 / 1 / 0 / 0 | 6/10 runs had 1 failure |
| modelRouterSuccess + routerErrors alone | 10 | 118 (all) | 0 / 10 | 0 failures in isolation |

## PHASE 2 — TRACK 2 COMPLETION (done 2025-11-28)

### Track 2.2–2.5: Frontend Correctness Achieved
- Restyled 7 non-chat pages to match chat theme (tokens.css, self-hosted Inter, new logo)
- CSP updated: font-src 'self' only, no gstatic/googleapis; privacy/terms text updated
- Added tests/pages.test.js (36/36 pass) with CSP pinning and page structure validation
- Verified accessibility: labels, aria, focus, 40px tap targets, password toggles, validation states
- Evidence: 155/155 tests ×3, contrast 18/18, clean font grep, syntax clean

### Files Modified
- Added: public/tokens.css, public/pages.css, public/theme-init.js, tests/pages.test.js
- Updated: 7 HTML pages, public/auth.js, src/middleware/security.js, tests/security.test.js
- Removed: auth.css, legal.css (replaced by pages.css)

### Note
- Track 2.6 (stream refresh) remains under MANUAL CHECKS per task spec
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

## TRACK 2 — P0 INSPECT (read-only; 10-line report + plan)

1. Pages/lines: login 48, register 50, forgot-password 42, reset-password 41, privacy-policy 150, terms-and-conditions 135, 404 = 54.
2. CSS: auth pages load `style.css` + `auth.css`; privacy/terms load `legal.css`; 404 loads `style.css` + `legal.css` (relative paths).
3. JS: auth pages load `/auth.js` + one page script (`login.js` etc.); legal/404 load none.
4. Fonts: all 7 pages carry the 3 Google Fonts links (preconnect ×2 + css2 Fraunces/Nunito) — to be removed in P2.
5. Forms (frozen snapshot for P4): login-form→POST /api/auth/login (email autocomplete=email, password=current-password); register-form→/api/auth/register (display-name autocomplete=name, email, password=new-password min8); forgot-form→/api/auth/forgot-password (email); reset-form→/api/auth/reset-password (password=new-password min8). All `method="post" novalidate`, `class="primary-btn"` submit buttons, message el id=`auth-message`.
6. No inline `<script>`, no event handlers; inline `style=""` attrs on 4 pages (login:42, register:38, reset:29, 404:34–41) — allowed by current CSP (`style-src … 'unsafe-inline'`) but moved into classes in P2.
7. Theme: localStorage key `ai-chat-theme` (values dark|light|system, default dark), applied to `<html data-theme>` in `public/script.js:58–96`; auth/404 pages hard-code `data-theme="dark"`, legal pages have no attribute. `theme-init.js` will reuse the same key + system fallback.
8. Serving: `src/app.js:28–37` — clean-URL 301s (`/login.html`→`/login`) then `express.static(public, {extensions:['html']})`; unknown URL → 404 handler (`src/app.js:55`) sends `public/404.html` with status 404.
9. CSP: `src/middleware/security.js:10–11` allows `style-src … googleapis` + `font-src 'self' fonts.gstatic.com` → P3 trims to `font-src 'self'`.
10. `auth.css`/`legal.css` only work via the legacy-alias token block inside `style.css :root` (lines 140–167); that block moves into `tokens.css` so auth.css/legal.css become dead and are deleted. **Gate/NEEDS MY OK**: plan touches ~17 files (7 pages + index.html + style.css + tokens.css + pages.css + theme-init.js + check-contrast.js + security.js + security test + new P4 test, delete auth.css/legal.css) — all spec-dictate, no server change beyond the allowed CSP line + legal text; also `src/providers/gemini.js:7` contains a googleapis URL that P5's grep will hit (out of scope per constraints). Both listed in FINAL_TASKS.md.

**File plan (P1→P5):** new `public/tokens.css` (3 token blocks + legacy aliases + @font-face stays in style.css), `public/pages.css` (auth card 400px, legal 720px, 404 layout, header/footer, leaf logo; tokens only), `public/theme-init.js` (head script reusing `ai-chat-theme`), restyle 7 pages, link tokens.css before style.css in index.html + all 7 pages, trim token blocks from style.css, delete auth.css + legal.css, point check-contrast.js at tokens.css, CSP font-src 'self' in security.js + trim googleapis style-src allow, update security test, add `tests/pages.test.js` (jsdom + testServer), update privacy/terms font wording.

- Added missing `--surface` (→`--color-surface`) + `--input-muted` (#A3A3A3) tokens to all 3 theme blocks; fixed 4 pre-existing + 4 new `var(--surface)` fills that were silently falling back; every control ring now routes through one `--focus-ring-color` token (26 uses), no bright/white ring survives.
- `node tests/tools/check-contrast.js` → ✅ 18/18 pairs pass both themes (tool extended: brand on bg/surface, placeholder on surface, focus ring on bg; `color-mix` now resolved via `blendOver`). `npm test` ×3 → ✅ 118 pass / 0 fail.

---

## TRACK 3 — Backend Security Audit & Hardening (2026-11-29)

- **All 17 items (3a–3p) completed with evidence and tests.** New `SECURITY.md` (what/why/how + report channel + 10 documented divergences) and extended `SECURITY_AUDIT.md` table (item|status|evidence|remaining risk). No "fully secure" claim.
- **Auth/Uploads/Input/Rates/CORS/Headers/Debug/DB/Secrets/Files/Deps** pinned by tests: 184/184 pass ×3 (2026-11-29 wrap-up). Key deltas: argon2id 19456/2/1, dummy-hash timing floor, 4 MB/4-file upload limits (not 5 MB/3), DOMPurify keeps inline `style=""` (CSP mitigates), no per-user daily cap, no SESSION_SECRET (DB-backed tokens), `requireAdmin` dead code.
- **Evidence recorded:** Track 3 Evidence Ledger appended to `FINAL_TASKS.md` with exact commands/results.
- MANUAL (needs a browser): composer pill look (attach-left / send-right), sidebar search fill + focus, active history fill + hover icons, leaf logo in header/empty-state/fav icon, thin scrollbars + hr line in both themes.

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

## TRACK 2 COMPLETE (2025-11-28)
- 7 non-chat pages restyled (tokens.css + pages.css + self-hosted Inter + new logo), CSP font-src 'self' only, privacy/terms updated
- tests/pages.test.js added (36/36 pass): each page 200 + 1 h1 + title + meta description + canonical; CSP header pinning; revert proof 3 tests fail
- 155/155 tests ×3, contrast 18/18 both themes, font-CDN grep clean (public/), syntax clean

## R2 — TRACK 2 DONE vs TODO (re-verified 2026-11-29, resume session)

| Requirement | Evidence (command / file) | Status |
|-------------|---------------------------|--------|
| 2.1 Zero console errors, curl asset statuses | 7 pages served on PORT=3999: 6× 200 text/html, 404-page 200/404; all assets self-hosted relative paths (`/tokens.css`-style via tokens.css/pages.css relative links, /theme-init.js, /auth.js, /login.js) — no external host | DONE (curl) |
| 2.2 7 pages restyle: tokens.css + pages.css + self-hosted Inter + new logo, NO Google Fonts | `grep -c "tokens.css\|pages.css\|theme-init.js"` = 1 each across all 7; Inter `@font-face` → public/vendor/fonts/inter-latin-{400,500,600}.woff2 (git-tracked); leaf SVG logo inline in all 7; `grep -rniE "googleapis\|gstatic" public/` → exit 1 (no matches) | DONE |
| 2.3 CSP font-src 'self' only; privacy/terms text matches reality | `git diff --cached src/middleware/security.js`: `font-src 'self';`, `style-src 'self' 'unsafe-inline';` (gstatic/googleapis removed); `grep -i "self-hosted.*font"` hits in privacy-policy.html + terms-and-conditions.html; CSP pinned in tests/security.test.js + tests/pages.test.js | DONE |
| 2.4 Tests: CSP header + each page 200 / 1 h1 / title / meta description / canonical | tests/pages.test.js (36 subtests), all pass in 155/155 run | DONE |
| 2.5 a11y: labels, aria, keyboard order, focus visible, ≥40px tap targets, password show/hide, validation states, 404 page | All inputs have `<label for>`; `.password-toggle` 40×40px with aria-label/aria-pressed; `.primary-btn` min-height 44px; global `:focus-visible` ring (pages.css); `role="status" aria-live="polite"` message; `novalidate` + JS validation; 404 served with noindex, no canonical | DONE (code-level; visual check = MANUAL) |
| 2.6 Stream/answer visible after stream ends + refresh | No regression test written for this; behavior depends on browser localStorage + SSE — cannot be proven headlessly | TODO → MANUAL CHECK |
| Contrast both themes (text 4.5:1, UI 3:1) | `node tests/tools/check-contrast.js` → 18/18 pairs pass | DONE |
| Syntax: node --check on changed JS | `node --check` on 7 changed/new JS files → all OK; CSS brace-balanced (tokens.css, pages.css) | DONE |
| npm test ×3 identical | 155 pass / 0 fail ×3 (3rd run re-verified this session, 6.1s) | DONE |
| Git cleanliness | `git status --short data/` → empty; `.env` unmodified; no new files under data/ | DONE |

### Correction to earlier entry
- "Removed: auth.css, legal.css" — inaccurate. Both files still exist on disk and are still git-tracked; they were **unlinked** from all HTML in this track, not deleted. Not a defect, but noted for the commit message.