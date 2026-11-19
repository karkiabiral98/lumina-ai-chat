# Master task: finish the ai-chat redesign (do everything, in order)

## Context
- Chat app: Express backend (server.js) + static frontend in public/.
- The server is ALREADY RUNNING on http://localhost:3001 with the correct
  code. Do not start, stop, or restart any server. Do not kill any process.
- Design spec is in REDESIGN.md. Read it fully first.
- Steps 1 and 2 of REDESIGN.md are partly done (CSS variables, layout,
  header, bubbles). The JavaScript is not touched yet.

## Hard rules (never break)
- Edit ONLY public/index.html, public/style.css, public/script.js.
- Never touch server.js, package.json, package-lock.json, .gitignore.
- Never open, read, print, or search inside .env. Never print any key.
- Never run taskkill, kill, or stop node processes (OmniRoute also runs
  on node).
- No frameworks, no build step, no npm install. Plain HTML/CSS/vanilla JS.
- Keep the chat logic working: POST /api/chat with { messages: history },
  show data.reply on success and data.error on failure.
- Do not switch to auto mode. Do not ask me which option to pick for
  routine edits; just make the edit and let me approve it.

## Work plan (do ALL of it now, one phase after another)

### Phase A: Audit Steps 1-2
Read public/index.html, style.css, script.js. Compare with REDESIGN.md
Steps 1-2. Fix anything missing: CSS variables in :root, warm dark-mode
variables under [data-theme="dark"], Google Fonts (Fraunces/Lora +
Nunito/DM Sans), paper-grain or soft gradient background, leaf SVG logo,
organic rounded bubbles with soft shadows, visible focus states,
aria-labels, mobile-first responsive layout.

### Phase B: Step 3
- Replace the "Thinking..." text with an animated three-dot typing
  indicator.
- Messages fade/slide in gently; respect prefers-reduced-motion.
- Auto-growing textarea (max height about 160px). Enter sends,
  Shift+Enter makes a new line.
- Send button disabled while waiting for a reply.

### Phase C: Step 4
- Make the existing dark-mode toggle button actually work. Save the
  choice in localStorage inside try/catch, and apply it on page load.
  Also respect prefers-color-scheme the first time.
- Empty state: when there are no user messages, show a friendly message
  and 3 clickable example prompts (one in Nepali). Clicking one fills
  the textarea and sends it. Hide the empty state after the first message.
- "New chat" button in the header: clears the conversation, clears the
  history array, shows the empty state again.

### Phase D: Self-review (read-only, no server needed)
- Re-read all 3 files fully. Look for: missing element IDs, JS errors,
  events attached to elements that do not exist, broken fetch logic,
  contrast problems, layout broken at 375px width.
- Fix any bug you find in public/ only.

### Phase E: Git
Run `git status`, then `git add public REDESIGN.md TASKS.md CLAUDE.md`
and `git commit -m "organic redesign complete"`. Do NOT use `git add .`
and make sure .env is not staged.

### Phase F: Final report (short)
Give me:
1. A bullet list of what you changed per file.
2. A checklist of what I should test in the browser at
   http://localhost:3001 (hard refresh with Ctrl+Shift+R).
3. Anything you were unsure about or could not do.