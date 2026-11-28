// Heavy CPU load: continuous argon2 hashing
const argon2 = require('argon2');
async function burn() {
  while (true) {
    await argon2.hash('test', { type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 4 });
  }
}
burn().catch(console.error);