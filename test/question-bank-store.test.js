const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { QuestionBankStore } = require('../src/question-bank-store');

async function withTemporaryStore(callback) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'job-agent-question-bank-'));
  try {
    await callback(new QuestionBankStore(path.join(directory, 'question-bank.json')));
  } finally {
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

    const reloaded = new QuestionBankStore(store.filePath);
    assert.ok((await reloaded.list()).some((item) => item.id === created.id && item.question === updated.question));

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
