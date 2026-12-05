'use strict';
// F2: AI auto-title. Unit tests for the pure title helpers, DB-guard tests
// for setAutoTitle, service tests for the fallback paths, and one full
// integration pass against the mock router (the same pattern as
// d3Limits.test.js). Each test file gets its own temp DB + mock router via
// tests/helpers/testServer.js.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { request, startServer, close } = require('./helpers/testServer');

let baseUrl;
let liveDb;
const convs = require('../src/db/conversations');
const chatService = require('../src/services/chatService');
const autoTitleService = require('../src/services/autoTitleService');

before(async () => {
  const srv = await startServer();
  baseUrl = `http://127.0.0.1:${srv.address().port}`;
  // The live connection the running server code actually uses (same WAL
  // file the db submodules captured at load — see d3Limits.test.js).
  liveDb = require('../src/db').db;
});

after(async () => {
  await close();
});

// Poll an assertion helper for the fire-and-forget title generation.
async function waitFor(fn, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fn()) return true;
    await new Promise(r => setTimeout(r, 50));
  }
  return fn();
}

function makeUser(email) {
  const info = liveDb.prepare(
    "INSERT INTO users (email, display_name, password_hash, role, plan, created_at) VALUES (?, ?, 'testhash', 'user', 'Free', ?)"
  ).run(email, 'F2 Test', Date.now());
  return Number(info.lastInsertRowid);
}

async function registerAndGetSession(email) {
  const password = 'TestPass123!';
  const r = await request('POST', baseUrl, '/api/auth/register', { email, password });
  assert.strictEqual(r.status, 201, `register failed for ${email}`);
  const login = await request('POST', baseUrl, '/api/auth/login', { email, password });
  assert.strictEqual(login.status, 200, `login failed for ${email}`);
  const setCookie = Array.isArray(login.headers['set-cookie'])
    ? login.headers['set-cookie'].join('; ') : (login.headers['set-cookie'] || '');
  const sid = setCookie.match(/lumina_sid=([^;]+)/)?.[1];
  return { sid, csrfToken: login.body.csrfToken };
}
const auth = (s) => ({ Cookie: `lumina_sid=${s.sid}`, 'x-csrf-token': s.csrfToken });

describe('F2 unit: sanitizeTitle / cleanFallback', () => {
  it('caps the title at 60 chars and trims the dangling space', () => {
    const solid = autoTitleService.sanitizeTitle('a'.repeat(80));
    assert.strictEqual(solid.length, 60, 'solid text caps at exactly 60');
    const interleaved = autoTitleService.sanitizeTitle('b '.repeat(80));
    assert.ok(interleaved.length <= 60, 'stays within the cap');
    assert.ok(!/\s$/.test(interleaved), 'no trailing space');
  });

  it('strips markdown, links, quotes, newlines and trailing punctuation', () => {
    assert.strictEqual(
      autoTitleService.sanitizeTitle('  ## **Hello*World** [x](http://a.b)\n'),
      'HelloWorld x'
    );
    assert.strictEqual(autoTitleService.sanitizeTitle('"Quoted title!"'), 'Quoted title');
  });

  it('never returns a newline or markup characters, and stays ≤ 60', () => {
    for (const raw of ['line1\nline2\n', '```code```', '# heading *x*', 'word '.repeat(30)]) {
      const out = autoTitleService.sanitizeTitle(raw);
      assert.ok(!out.includes('\n'), `no newline, got ${JSON.stringify(out)}`);
      assert.ok(!/[*_~`#]/.test(out), `no markup, got ${JSON.stringify(out)}`);
      assert.ok(out.length <= 60, `within cap, got ${out.length}`);
    }
  });

  it('fallback caps at 40 chars with an ellipsis', () => {
    const out = autoTitleService.cleanFallback('word '.repeat(30));
    assert.strictEqual(out.length, 40);
    assert.ok(out.endsWith('…'), 'ellipsis marks the cut');
  });
});

describe('F2 db: setAutoTitle SQL guards', () => {
  it('first attempt writes the title and sets the marker', () => {
    const uid = makeUser('f2_db_first@test.com');
    const conv = convs.create(uid);
    assert.strictEqual(convs.setAutoTitle(uid, conv.id, 'First'), true);
    const after = convs.getById(uid, conv.id);
    assert.strictEqual(after.title, 'First');
    assert.strictEqual(after.titleAttempted, true);
  });

  it('second attempt is a no-op (one attempt per conversation)', () => {
    const uid = makeUser('f2_db_second@test.com');
    const conv = convs.create(uid);
    assert.strictEqual(convs.setAutoTitle(uid, conv.id, 'First'), true);
    assert.strictEqual(convs.setAutoTitle(uid, conv.id, 'Second'), false);
    assert.strictEqual(convs.getById(uid, conv.id).title, 'First');
  });

  it('never overrides a user-renamed title', () => {
    const uid = makeUser('f2_db_renamed@test.com');
    const conv = convs.create(uid);
    assert.ok(convs.rename(uid, conv.id, 'My Rename'));
    assert.strictEqual(convs.setAutoTitle(uid, conv.id, 'AI'), false);
    assert.strictEqual(convs.getById(uid, conv.id).title, 'My Rename');
  });

  it('a foreign user is a no-op and cannot even read the row', () => {
    const owner = makeUser('f2_db_owner@test.com');
    const other = makeUser('f2_db_other@test.com');
    const conv = convs.create(owner);
    assert.strictEqual(convs.getById(other, conv.id), null, 'foreign read blocked');
    assert.strictEqual(convs.setAutoTitle(other, conv.id, 'Hijack'), false, 'foreign write blocked');
    assert.strictEqual(convs.getById(owner, conv.id).title, 'New chat');
  });

  it('caps the stored title at 60 chars even at the store level', () => {
    const uid = makeUser('f2_db_cap@test.com');
    const conv = convs.create(uid);
    assert.strictEqual(convs.setAutoTitle(uid, conv.id, 'x'.repeat(100)), true);
    assert.strictEqual(convs.getById(uid, conv.id).title.length, 60);
  });
});

describe('F2 service: fallback behavior', () => {
  it('provider failure falls back to the cleaned first user message', async () => {
    const uid = makeUser('f2_fail@test.com');
    const conv = convs.create(uid);
    convs.addMessage(uid, conv.id, 'user', '# **My*topic**\nsecond line  ');
    const orig = chatService.tryProviderChain;
    chatService.tryProviderChain = async () => { throw new Error('mock provider failure'); };
    try {
      await autoTitleService.maybeGenerateTitle(uid, conv.id);
    } finally {
      chatService.tryProviderChain = orig;
    }
    const after = convs.getById(uid, conv.id);
    assert.strictEqual(after.title, 'Mytopic second line');
    assert.strictEqual(after.titleAttempted, true, 'marker set even on failure');
  });

  it('AUTO_TITLE_AI=0 skips the provider call and uses the fallback', async () => {
    const uid = makeUser('f2_off@test.com');
    const conv = convs.create(uid);
    convs.addMessage(uid, conv.id, 'user', 'Tell me a story');
    let called = 0;
    const orig = chatService.tryProviderChain;
    chatService.tryProviderChain = async () => { called++; return { reply: 'SHOULD NOT APPEAR' }; };
    process.env.AUTO_TITLE_AI = '0';
    delete require.cache[require.resolve('../src/config')];
    try {
      await autoTitleService.maybeGenerateTitle(uid, conv.id);
    } finally {
      delete process.env.AUTO_TITLE_AI;
      delete require.cache[require.resolve('../src/config')];
      chatService.tryProviderChain = orig;
    }
    assert.strictEqual(called, 0, 'provider must not be called when AI is off');
    assert.strictEqual(convs.getById(uid, conv.id).title, 'Tell me a story');
  });
});

describe('F2 integration: controller hook (mock router)', () => {
  let a, b, aId, convId;

  before(async () => {
    const emailA = 'f2_a_' + Date.now() + '@test.com';
    const emailB = 'f2_b_' + Date.now() + '@test.com';
    a = await registerAndGetSession(emailA);
    b = await registerAndGetSession(emailB);
    aId = Number(liveDb.prepare('SELECT id FROM users WHERE email = ?').get(emailA).id);
  });

  it('auto-titles after the first assistant reply', async () => {
    const create = await request('POST', baseUrl, '/api/conversations', null, auth(a));
    assert.strictEqual(create.status, 201);
    convId = create.body.conversation.id;

    const userMsg = await request(
      'POST', baseUrl, `/api/conversations/${convId}/messages`,
      { role: 'user', content: 'What is the capital of France?' }, auth(a)
    );
    assert.strictEqual(userMsg.status, 201);

    const assistantMsg = await request(
      'POST', baseUrl, `/api/conversations/${convId}/messages`,
      { role: 'assistant', content: 'The capital is Paris.' }, auth(a)
    );
    assert.strictEqual(
      assistantMsg.status, 201,
      'the assistant reply must save without being delayed by the title call'
    );

    const settled = await waitFor(
      () => convs.getById(aId, convId).title === 'Hello from mock router'
    );
    assert.ok(
      settled,
      `auto-title did not settle; got '${convs.getById(aId, convId).title}'`
    );
    assert.strictEqual(convs.getById(aId, convId).titleAttempted, true, 'marker must be set');
  });

  it('fires at most one attempt (second assistant reply does not re-title)', async () => {
    const before = convs.getById(aId, convId).title;
    const second = await request(
      'POST', baseUrl, `/api/conversations/${convId}/messages`,
      { role: 'assistant', content: 'More text' }, auth(a)
    );
    assert.strictEqual(second.status, 201);
    await new Promise(r => setTimeout(r, 200));
    assert.strictEqual(convs.getById(aId, convId).title, before, 'one attempt, ever');
  });

  it('user B cannot trigger or read user A title', async () => {
    const read = await request('GET', baseUrl, `/api/conversations/${convId}`, null, auth(b));
    assert.strictEqual(read.status, 404, 'foreign read must 404');
    const foreignMsg = await request(
      'POST', baseUrl, `/api/conversations/${convId}/messages`,
      { role: 'assistant', content: 'nope' }, auth(b)
    );
    assert.strictEqual(foreignMsg.status, 404, 'foreign write must 404');
    assert.strictEqual(
      convs.getById(aId, convId).title, 'Hello from mock router',
      'A title untouched by B'
    );
  });

  it('the title call is not recorded in usage_records (no daily-limit count)', async () => {
    const row = liveDb.prepare(
      'SELECT COUNT(*) AS n FROM usage_records WHERE user_id = ?'
    ).get(aId);
    assert.strictEqual(row.n, 0, 'auto-title must not count toward the daily limit');
  });
});
