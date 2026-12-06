'use strict';
/**
 * Demo account seed tests — new feature.
 * Runs against a file-based SQLite in a temp directory (via testServer helper).
 */

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { app, request, startServer, close } = require('./helpers/testServer');
const path = require('path');
const os = require('os');
const fs = require('fs');

// Capture console to ensure no password/email leaks
let consoleOutput = '';
const originalConsoleLog = console.log;
const originalConsoleWarn = console.warn;

function captureConsole(msg) {
  consoleOutput += msg + '\n';
  originalConsoleLog.apply(console, arguments);
}

// Override console to capture output
console.log = captureConsole;
console.warn = captureConsole;

let server;
let baseUrl;
let tempDir;

// ── Helper: reset DB and console capture ────────────────────────────────────
function resetDb() {
  const liveDb = require('../src/db').db;
  if (!liveDb || typeof liveDb.prepare !== 'function') return;
  const stmts = [
    "DELETE FROM users",
    "DELETE FROM sessions",
    "DELETE FROM password_reset_tokens",
    "DELETE FROM audit_logs",
    "DELETE FROM usage_records",
    "DELETE FROM conversations",
    "DELETE FROM messages",
    "DELETE FROM attachments",
  ];
  for (const sql of stmts) {
    try { liveDb.prepare(sql).run(); } catch (_) { /* ignore */ }
  }
}

function reloadConfig() {
  delete require.cache[require.resolve('../src/config')];
  return require('../src/config');
}

// Load seed function from server module
function getSeedDemoAccount() {
  delete require.cache[require.resolve('../src/server')];
  const serverModule = require('../src/server');
  return serverModule.seedDemoAccount;
}

// ── Test setup ──────────────────────────────────────────────────────────────
before(async () => {
  // Create temp dir for test DB
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-demo-'));

  // Set test env
  process.env.NODE_ENV = 'test';
  process.env.DB_PATH = path.join(tempDir, 'test.db');
  process.env.SESSION_TTL_MS = '86400000';
  process.env.ROUTER_BASE_URL = 'http://127.0.0.1:9999/v1/chat/completions'; // dummy
  process.env.ROUTER_API_KEY = 'test-router-key';
  process.env.ROUTER_MODEL = 'auto';
  process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
  process.env.RATE_LIMIT = '100';
  process.env.UPLOAD_DIR = tempDir;
  process.env.UPLOAD_MAX_BYTES = '1048576';
  process.env.MAX_USERS = 'Infinity';
  process.env.DAILY_MESSAGE_LIMIT = 'Infinity';

  // Start server (will load config, create DB, etc.)
  server = await startServer();
  const port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  await close();
  // Clean up temp dir
  if (fs.existsSync(tempDir)) {
    try { fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
  }
  console.log = originalConsoleLog;
  console.warn = originalConsoleWarn;
});

beforeEach(() => {
  resetDb();
  consoleOutput = '';
});

// ── HTTP helper ─────────────────────────────────────────────────────────────
async function apiRequest(method, path, body = null, extraHeaders = {}) {
  return await request(method, baseUrl, path, body, extraHeaders);
}

async function registerAndLogin(email, password, isSeeded = false) {
  if (!isSeeded) {
    // Register (for normal users)
    const reg = await apiRequest('POST', '/api/auth/register', { email, password });
    assert.strictEqual(reg.status, 201, `register failed for ${email}: status=${reg.status}, body=${JSON.stringify(reg.body)}`);
  }

  // Login
  const login = await apiRequest('POST', '/api/auth/login', { email, password });
  assert.strictEqual(login.status, 200, `login failed for ${email}`);

  const setCookie = Array.isArray(login.headers['set-cookie'])
    ? login.headers['set-cookie'].join('; ') : (login.headers['set-cookie'] || '');
  const sid = setCookie.match(/lumina_sid=([^;]+)/)?.[1];
  return { sid, csrfToken: login.body.csrfToken };
}

// ── Tests ──────────────────────────────────────────────────────────────────
describe('DEMO account seed (src/server.js)', () => {
  it('seed creates the user once; running seed twice does not duplicate', async () => {
    const oldDemoEmail = process.env.DEMO_EMAIL;
    const oldDemoPassword = process.env.DEMO_PASSWORD;

    // Set demo env vars
    process.env.DEMO_EMAIL = 'demodemo@example.com';
    process.env.DEMO_PASSWORD = 'DemoPass123!';

    // Run seed
    const seedDemoAccount = getSeedDemoAccount();
    await seedDemoAccount();

    // Verify user was created - should log "demo account ready"
    assert.ok(consoleOutput.includes('demo account ready'), 'seed should log "demo account ready"');

    // Run seed again (simulating server restart) - seed should skip
    consoleOutput = '';
    await seedDemoAccount();

    // Should log "demo account skipped (user already exists)"
    assert.ok(consoleOutput.includes('demo account skipped (user already exists)'),
              'second seed should log "demo account skipped (user already exists)"');

    // Restore env
    process.env.DEMO_EMAIL = oldDemoEmail;
    process.env.DEMO_PASSWORD = oldDemoPassword;
  });

  it('missing DEMO_EMAIL or DEMO_PASSWORD => nothing created', async () => {
    const oldDemoEmail = process.env.DEMO_EMAIL;
    const oldDemoPassword = process.env.DEMO_PASSWORD;

    // Ensure demo vars are unset
    delete process.env.DEMO_EMAIL;
    delete process.env.DEMO_PASSWORD;

    // Run seed (simulating server start)
    const seedDemoAccount = getSeedDemoAccount();
    await seedDemoAccount();

    // Should not log anything about demo account
    assert.ok(!consoleOutput.includes('demo account'),
              'seed should not log about demo account when env vars missing');

    // Restore env
    process.env.DEMO_EMAIL = oldDemoEmail;
    process.env.DEMO_PASSWORD = oldDemoPassword;
  });

  it('weak/short password => skipped, no crash, password/email never logged', async () => {
    const oldDemoEmail = process.env.DEMO_EMAIL;
    const oldDemoPassword = process.env.DEMO_PASSWORD;

    // Set demo env vars with weak password
    process.env.DEMO_EMAIL = 'demoweak@example.com';
    process.env.DEMO_PASSWORD = 'short'; // Only 5 characters

    // Run seed (should log warning, not crash)
    const seedDemoAccount = getSeedDemoAccount();
    await seedDemoAccount();

    // Should log warning but NOT log the actual password or email
    assert.ok(consoleOutput.includes('demo account skipped: password does not meet minimum length of 8 characters'),
              'should log password length warning');

    // Critical: should NOT contain the actual password or email in logs
    assert.ok(!consoleOutput.includes('short'),
              'password should not appear in logs');
    assert.ok(!consoleOutput.includes('demoweak@example.com'),
              'email should not appear in logs');

    // Restore env
    process.env.DEMO_EMAIL = oldDemoEmail;
    process.env.DEMO_PASSWORD = oldDemoPassword;
  });

  it('seeded user can log in through the real login route', async () => {
    const oldDemoEmail = process.env.DEMO_EMAIL;
    const oldDemoPassword = process.env.DEMO_PASSWORD;

    // Set demo env vars
    process.env.DEMO_EMAIL = 'demologin@example.com';
    process.env.DEMO_PASSWORD = 'LoginPass123!';

    // Run seed (simulating server start)
    const seedDemoAccount = getSeedDemoAccount();
    await seedDemoAccount();

    // The demo user is now in the database, so we can login with the same credentials (isSeeded=true)
    const session = await registerAndLogin('demologin@example.com', 'LoginPass123!', true);
    assert.ok(session.sid, 'user should have session cookie');
    assert.ok(session.csrfToken, 'user should have CSRF token');

    // Restore env
    process.env.DEMO_EMAIL = oldDemoEmail;
    process.env.DEMO_PASSWORD = oldDemoPassword;
  });

  it('with MAX_USERS reached the seeded user still exists/logs in and normal signups are blocked with 403', async () => {
    const oldDemoEmail = process.env.DEMO_EMAIL;
    const oldDemoPassword = process.env.DEMO_PASSWORD;
    const oldMaxUsers = process.env.MAX_USERS;

    // Set MAX_USERS to 1
    process.env.MAX_USERS = '1';

    // Set demo env vars
    process.env.DEMO_EMAIL = 'demomaxusers@example.com';
    process.env.DEMO_PASSWORD = 'MaxPass123!';

    // Reload config
    const config = reloadConfig();
    assert.strictEqual(config.maxUsers, 1, 'MAX_USERS should be 1');

    // Run seed
    const seedDemoAccount = getSeedDemoAccount();
    await seedDemoAccount();

    // Demo user should exist and be able to login (isSeeded=true)
    const session = await registerAndLogin('demomaxusers@example.com', 'MaxPass123!', true);
    assert.ok(session.sid, 'demo user should have session cookie');

    // Now try to signup a second user (should be blocked)
    const secondReg = await apiRequest('POST', '/api/auth/register', {
      email: 'normaluser@example.com',
      password: 'NormalPass123!'
    });
    assert.strictEqual(secondReg.status, 403, 'normal signup should be blocked when MAX_USERS=1');
    assert.strictEqual(secondReg.body.error, 'Sign-ups are closed', 'should return exact error text');

    // Restore env
    process.env.DEMO_EMAIL = oldDemoEmail;
    process.env.DEMO_PASSWORD = oldDemoPassword;
    process.env.MAX_USERS = oldMaxUsers;
    delete require.cache[require.resolve('../src/config')];
  });
});