const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { AdminAuth } = require('../src/admin-auth');
const { createInterviewerServer } = require('../src/interviewer-server');
const { QuestionBankStore } = require('../src/question-bank-store');

test('protects question-bank access and mutations with the admin session', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'interviewer-admin-auth-'));
  const questionBank = new QuestionBankStore(path.join(directory, 'question-bank.sqlite'));
  const server = createInterviewerServer({
    adminAuth: new AdminAuth('test-password'),
    questionBank,
  });
  t.after(async () => {
    if (server.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
    questionBank.close();
    await fs.rm(directory, { recursive: true, force: true });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const deepLinkResponse = await fetch(`${origin}/admin/questions`);
  assert.equal(deepLinkResponse.status, 200);
  assert.match(deepLinkResponse.headers.get('content-type'), /text\/html/);
  assert.match(await deepLinkResponse.text(), /data-app-route/);

  const bootstrapResponse = await fetch(`${origin}/vendor/bootstrap/css/bootstrap.min.css`);
  assert.equal(bootstrapResponse.status, 200);
  assert.match(bootstrapResponse.headers.get('content-type'), /text\/css/);
  assert.match(await bootstrapResponse.text(), /\.btn-primary/);

  const unknownPageResponse = await fetch(`${origin}/not-a-route`);
  assert.equal(unknownPageResponse.status, 404);

  const unauthenticatedResponse = await fetch(`${origin}/api/question-bank`);
  assert.equal(unauthenticatedResponse.status, 401);

  const rejectedLogin = await fetch(`${origin}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ username: 'admin', password: 'wrong-password' }),
  });
  assert.equal(rejectedLogin.status, 401);

  const loginResponse = await fetch(`${origin}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ username: 'admin', password: 'test-password' }),
  });
  assert.equal(loginResponse.status, 200);
  const sessionCookie = loginResponse.headers.get('set-cookie').split(';', 1)[0];
  assert.match(loginResponse.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);

  const bankResponse = await fetch(`${origin}/api/question-bank`, {
    headers: { Cookie: sessionCookie },
  });
  assert.equal(bankResponse.status, 200);
  assert.ok((await bankResponse.json()).questions.length > 0);

  const forgedRoleResponse = await fetch(`${origin}/api/question-bank`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Demo-Role': 'admin',
      Origin: origin,
    },
    body: JSON.stringify({}),
  });
  assert.equal(forgedRoleResponse.status, 401);

  const csrfResponse = await fetch(`${origin}/api/question-bank`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: sessionCookie,
      Origin: 'http://attacker.invalid',
    },
    body: JSON.stringify({}),
  });
  assert.equal(csrfResponse.status, 403);

  const logoutResponse = await fetch(`${origin}/api/admin/logout`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, Origin: origin },
  });
  assert.equal(logoutResponse.status, 200);
  const loggedOutResponse = await fetch(`${origin}/api/question-bank`, {
    headers: { Cookie: sessionCookie },
  });
  assert.equal(loggedOutResponse.status, 401);
});
