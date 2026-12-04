const { randomBytes, timingSafeEqual } = require('node:crypto');

const ADMIN_USERNAME = 'admin';
const ADMIN_SESSION_COOKIE = 'interviewer_admin_session';
const ADMIN_SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000;

class AdminAuthError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.name = 'AdminAuthError';
    this.statusCode = statusCode;
  }
}

class AdminAuth {
  constructor(password, credentialStore) {
    this.password = typeof password === 'string' ? password : '';
    this.credentialStore = credentialStore || null;
    if (this.credentialStore) {
      this.credentialStore.initializeFromPassword(this.password);
      this.password = '';
    }
    this.sessions = new Map();
  }

  login(username, password) {
    const isConfigured = this.credentialStore
      ? this.credentialStore.isConfigured()
      : Boolean(this.password);
    if (!isConfigured) {
      throw new AdminAuthError('Admin login is not configured. Set ADMIN_PASSWORD once to initialize it.', 503);
    }

    let passwordMatches;
    if (this.credentialStore) {
      passwordMatches = this.credentialStore.verifyPassword(password);
    } else {
      const suppliedPassword = typeof password === 'string' ? Buffer.from(password) : Buffer.alloc(0);
      const expectedPassword = Buffer.from(this.password);
      passwordMatches = suppliedPassword.length === expectedPassword.length
        && timingSafeEqual(suppliedPassword, expectedPassword);
    }
    if (username !== ADMIN_USERNAME || !passwordMatches) {
      throw new AdminAuthError('Invalid admin username or password.', 401);
    }

    this.removeExpiredSessions();
    const sessionId = randomBytes(32).toString('hex');
    this.sessions.set(sessionId, Date.now() + ADMIN_SESSION_LIFETIME_MS);
    return sessionId;
  }

  isAuthenticated(sessionId) {
    const expiresAt = this.sessions.get(sessionId);
    if (!expiresAt) {
      return false;
    }
    if (expiresAt <= Date.now()) {
      this.sessions.delete(sessionId);
      return false;
    }
    return true;
  }

  logout(sessionId) {
    if (typeof sessionId === 'string') {
      this.sessions.delete(sessionId);
    }
  }

  removeExpiredSessions() {
    const now = Date.now();
    for (const [sessionId, expiresAt] of this.sessions) {
      if (expiresAt <= now) {
        this.sessions.delete(sessionId);
      }
    }
  }
}

module.exports = {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_LIFETIME_MS,
  ADMIN_USERNAME,
  AdminAuth,
  AdminAuthError,
};
