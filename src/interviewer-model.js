const AI_SERVICE_URL = (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const MODEL_NAME = process.env.OLLAMA_MODEL || 'qwen3:4b';
const REQUEST_TIMEOUT_MS = 120000;
const MIN_QUESTION_COUNT = 1;
const MAX_QUESTION_COUNT = 15;
const difficulties = ['easy', 'moderate', 'difficult'];
const answerLengths = ['short', 'long', 'one-line', 'one-word', 'true-false'];

const roleLabels = {
  java: 'Java engineering',
  javascript: 'JavaScript engineering',
  python: 'Python engineering',
  backend: 'backend and API engineering',
  'system-design': 'system design',
  playwright: 'Playwright browser automation with the Playwright Test framework',
  oop: 'basic object-oriented programming (OOP) concepts',
};

const experienceLabels = {
  early: 'early career, 0 to 2 years of experience; focus on fundamentals and common implementation tasks',
  mid: 'mid-level, 3 to 6 years of experience; focus on practical design, debugging, and trade-offs',
  senior: 'senior, 7 or more years of experience; focus on architecture, reliability, scale, and technical decision-making',
};

class InterviewModelError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.name = 'InterviewModelError';
    this.statusCode = statusCode;
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasKey(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function requireText(value, field, maxLength) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maxLength) {
    throw new InterviewModelError(`The local model returned an invalid ${field}. Please try again.`, 502);
  }
  return value.trim();
}

function requireTextList(value, field, minimum, maximum, maxLength) {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum) {
    throw new InterviewModelError(`The local model returned an invalid ${field}. Please try again.`, 502);
  }
  return value.map((item) => requireText(item, field, maxLength));
}

function validateQuestions(payload, role, questionCount = 5) {
  if (!Number.isInteger(questionCount) || questionCount < MIN_QUESTION_COUNT || questionCount > MAX_QUESTION_COUNT) {
    throw new InterviewModelError(`Choose between ${MIN_QUESTION_COUNT} and ${MAX_QUESTION_COUNT} questions.`, 400);
  }
  if (!isRecord(payload) || !Array.isArray(payload.questions) || payload.questions.length !== questionCount) {
    throw new InterviewModelError(`The local model did not return ${questionCount} valid questions. Please try again.`, 502);
  }

  const questions = payload.questions.map((question) => {
    if (!isRecord(question)) {
      throw new InterviewModelError('The local model returned an invalid question. Please try again.', 502);
    }
    return {
      prompt: requireText(question.prompt, 'question', 400),
      focus: requireText(question.focus, 'question focus', 180),
      rubric: requireTextList(question.rubric, 'question rubric', 3, 6, 240),
    };
  });

  if (new Set(questions.map((question) => question.prompt.toLowerCase())).size !== questions.length) {
    throw new InterviewModelError('The local model returned duplicate questions. Please try again.', 502);
  }
  if (role === 'oop') {
    const languageSpecificTerms = /\b(python|java|javascript|typescript|c\+\+|c#|ruby|php|kotlin|swift|go|rust)\b/i;
    const objectOrientedConcepts = /\b(class(?:es)?|object(?:s)?|encapsulation|abstraction|inheritance|polymorphism|constructor(?:s)?|access control|interface(?:s)?|composition|method(?:s)?|state|behavior|overload(?:ing)?|overrid(?:e|ing))\b/i;
    const isBasicOopQuestion = questions.every((question) => {
      const text = `${question.prompt} ${question.focus}`;
      return !languageSpecificTerms.test(text) && objectOrientedConcepts.test(text);
    });
    if (!isBasicOopQuestion) {
      throw new InterviewModelError('The local model returned questions outside the language-agnostic Basic OOP focus. Please try again.', 502);
    }
  }
  return questions;
}

function validateEvaluation(payload) {
  if (!isRecord(payload) || !Number.isInteger(payload.score) || payload.score < 0 || payload.score > 5) {
    throw new InterviewModelError('The local model returned an invalid score. Please try again.', 502);
  }
  return {
    score: payload.score,
    summary: requireText(payload.summary, 'evaluation summary', 1200),
    strengths: requireTextList(payload.strengths, 'strengths', 1, 3, 300),
    improvements: requireTextList(payload.improvements, 'improvement areas', 1, 3, 300),
    evidence: requireTextList(payload.evidence, 'evidence', 0, 3, 240),
  };
}

function validateReport(payload) {
  if (!isRecord(payload)
      || typeof payload.overall_score !== 'number'
      || !Number.isFinite(payload.overall_score)
      || payload.overall_score < 0
      || payload.overall_score > 5) {
    throw new InterviewModelError('The local model returned an invalid overall score. Please try again.', 502);
  }
  return {
    overall_score: Math.round(payload.overall_score * 10) / 10,
    overall_feedback: requireText(payload.overall_feedback, 'overall feedback', 500),
    summary: requireText(payload.summary, 'report summary', 1200),
    strengths: requireTextList(payload.strengths, 'report strengths', 1, 4, 300),
    growth_areas: requireTextList(payload.growth_areas, 'growth areas', 1, 4, 300),
    recommendation: requireText(payload.recommendation, 'recommendation', 500),
  };
}

async function aiServiceRequest(endpoint, payload, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetch(`${AI_SERVICE_URL}${endpoint}`, {
      method: payload ? 'POST' : 'GET',
      headers: payload ? { 'Content-Type': 'application/json' } : undefined,
      body: payload ? JSON.stringify(payload) : undefined,
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new InterviewModelError('The AI service took too long to respond. Try again.', 504);
    }
    throw new InterviewModelError(`The AI service is not responding at ${AI_SERVICE_URL}. Start the AI service and try again.`, 503);
  } finally {
    clearTimeout(timeout);
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new InterviewModelError('The AI service returned an unreadable response. Please try again.', 502);
  }
  if (!response.ok) {
    const detail = typeof data.detail === 'string'
      ? data.detail
      : typeof data.error === 'string'
        ? data.error
        : 'Unknown AI service error';
    throw new InterviewModelError(`AI service request failed: ${detail}`, response.status >= 500 ? 502 : response.status);
  }
  return data;
}

async function getModelStatus() {
  try {
    return await aiServiceRequest('/api/status', null, 5000);
  } catch (error) {
    if (!(error instanceof InterviewModelError)) {
      throw error;
    }
    return {
      ready: false,
      available: false,
      installed: false,
      model: MODEL_NAME,
      error: error.message,
    };
  }
}

async function generateQuestions(role, experience, difficulty, answerLength, questionCount) {
  if (!hasKey(roleLabels, role)
      || !hasKey(experienceLabels, experience)
      || !difficulties.includes(difficulty)
      || !answerLengths.includes(answerLength)
      || !Number.isInteger(questionCount)
      || questionCount < MIN_QUESTION_COUNT
      || questionCount > MAX_QUESTION_COUNT) {
    throw new InterviewModelError(`Choose a supported focus, experience level, difficulty, answer length, and a question count from ${MIN_QUESTION_COUNT} to ${MAX_QUESTION_COUNT}.`, 400);
  }
  const payload = await aiServiceRequest('/api/interview/start', {
    role,
    experience,
    difficulty,
    answerLength,
    questionCount,
  });
  return {
    questions: validateQuestions(payload, role, questionCount).map((question) => ({ ...question, difficulty, answerLength })),
    model: typeof payload.model === 'string' ? payload.model : MODEL_NAME,
    difficulty,
    answerLength,
    questionCount,
  };
}

async function evaluateAnswer(input) {
  const payload = await aiServiceRequest('/api/interview/evaluate', input);
  return {
    ...validateEvaluation(payload),
    model: typeof payload.model === 'string' ? payload.model : MODEL_NAME,
  };
}

async function generateReport(input) {
  const payload = await aiServiceRequest('/api/interview/report', input);
  return {
    ...validateReport(payload),
    model: typeof payload.model === 'string' ? payload.model : MODEL_NAME,
  };
}

module.exports = {
  InterviewModelError,
  MODEL_NAME,
  MIN_QUESTION_COUNT,
  MAX_QUESTION_COUNT,
  experienceLabels,
  generateQuestions,
  evaluateAnswer,
  generateReport,
  getModelStatus,
  roleLabels,
  validateEvaluation,
  validateQuestions,
  validateReport,
};
