'use strict';
const { createServer } = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Create a unique temp directory for THIS test server instance
const testTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-test-'));

// Set test environment BEFORE loading config/app
process.env.NODE_ENV = 'test';
process.env.DB_PATH = path.join(testTmpDir, 'test.db');
process.env.SESSION_TTL_MS = '86400000';
process.env.ROUTER_BASE_URL = 'https://api.freellmapi.com/v1/chat/completions';
process.env.ROUTER_API_KEY = 'test-router-key';
process.env.ROUTER_MODEL = 'auto';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.RATE_LIMIT = '100';
process.env.UPLOAD_DIR = testTmpDir;
process.env.UPLOAD_MAX_BYTES = '1048576';

// Load fresh app instance (config will pick up the test env vars)
const appModule = require('../../src/app');
const app = (appModule && typeof appModule === 'object' && appModule.default)
  ? appModule.default
  : appModule;

// Create test database (file-based SQLite in unique temp dir)
const dbMod = require('../../src/db');
dbMod.db = dbMod.createDatabase(process.env.DB_PATH);

// HTTP test helper
async function request(method, baseUrl, path, body = null, extraHeaders = {}) {
  const port = Number(baseUrl.replace('http://', '').split(':')[1] || 3000);
  return new Promise((resolve, reject) => {
    const opts = {
      hostname: '127.0.0.1',
      port,
      path,
      method,
      headers: { 'Content-Type': 'application/json', ...extraHeaders },
    };
    const req = require('http').request(opts, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data), headers: res.headers }); }
        catch { resolve({ status: res.statusCode, body: data, headers: res.headers }); }
      });
    });
    req.on('error', reject);
    if (body !== null) req.write(JSON.stringify(body));
    req.end();
  });
}

let server;

async function startServer() {
  server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server;
}

async function close() {
  await new Promise(resolve => server.close(resolve));
  // Close SQLite connection if exposed
  if (dbMod.db && typeof dbMod.db.close === 'function') {
    try { dbMod.db.close(); } catch (_) {}
  }
  // Clean up ONLY this instance's unique temp directory
  if (fs.existsSync(testTmpDir)) {
    try {
      fs.rmSync(testTmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch (e) {
      // Don't fail the test on cleanup issues, just warn
      console.warn(`[testServer] cleanup warning: ${e.message}`);
    }
  }
}

module.exports = { app, request, startServer, close };