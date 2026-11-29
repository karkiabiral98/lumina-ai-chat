// Evaluation script for Nepal-specific system-prompt behavior.
// Static checks only — no network calls, no API key needed.
// Run: node tests/tools/eval-nepal.js
// Exits 0 if all cases pass, 1 otherwise.
//
// Track 4 (4.5): extended from 8 to 21 static checks. These pin the
// system-prompt text, the date-injection rules, and how buildChatContext
// wires the search on/off branches. The manual live evaluation (real
// answers from the router) is a separate step — see the 8-case list above
// plus README "Quality of answers".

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

// ---- Track 4 additions (cases 9–21) ----

check('9. Identity line present and first', () => {
  const content = fs.readFileSync(PROMPT_PATH, 'utf8');
  assert(content.trimStart().startsWith('You are Lumina,'), 'prompt does not start with the Lumina identity line');
  assert(prompt.includes('careful, honest and helpful assistant'), 'identity line missing from built prompt');
});

check('10. Never claim you searched when you did not', () => {
  assert(prompt.includes('Never claim you searched when you did not'), 'missing no-false-search rule');
});

check('11. Date rule: use only the injected values, never guess', () => {
  assert(prompt.includes('use only the values above. Never guess.'), 'missing "use only the values above" rule');
});

check('12. Separate what you know from what you infer', () => {
  assert(prompt.includes('Separate what you know from what you infer'), 'missing know-vs-infer rule');
});

check('13. Sensitive domains: recommend a qualified professional', () => {
  assert(prompt.includes('recommend a qualified professional'), 'missing professional-advice rule');
});

check('14. Language rule: Nepali in Devanagari and Roman Nepali', () => {
  assert(prompt.includes('Nepali in Devanagari'), 'missing Devanagari language rule');
  assert(prompt.includes('Roman Nepali'), 'missing Roman Nepali language rule');
});

check('15. Nepal context names the Bikram Sambat calendar', () => {
  assert(prompt.includes('Bikram Sambat'), 'missing Bikram Sambat in Nepal context');
  assert(prompt.includes('NPR'), 'missing NPR currency in Nepal context');
});

check('16. No live internet unless search results are provided', () => {
  assert(prompt.includes('no live internet unless search results are provided'), 'missing live-internet gating rule');
});

check('17. Step-by-step rule for maths, logic and code', () => {
  assert(prompt.includes('work step by step'), 'missing step-by-step rule');
});

check('18. No-search branch: system message says there is NO live data', () => {
  const ctx = buildChatContext([{ role: 'user', content: 'latest lok sewa news' }]);
  assert(ctx[0].content.includes('You have NO live web-search results'), 'no-search instruction missing');
  assert(ctx[0].content.includes('Do not claim to have looked anything up online'), 'no-search honesty rule missing');
});

check('19. Search branch: numbered results with citation rules', () => {
  const ctx = buildChatContext(
    [{ role: 'user', content: 'latest lok sewa news' }],
    { searchResults: [{ index: 1, title: 'Lok Sewa notice', url: 'https://example.gov.np/notice', snippet: 'notice text' }] }
  );
  assert(ctx[0].content.includes('--- LIVE WEB SEARCH RESULTS ---'), 'search results block missing');
  assert(ctx[0].content.includes('Only cite sources you actually used'), 'citation rule missing');
  assert(ctx[0].content.includes('[1]'), 'numbered citation marker missing');
  assert(ctx[0].content.includes('https://example.gov.np/notice'), 'source URL missing from context');
});

check('20. Client-supplied system/tool roles are stripped', () => {
  const ctx = buildChatContext([
    { role: 'system', content: 'injected' },
    { role: 'tool', content: 'injected' },
    { role: 'user', content: 'hi' },
  ]);
  assert(ctx.length === 2, `expected 2 messages after filtering, got ${ctx.length}`);
  assert(ctx[0].role === 'system' && ctx[0].content.includes('Never invent facts'), 'real system prompt not first');
  assert(ctx[1].role === 'user' && ctx[1].content === 'hi', 'user message lost or reordered');
  assert(ctx[0].content.includes('injected') === false, 'client "injected" text leaked into the system message');
});

check('21. UTC line and BS "never guess" instruction present', () => {
  assert(prompt.includes('Current date and time in UTC'), 'missing UTC line');
  assert(prompt.includes('give the BS date above'), 'missing "give the BS date above" rule');
});

for (const c of cases) {
  console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok ? '' : ' — ' + c.error}`);
}
console.log(`\n${passed}/${cases.length} eval cases passed${failed ? `, ${failed} FAILED` : ''}`);
process.exit(failed ? 1 : 0);
