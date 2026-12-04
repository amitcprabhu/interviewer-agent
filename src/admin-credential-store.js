const { randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ADMIN_USERNAME = 'admin';
const SALT_BYTES = 16;
const HASH_BYTES = 64;

class AdminCredentialStore {
  constructor(databasePath) {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    this.database = new DatabaseSync(databasePath);
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS admin_credentials (
        username TEXT PRIMARY KEY,
        password_salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  initializeFromPassword(password) {
    if (this.isConfigured() || typeof password !== 'string' || password.length === 0) {
      return false;
    }

    const salt = randomBytes(SALT_BYTES);
    const passwordHash = scryptSync(password, salt, HASH_BYTES);
    this.database.prepare(`
      INSERT OR IGNORE INTO admin_credentials (username, password_salt, password_hash, created_at)
      VALUES (?, ?, ?, ?)
    `).run(ADMIN_USERNAME, salt.toString('hex'), passwordHash.toString('hex'), new Date().toISOString());
    return true;
  }

  isConfigured() {
    return Boolean(this.database.prepare(
      'SELECT 1 FROM admin_credentials WHERE username = ?',
    ).get(ADMIN_USERNAME));
  }

  verifyPassword(password) {
    if (typeof password !== 'string') {
      return false;
    }
    const credential = this.database.prepare(`
      SELECT password_salt, password_hash
      FROM admin_credentials
      WHERE username = ?
    `).get(ADMIN_USERNAME);
    if (!credential) {
      return false;
    }

    const salt = Buffer.from(credential.password_salt, 'hex');
    const expectedHash = Buffer.from(credential.password_hash, 'hex');
    const suppliedHash = scryptSync(password, salt, HASH_BYTES);
    return expectedHash.length === suppliedHash.length
      && timingSafeEqual(suppliedHash, expectedHash);
  }

  close() {
    this.database.close();
  }
}

module.exports = {
  AdminCredentialStore,
};
