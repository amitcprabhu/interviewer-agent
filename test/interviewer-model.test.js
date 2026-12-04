const test = require('node:test');
const assert = require('node:assert/strict');
const {
  roleLabels,
  validateEvaluation,
  validateQuestions,
  validateReport,
} = require('../src/interviewer-model');

test('exposes Playwright automation as a supported interview focus', () => {
  assert.match(roleLabels.playwright, /Playwright.*framework/);
});

test('exposes basic OOP as a supported interview focus', () => {
  assert.match(roleLabels.oop, /object-oriented programming/i);
});

test('rejects generated Python or off-topic questions for the Basic OOP focus', () => {
  const questions = Array.from({ length: 5 }, (_, index) => ({
    prompt: `How do Python classes work? Example ${index + 1}`,
    focus: 'Classes',
    rubric: ['Correctness', 'Reasoning', 'Example'],
  }));

  assert.throws(() => validateQuestions({ questions }, 'oop'), /outside the language-agnostic Basic OOP focus/);
});

test('accepts five distinct generated questions by default', () => {
  const questions = Array.from({ length: 5 }, (_, index) => ({
    prompt: `Question ${index + 1}`,
    focus: 'Reasoning and trade-offs',
    rubric: ['Correctness', 'Reasoning', 'Trade-offs'],
  }));

  assert.equal(validateQuestions({ questions }).length, 5);
});

test('validates the requested question count instead of assuming five', () => {
  const questions = Array.from({ length: 3 }, (_, index) => ({
    prompt: `Question ${index + 1}`,
    focus: 'Reasoning and trade-offs',
    rubric: ['Correctness', 'Reasoning', 'Trade-offs'],
  }));

  assert.equal(validateQuestions({ questions }, undefined, 3).length, 3);
  assert.throws(() => validateQuestions({ questions: questions.slice(0, 2) }, undefined, 3), /3 valid questions/);
  assert.throws(() => validateQuestions({ questions }, undefined, 16), /between 1 and 15 questions/);
});

test('rejects duplicate or incomplete generated questions', () => {
  const duplicateQuestions = Array.from({ length: 5 }, () => ({
    prompt: 'Repeated question',
    focus: 'Reasoning',
    rubric: ['Correctness', 'Reasoning', 'Trade-offs'],
  }));

  assert.throws(() => validateQuestions({ questions: duplicateQuestions }), /duplicate questions/);
  assert.throws(() => validateQuestions({ questions: duplicateQuestions.slice(0, 4) }, undefined, 5), /5 valid questions/);
});

test('rejects out-of-range model scores instead of returning misleading feedback', () => {
  assert.throws(() => validateEvaluation({
    score: 6,
    summary: 'Assessment',
    strengths: ['Clear reasoning'],
    improvements: ['Add an example'],
    evidence: [],
  }), /invalid score/);
});

test('accepts a detailed model assessment without truncating its summary', () => {
  const summary = 'A'.repeat(700);
  const result = validateEvaluation({
    score: 3,
    summary,
    strengths: ['Clear examples'],
    improvements: ['Explain trade-offs'],
    evidence: [],
  });

  assert.equal(result.summary.length, 700);
});

test('validates and rounds the generated overall report score', () => {
  const report = validateReport({
    overall_score: 4.26,
    overall_feedback: 'Strong round.',
    summary: 'Good reasoning across the questions.',
    strengths: ['Sound fundamentals'],
    growth_areas: ['Discuss trade-offs'],
    recommendation: 'Practice one system design case.',
  });

  assert.equal(report.overall_score, 4.3);
});
