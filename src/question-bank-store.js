const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const seedQuestions = require('./question-bank-seed');

const roles = ['java', 'javascript', 'python', 'backend', 'system-design', 'playwright', 'oop'];
const difficulties = ['easy', 'moderate', 'difficult'];
const answerLengths = ['short', 'long'];

class QuestionBankError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.name = 'QuestionBankError';
    this.statusCode = statusCode;
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateQuestion(input) {
  if (!isRecord(input)) {
    throw new QuestionBankError('Question must be a JSON object.', 400);
  }
  if (!roles.includes(input.role)) {
    throw new QuestionBankError('Choose a supported interview focus.', 400);
  }
  if (!difficulties.includes(input.difficulty)) {
    throw new QuestionBankError('Choose easy, moderate, or difficult.', 400);
  }
  if (!answerLengths.includes(input.answerLength)) {
    throw new QuestionBankError('Choose short or long answer format.', 400);
  }

  const topic = requireText(input.topic, 'Topic', 80);
  const question = requireText(input.question, 'Question', 500);
  const sampleAnswer = requireText(input.sampleAnswer, 'Sample answer', 4000);
  return { role: input.role, difficulty: input.difficulty, answerLength: input.answerLength, topic, question, sampleAnswer };
}

function requireText(value, field, maxLength) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maxLength) {
    throw new QuestionBankError(`${field} must be a non-empty string of at most ${maxLength} characters.`, 400);
  }
  return value.trim();
}

class QuestionBankStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.questions = null;
    this.loadPromise = null;
    this.mutationQueue = Promise.resolve();
  }

  async load() {
    if (this.questions) {
      return this.questions;
    }
    if (!this.loadPromise) {
      this.loadPromise = this.readFromDisk();
    }
    try {
      return await this.loadPromise;
    } finally {
      this.loadPromise = null;
    }
  }

  async readFromDisk() {
    try {
      const contents = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(contents);
      if (!Array.isArray(parsed)) {
        throw new Error('Question bank file must contain an array.');
      }
      this.questions = parsed.map((item) => {
        const question = validateQuestion(item);
        if (typeof item.id !== 'string' || item.id.length > 100) {
          throw new Error('Question bank item has an invalid ID.');
        }
        return { ...question, id: item.id, createdAt: item.createdAt || '', updatedAt: item.updatedAt || '' };
      });
      const newFocuses = ['playwright', 'oop'];
      const existingQuestions = new Set(
        this.questions
          .filter((item) => newFocuses.includes(item.role))
          .map((item) => `${item.role}:${item.question}`),
      );
      const timestamp = new Date().toISOString();
      const additions = seedQuestions
        .filter((item) => newFocuses.includes(item.role) && !existingQuestions.has(`${item.role}:${item.question}`))
        .map((item) => ({
          ...item,
          id: randomUUID(),
          createdAt: timestamp,
          updatedAt: timestamp,
        }));
      if (additions.length > 0) {
        this.questions.push(...additions);
        await this.writeToDisk(this.questions);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw new QuestionBankError(`Unable to load question bank: ${error.message}`, 500);
      }
      const timestamp = new Date().toISOString();
      this.questions = seedQuestions.map((item) => ({
        ...item,
        id: randomUUID(),
        createdAt: timestamp,
        updatedAt: timestamp,
      }));
      await this.writeToDisk(this.questions);
    }
    return this.questions;
  }

  async writeToDisk(questions) {
    const directory = path.dirname(this.filePath);
    await fs.mkdir(directory, { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporaryPath, `${JSON.stringify(questions, null, 2)}\n`, 'utf8');
      await fs.rename(temporaryPath, this.filePath);
    } catch (error) {
      await fs.rm(temporaryPath, { force: true });
      throw new QuestionBankError(`Unable to save question bank: ${error.message}`, 500);
    }
  }

  async list() {
    const questions = await this.load();
    return questions.map((item) => ({ ...item }));
  }

  async create(input) {
    return this.mutate(async (questions) => {
      const now = new Date().toISOString();
      const record = { ...validateQuestion(input), id: randomUUID(), createdAt: now, updatedAt: now };
      questions.push(record);
      return { next: questions, result: { ...record } };
    });
  }

  async update(id, input) {
    return this.mutate(async (questions) => {
      const index = questions.findIndex((question) => question.id === id);
      if (index === -1) {
        throw new QuestionBankError('Question not found.', 404);
      }
      const current = questions[index];
      const updated = {
        ...validateQuestion(input),
        id,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
      };
      const next = [...questions];
      next[index] = updated;
      return { next, result: { ...updated } };
    });
  }

  async delete(id) {
    return this.mutate(async (questions) => {
      const next = questions.filter((question) => question.id !== id);
      if (next.length === questions.length) {
        throw new QuestionBankError('Question not found.', 404);
      }
      return { next, result: { deleted: true } };
    });
  }

  async mutate(operation) {
    const result = this.mutationQueue.then(async () => {
      const current = await this.load();
      const { next, result: operationResult } = await operation(current.map((item) => ({ ...item })));
      await this.writeToDisk(next);
      this.questions = next;
      return operationResult;
    });
    this.mutationQueue = result.then(() => undefined, () => undefined);
    return result;
  }
}

module.exports = {
  answerLengths,
  difficulties,
  roles,
  QuestionBankError,
  QuestionBankStore,
  validateQuestion,
};
