const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { AdminAuth } = require('../src/admin-auth');
const { AdminCredentialStore } = require('../src/admin-credential-store');

test('stores a salted password hash and authenticates after reopening without an environment password', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'interviewer-admin-credentials-'));
  const databasePath = path.join(directory, 'question-bank.sqlite');
  let credentialStore = new AdminCredentialStore(databasePath);
  try {
    const auth = new AdminAuth('persistent-test-password', credentialStore);
    auth.login('admin', 'persistent-test-password');

    const database = new DatabaseSync(databasePath);
    try {
      const row = database.prepare(
        'SELECT password_salt, password_hash FROM admin_credentials WHERE username = ?',
      ).get('admin');
      assert.ok(row);
      assert.notEqual(row.password_hash, 'persistent-test-password');
      assert.notEqual(row.password_salt, 'persistent-test-password');
      assert.equal(Buffer.from(row.password_hash, 'hex').length, 64);
    } finally {
      database.close();
    }

    credentialStore.close();
    credentialStore = new AdminCredentialStore(databasePath);
    const restoredAuth = new AdminAuth('', credentialStore);
    restoredAuth.login('admin', 'persistent-test-password');
    assert.throws(() => restoredAuth.login('admin', 'incorrect-password'), /Invalid admin username or password/);
  } finally {
    credentialStore.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('does not replace an already stored password on later startup', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'interviewer-admin-credentials-'));
  const databasePath = path.join(directory, 'question-bank.sqlite');
  const credentialStore = new AdminCredentialStore(databasePath);
  try {
    new AdminAuth('initial-password', credentialStore);
    const restartedAuth = new AdminAuth('different-environment-password', credentialStore);
    restartedAuth.login('admin', 'initial-password');
    assert.throws(() => restartedAuth.login('admin', 'different-environment-password'), /Invalid admin username or password/);
  } finally {
    credentialStore.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});
