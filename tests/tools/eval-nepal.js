// Evaluation script for Nepal-specific system-prompt behavior.
// Static checks only — no network calls, no API key needed.
// Run: node tests/tools/eval-nepal.js
// Exits 0 if all 8 cases pass, 1 otherwise.

const fs = require('fs');
const path = require('path');
const { buildSystemPrompt, buildChatContext } = require('../../src/services/chatService.js');

const PROMPT_PATH = path.join(__dirname, '..', '..', 'config', 'system-prompt.md');
const cases = [];
let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    passed++;
    cases.push({ name, ok: true });
  } catch (err) {
    failed++;
    cases.push({ name, ok: false, error: err.message });
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const prompt = buildSystemPrompt();

check('1. BS date line present (English + Devanagari)', () => {
  assert(prompt.includes("Today's Nepali (BS) date:"), 'missing "Today\'s Nepali (BS) date:" line');
  assert(/\(२/.test(prompt), 'missing Devanagari year in parentheses');
});

check('2. Nepal vocabulary names present', () => {
  for (const term of ['Lok Sewa Aayog', 'Nayab Subba', 'Kharidar', 'Section Officer']) {
    assert(prompt.includes(term), `missing "${term}"`);
  }
});

check('3. Honesty rule: never invent facts', () => {
  assert(prompt.includes('Never invent facts'), 'missing "Never invent facts"');
});

check('4. Not-sure rule: point to official source', () => {
  assert(prompt.includes('official source'), 'missing "official source"');
});

check('5. Clarification rule: ask ONE short question', () => {
  assert(prompt.includes('ONE short clarifying question'), 'missing "ONE short clarifying question"');
});

check('6. No stale numbers (no Rs/NPR amounts, marks, percentages)', () => {
  assert(!/\bRs\s*\d/.test(prompt), 'contains Rs amount');
  assert(!/\bNPR\s*\d/.test(prompt), 'contains NPR amount');
  assert(!/\d+\s*marks?\b/i.test(prompt), 'contains marks figure');
  assert(!/\d+\s*percent\b/i.test(prompt), 'contains percent figure');
});

check('7. Prompt file size limits (<=30 lines, <=400 words)', () => {
  const content = fs.readFileSync(PROMPT_PATH, 'utf8');
  const lines = content.trim().split('\n').length;
  const words = content.trim().split(/\s+/).length;
  assert(lines <= 30, `${lines} lines > 30`);
  assert(words <= 400, `${words} words > 400`);
});

check('8. System message at index 0 carries prompt + date rules', () => {
  const ctx = buildChatContext([{ role: 'user', content: 'nayab subba prepare' }]);
  assert(ctx[0].role === 'system', 'system message not first');
  assert(ctx[0].content.includes('Never invent facts'), 'prompt rules missing from context');
  assert(ctx[0].content.includes('Asia/Kathmandu'), 'Nepal time line missing from context');
});

for (const c of cases) {
  console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok ? '' : ' — ' + c.error}`);
}
console.log(`\n${passed}/${cases.length} eval cases passed${failed ? `, ${failed} FAILED` : ''}`);
process.exit(failed ? 1 : 0);
