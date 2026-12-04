const test = require('node:test');
const assert = require('node:assert/strict');
const { AdminAuth } = require('../src/admin-auth');

test('authenticates the fixed admin username and issues a revocable session', () => {
  const auth = new AdminAuth('unit-test-password');
  assert.throws(() => auth.login('admin', 'wrong-password'), /Invalid admin username or password/);
  assert.throws(() => auth.login('candidate', 'unit-test-password'), /Invalid admin username or password/);

  const sessionId = auth.login('admin', 'unit-test-password');
  assert.equal(auth.isAuthenticated(sessionId), true);

  auth.logout(sessionId);
  assert.equal(auth.isAuthenticated(sessionId), false);
});

test('refuses admin login when no password has been configured', () => {
  const auth = new AdminAuth('');
  assert.throws(() => auth.login('admin', 'unit-test-password'), /Set ADMIN_PASSWORD/);
});
