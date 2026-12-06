const app = require('./app');
const config = require('./config');
const dbMod = require('./db');

/**
 * Demo account seed: create a demo user on server start if DEMO_EMAIL and DEMO_PASSWORD
 * are both set. The seed runs before the MAX_USERS cap check and bypasses it.
 * Uses the same argon2id hashing and email normalization as normal signup.
 * Returns a Promise that resolves when seed is complete (or skipped).
 */
async function seedDemoAccount() {
  if (!process.env.DEMO_EMAIL || !process.env.DEMO_PASSWORD) {
    return; // Nothing to do
  }

  const argon2 = require('argon2');
  const { findByEmail, rowToUser } = require('./db/users');

  try {
    const normalizedEmail = String(process.env.DEMO_EMAIL).trim().toLowerCase();
    const password = String(process.env.DEMO_PASSWORD).trim();

    // Password min-length validation (same as Zod: min 8 chars)
    if (password.length < 8) {
      console.warn('demo account skipped: password does not meet minimum length of 8 characters');
      return;
    }

    const existingUser = findByEmail(normalizedEmail);
    if (!existingUser) {
      const passwordHash = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
      const displayName = normalizedEmail.split('@')[0].slice(0, 60) || 'Demo User';
      const now = Date.now();
      const info = dbMod.db.prepare(
        'INSERT INTO users (email, display_name, password_hash, role, plan, created_at) VALUES (?, ?, ?, ?, \'Free\', ?)'
      ).run(normalizedEmail, displayName, passwordHash, 'user', now);
      const user = rowToUser(dbMod.db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid)));
      console.log('demo account ready');
    } else {
      console.log('demo account skipped (user already exists)');
    }
  } catch (err) {
    // Never crash on demo account failure; just warn and continue
    console.warn('demo account seed failed:', err.message);
  }
}

// Run seed on normal server start (not in tests)
if (require.main === module) {
  seedDemoAccount();
}

app.listen(config.port, () => {
  console.log(`Server running: http://localhost:${config.port}`);
});

// Export for tests
module.exports = { seedDemoAccount };
