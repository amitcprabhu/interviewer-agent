const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const seedQuestions = require('./question-bank-seed');

const roles = ['java', 'javascript', 'python', 'backend', 'system-design', 'playwright', 'oop'];
const difficulties = ['easy', 'moderate', 'difficult'];
const answerLengths = ['short', 'long'];
const migratedFocuses = ['playwright', 'oop'];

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

function questionFromRow(row) {
  return {
    id: row.id,
    role: row.role,
    difficulty: row.difficulty,
    answerLength: row.answer_length,
    topic: row.topic,
    question: row.question,
    sampleAnswer: row.sample_answer,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

class QuestionBankStore {
  constructor(databasePath, legacyJsonPath) {
    this.databasePath = databasePath;
    this.legacyJsonPath = legacyJsonPath || databasePath.replace(/\.sqlite$/i, '.json');
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    this.database = new DatabaseSync(databasePath);
    this.database.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS question_bank_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS questions (
        id TEXT PRIMARY KEY,
        role TEXT NOT NULL,
        difficulty TEXT NOT NULL,
        answer_length TEXT NOT NULL,
        topic TEXT NOT NULL,
        question TEXT NOT NULL,
        sample_answer TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    this.initialized = false;
  }

  async load() {
    this.initialize();
    return this.readQuestions();
  }

  initialize() {
    if (this.initialized) {
      return;
    }

    try {
      const marker = this.database.prepare(
        'SELECT value FROM question_bank_meta WHERE key = ?',
      ).get('initialized');
      if (!marker) {
        this.migrateInitialData();
      }
      this.addMissingFocusSeeds();
      this.initialized = true;
    } catch (error) {
      if (error instanceof QuestionBankError) {
        throw error;
      }
      throw new QuestionBankError(`Unable to initialize SQLite question bank: ${error.message}`, 500);
    }
  }

  migrateInitialData() {
    let questions;
    if (fs.existsSync(this.legacyJsonPath)) {
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(this.legacyJsonPath, 'utf8'));
      } catch (error) {
        throw new QuestionBankError(`Unable to migrate question bank JSON: ${error.message}`, 500);
      }
      if (!Array.isArray(parsed)) {
        throw new QuestionBankError('Unable to migrate question bank JSON: the file must contain an array.', 500);
      }
      questions = parsed.map((item) => {
        const validated = validateQuestion(item);
        if (typeof item.id !== 'string' || item.id.length === 0 || item.id.length > 100) {
          throw new QuestionBankError('Unable to migrate question bank JSON: an item has an invalid ID.', 500);
        }
        return {
          ...validated,
          id: item.id,
          createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
          updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : '',
        };
      });
    } else {
      const timestamp = new Date().toISOString();
      questions = seedQuestions.map((item) => ({
        ...item,
        id: randomUUID(),
        createdAt: timestamp,
        updatedAt: timestamp,
      }));
    }

    this.database.exec('BEGIN IMMEDIATE');
    try {
      questions.forEach((question) => this.insertQuestion(question));
      this.database.prepare(
        'INSERT INTO question_bank_meta (key, value) VALUES (?, ?)',
      ).run('initialized', 'true');
      this.database.exec('COMMIT');
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  addMissingFocusSeeds() {
    const existing = this.database.prepare(
      'SELECT role, question FROM questions WHERE role IN (?, ?)',
    ).all(...migratedFocuses);
    const existingQuestions = new Set(existing.map((item) => `${item.role}:${item.question}`));
    const timestamp = new Date().toISOString();
    const additions = seedQuestions.filter((item) => (
      migratedFocuses.includes(item.role)
      && !existingQuestions.has(`${item.role}:${item.question}`)
    ));

    if (!additions.length) {
      return;
    }

    this.database.exec('BEGIN IMMEDIATE');
    try {
      additions.forEach((item) => this.insertQuestion({
        ...item,
        id: randomUUID(),
        createdAt: timestamp,
        updatedAt: timestamp,
      }));
      this.database.exec('COMMIT');
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  insertQuestion(question) {
    this.database.prepare(`
      INSERT INTO questions (
        id, role, difficulty, answer_length, topic, question, sample_answer, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      question.id,
      question.role,
      question.difficulty,
      question.answerLength,
      question.topic,
      question.question,
      question.sampleAnswer,
      question.createdAt,
      question.updatedAt,
    );
  }

  readQuestions() {
    return this.database.prepare('SELECT * FROM questions ORDER BY rowid').all().map(questionFromRow);
  }

  async list() {
    await this.load();
    return this.readQuestions();
  }

  async create(input) {
    await this.load();
    const now = new Date().toISOString();
    const record = { ...validateQuestion(input), id: randomUUID(), createdAt: now, updatedAt: now };
    this.insertQuestion(record);
    return { ...record };
  }

  async update(id, input) {
    await this.load();
    const currentRow = this.database.prepare('SELECT * FROM questions WHERE id = ?').get(id);
    if (!currentRow) {
      throw new QuestionBankError('Question not found.', 404);
    }
    const updated = {
      ...validateQuestion(input),
      id,
      createdAt: currentRow.created_at,
      updatedAt: new Date().toISOString(),
    };
    this.database.prepare(`
      UPDATE questions
      SET role = ?, difficulty = ?, answer_length = ?, topic = ?, question = ?,
          sample_answer = ?, updated_at = ?
      WHERE id = ?
    `).run(
      updated.role,
      updated.difficulty,
      updated.answerLength,
      updated.topic,
      updated.question,
      updated.sampleAnswer,
      updated.updatedAt,
      id,
    );
    return { ...updated };
  }

  async delete(id) {
    await this.load();
    const result = this.database.prepare('DELETE FROM questions WHERE id = ?').run(id);
    if (result.changes === 0) {
      throw new QuestionBankError('Question not found.', 404);
    }
    return { deleted: true };
  }

  close() {
    this.database.close();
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
