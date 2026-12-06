// SQLite (node:sqlite) access + schema migration.
// One DatabaseSync instance per process. Callers use the named helpers;
// no raw SQL spread across routes.
const fs = require('fs');
const path = require('path');
const config = require('../config');

const { DatabaseSync } = require('node:sqlite');

function createDatabase(file = config.dbPath) {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  migrate(db);
  return db;
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name  TEXT NOT NULL DEFAULT 'User',
      password_hash TEXT NOT NULL,
      role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
      plan          TEXT NOT NULL DEFAULT 'Free',
      created_at    INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id            TEXT PRIMARY KEY,             -- 32 random bytes, hex (never stored in plaintext of a hash; it's the credential itself, kept server-side only, sent as HttpOnly cookie)
      user_id       INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      csrf_token    TEXT NOT NULL,
      created_at    INTEGER NOT NULL,
      expires_at    INTEGER NOT NULL,
      last_used_at  INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id       INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      token_hash    TEXT NOT NULL UNIQUE,
      created_at    INTEGER NOT NULL,
      expires_at    INTEGER NOT NULL,
      used_at       INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_reset_tokens_hash ON password_reset_tokens (token_hash);

    CREATE TABLE IF NOT EXISTS usage_records (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id       INTEGER REFERENCES users (id) ON DELETE SET NULL,
      provider      TEXT NOT NULL,
      model         TEXT NOT NULL,
      prompt_tokens INTEGER,
      total_tokens  INTEGER,
      status        TEXT NOT NULL,               -- 'ok' | 'unavailable' | 'not_configured'
      created_at    INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_usage_user_time ON usage_records (user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_usage_time ON usage_records (created_at DESC);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
      action        TEXT NOT NULL,
      detail        TEXT NOT NULL DEFAULT '',
      created_at    INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_logs (created_at DESC);

    CREATE TABLE IF NOT EXISTS attachments (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
      message_id    INTEGER REFERENCES messages (id) ON DELETE CASCADE,
      kind          TEXT NOT NULL CHECK (kind IN ('image', 'text', 'pdf')),
      original_name TEXT NOT NULL,
      stored_name   TEXT NOT NULL UNIQUE,
      mime_type     TEXT NOT NULL,
      size_bytes    INTEGER NOT NULL,
      extracted_text TEXT NOT NULL DEFAULT '',
      created_at    INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_attachments_conv ON attachments (conversation_id);

    CREATE TABLE IF NOT EXISTS conversations (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER REFERENCES users (id) ON DELETE CASCADE,
      title       TEXT NOT NULL DEFAULT 'New chat',
      custom_title INTEGER NOT NULL DEFAULT 0,
      title_attempted INTEGER NOT NULL DEFAULT 0,
      mode        TEXT NOT NULL DEFAULT 'chat' CHECK (mode IN ('chat', 'tutor', 'quiz', 'flashcards', 'namglish')),
      created_at  INTEGER NOT NULL,
      updated_at  INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_conversations_updated_at
      ON conversations (updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_conversations_user_updated
      ON conversations (user_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS messages (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
      role            TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content         TEXT NOT NULL,
      reasoning       TEXT NOT NULL DEFAULT '',
      created_at      INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_messages_conversation_id_id
      ON messages (conversation_id, id);
  `);
  // P2 migration for databases created before reasoning existed.
  const cols = db.prepare('PRAGMA table_info(messages)').all().map(c => c.name);
  if (!cols.includes('reasoning')) {
    db.exec("ALTER TABLE messages ADD COLUMN reasoning TEXT NOT NULL DEFAULT ''");
  }
  // P5 migration: web-search source citations (JSON array of {index,title,url,snippet}).
  if (!cols.includes('sources')) {
    db.exec("ALTER TABLE messages ADD COLUMN sources TEXT NOT NULL DEFAULT ''");
  }
  // P4 migration: ownership column for per-user isolation.
  const convCols = db.prepare('PRAGMA table_info(conversations)').all().map(c => c.name);
  if (!convCols.includes('user_id')) {
    db.exec('ALTER TABLE conversations ADD COLUMN user_id INTEGER REFERENCES users (id) ON DELETE CASCADE');
    db.exec('CREATE INDEX IF NOT EXISTS idx_conversations_user_updated ON conversations (user_id, updated_at DESC)');
  }
  // F2 migration: AI auto-title marker. 0 = no title attempt yet, 1 = attempted
  // (AI success, AI failure-with-fallback, or AI disabled). Lets the service
  // fire at most one attempt per conversation without a second round-trip.
  if (!convCols.includes('title_attempted')) {
    db.exec('ALTER TABLE conversations ADD COLUMN title_attempted INTEGER NOT NULL DEFAULT 0');
  }
  // Mode system migration: add mode column with default 'chat'
  if (!convCols.includes('mode')) {
    db.exec("ALTER TABLE conversations ADD COLUMN mode TEXT NOT NULL DEFAULT 'chat' CHECK (mode IN ('chat', 'tutor', 'quiz', 'flashcards', 'namglish'))");
  }
}

// Shared instance used by the running app.
const db = createDatabase();

// Test helper: point at an in-memory DB instead of the file.
function createTestDatabase() {
  return createDatabase(':memory:');
}

module.exports = { createDatabase, createTestDatabase, db };
