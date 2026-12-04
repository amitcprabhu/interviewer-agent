const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { QuestionBankStore } = require('../src/question-bank-store');

async function withTemporaryStore(callback) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'job-agent-question-bank-'));
  const store = new QuestionBankStore(path.join(directory, 'question-bank.sqlite'));
  try {
    await callback(store);
  } finally {
    store.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
}

function question(overrides) {
  return {
    role: 'java',
    difficulty: 'easy',
    answerLength: 'short',
    topic: 'Java basics',
    question: 'What is a reference type?',
    sampleAnswer: 'It refers to an object.',
    ...overrides,
  };
}

test('seeds a useful bank that covers all difficulty and answer-length filters', async () => {
  await withTemporaryStore(async (store) => {
    const questions = await store.list();
    assert.ok(questions.length >= 12);
    for (const difficulty of ['easy', 'moderate', 'difficult']) {
      assert.ok(questions.some((item) => item.difficulty === difficulty));
    }
    for (const answerLength of ['short', 'long']) {
      assert.ok(questions.some((item) => item.answerLength === answerLength));
    }
    const playwrightQuestions = questions.filter((item) => item.role === 'playwright');
    assert.equal(playwrightQuestions.length, 12);
    assert.ok(playwrightQuestions.every((item) => /playwright/i.test(`${item.topic} ${item.question} ${item.sampleAnswer}`)));
    const oopQuestions = questions.filter((item) => item.role === 'oop');
    assert.equal(oopQuestions.length, 27);
    assert.ok(oopQuestions.every((item) => item.difficulty === 'easy'));
  });
});

test('adds missing Playwright and OOP defaults to an existing bank without replacing saved questions', async () => {
  await withTemporaryStore(async (store) => {
    await fs.writeFile(store.legacyJsonPath, JSON.stringify([{
      ...question(),
      id: 'existing-question',
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    }]), 'utf8');

    const questions = await store.list();
    assert.equal(questions.length, 40);
    assert.ok(questions.some((item) => item.id === 'existing-question'));
    assert.equal(questions.filter((item) => item.role === 'playwright').length, 12);
    assert.equal(questions.filter((item) => item.role === 'oop').length, 27);

    const reloadedStore = new QuestionBankStore(store.databasePath);
    const reloaded = await reloadedStore.list();
    assert.equal(reloaded.filter((item) => item.role === 'playwright').length, 12);
    assert.equal(reloaded.filter((item) => item.role === 'oop').length, 27);
    reloadedStore.close();
  });
});

test('creates, edits, deletes, and persists question-bank entries', async () => {
  await withTemporaryStore(async (store) => {
    const created = await store.create(question({ question: 'What is polymorphism?' }));
    assert.equal(created.question, 'What is polymorphism?');

    const updated = await store.update(created.id, question({
      difficulty: 'moderate',
      answerLength: 'long',
      question: 'Explain polymorphism and give an example.',
    }));
    assert.equal(updated.difficulty, 'moderate');
    assert.equal(updated.answerLength, 'long');

    const reloaded = new QuestionBankStore(store.databasePath);
    assert.ok((await reloaded.list()).some((item) => item.id === created.id && item.question === updated.question));
    reloaded.close();

    await store.delete(created.id);
    assert.ok(!(await store.list()).some((item) => item.id === created.id));
  });
});

test('rejects invalid bank categories and missing update IDs', async () => {
  await withTemporaryStore(async (store) => {
    await assert.rejects(store.create(question({ difficulty: 'expert' })), /Choose easy, moderate, or difficult/);
    await assert.rejects(store.create(question({ answerLength: 'essay' })), /Choose short or long/);
    await assert.rejects(store.update('missing-id', question()), /Question not found/);
  });
});
