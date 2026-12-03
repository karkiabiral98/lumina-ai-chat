'use strict';
const { createServer } = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Create a unique temp directory for THIS test server instance
const testTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-test-'));

// Copy allowlist file to temp dir so each test instance has its own copy
const allowlistSrc = path.join(__dirname, '..', '..', 'config', 'models.allowlist.json');
const allowlistDest = path.join(testTmpDir, 'models.allowlist.json');
fs.copyFileSync(allowlistSrc, allowlistDest);

// Set test environment BEFORE loading config/app
process.env.NODE_ENV = 'test';
process.env.DB_PATH = path.join(testTmpDir, 'test.db');
process.env.SESSION_TTL_MS = '86400000';
process.env.ROUTER_API_KEY = 'test-router-key';
process.env.ROUTER_MODEL = 'auto';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.RATE_LIMIT = '100';
process.env.UPLOAD_DIR = testTmpDir;
process.env.UPLOAD_MAX_BYTES = '1048576';
process.env.ALLOWLIST_PATH = allowlistDest;
// D3 limits (can be overridden by individual tests after startServer call)
if (!process.env.MAX_USERS) process.env.MAX_USERS = 'Infinity';
if (!process.env.DAILY_MESSAGE_LIMIT) process.env.DAILY_MESSAGE_LIMIT = 'Infinity';

// Start a tiny local mock router FIRST, so ROUTER_BASE_URL points at it
// and the router provider (src/providers/router.js) picks it up on require.
let mockRouterServer;
let mockRouterPort;

function startMockRouter() {
  return new Promise((resolve, reject) => {
    mockRouterServer = createServer((req, res) => {
      // Allow CORS for test requests
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const url = new URL(req.url, `http://127.0.0.1:${mockRouterPort}`);

      if (url.pathname === '/v1/models' && req.method === 'GET') {
        // Return the 5 allowlisted router models with `id` matching the allowlist
        // and `name` field as expected by fetchRouterModels()
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          data: [
            { id: 'gpt-oss-120b', name: 'GPT-OSS-120B', context_length: 8192 },
            { id: 'gemini-flash', name: 'Gemini Flash', context_length: 8192 },
            { id: 'llama-3.3-70b', name: 'Llama 3.3 70B', context_length: 8192 },
            { id: 'mistral-small-3.2-24b', name: 'Mistral Small 3.2 24B', context_length: 8192 },
            { id: 'glm-4.5-flash', name: 'GLM 4.5 Flash', context_length: 8192 }
          ]
        }));
        return;
      }

      if (url.pathname === '/v1/chat/completions' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            const isStream = parsed.stream === true;

            if (isStream) {
              // SSE stream response
              res.writeHead(200, {
                'Content-Type': 'text/event-stream',
                'Cache-Control': 'no-cache',
                'Connection': 'keep-alive'
              });
              // Send a single delta then [DONE]
              res.write('data: {"choices":[{"delta":{"content":"Hello"},"index":0}]}\n\n');
              res.write('data: [DONE]\n\n');
              res.end();
            } else {
              // Non-stream response
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({
                id: 'chatcmpl-test',
                object: 'chat.completion',
                choices: [{ index: 0, message: { role: 'assistant', content: 'Hello from mock router' }, finish_reason: 'stop' }],
                usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 }
              }));
            }
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'invalid json' }));
          }
        });
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    });

    mockRouterServer.listen(0, '127.0.0.1', () => {
      mockRouterPort = mockRouterServer.address().port;
      process.env.ROUTER_BASE_URL = `http://127.0.0.1:${mockRouterPort}/v1/chat/completions`;
      resolve();
    });
    mockRouterServer.on('error', reject);
  });
}

async function stopMockRouter() {
  if (mockRouterServer) {
    await new Promise(resolve => mockRouterServer.close(resolve));
  }
}

// Now load fresh app instance (config will pick up the test env vars)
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
  await startMockRouter();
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
  await stopMockRouter();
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