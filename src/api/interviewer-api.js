const {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_LIFETIME_MS,
  AdminAuthError,
} = require('../admin-auth');
const {
  InterviewModelError,
  evaluateAnswer,
  experienceLabels,
  generateQuestions,
  generateReport,
  getModelStatus,
  MAX_QUESTION_COUNT,
  MIN_QUESTION_COUNT,
  roleLabels,
} = require('../interviewer-model');
const { QuestionBankError } = require('../question-bank-store');

const maxRequestBytes = 80 * 1024;
const answerLengths = ['short', 'long', 'one-line', 'one-word', 'true-false'];

class ApiError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
  }
}

function sendJson(response, statusCode, data) {
  response.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(JSON.stringify(data));
}

async function readJsonBody(request) {
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    totalBytes += chunk.length;
    if (totalBytes > maxRequestBytes) {
      throw new ApiError('Request body is too large.', 413);
    }
    chunks.push(chunk);
  }

  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ApiError('Request body must be valid JSON.', 400);
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError('Request body must be a JSON object.', 400);
  }
  return body;
}

function requiredText(value, field, maxLength) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maxLength) {
    throw new ApiError(`${field} must be a non-empty string of at most ${maxLength} characters.`, 400);
  }
  return value.trim();
}

function hasKey(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function validateAnswerRequest(body) {
  const question = body.question;
  if (!question || typeof question !== 'object' || Array.isArray(question)) {
    throw new ApiError('Question details are required.', 400);
  }
  if (!Array.isArray(question.rubric) || question.rubric.length < 3 || question.rubric.length > 6) {
    throw new ApiError('Question rubric must contain between 3 and 6 items.', 400);
  }
  if (!['easy', 'moderate', 'difficult'].includes(question.difficulty)
      || !answerLengths.includes(question.answerLength)) {
    throw new ApiError('Question must include a supported difficulty and answer length.', 400);
  }
  const rubric = question.rubric.map((item) => requiredText(item, 'Rubric item', 240));
  return {
    question: requiredText(question.prompt, 'Question', 400),
    focus: requiredText(question.focus, 'Question focus', 180),
    rubric,
    difficulty: question.difficulty,
    answerLength: question.answerLength,
    answer: requiredText(body.answer, 'Answer', 8000),
  };
}

function validateTextList(value, field, minimum, maximum, maxLength) {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum) {
    throw new ApiError(`${field} must contain between ${minimum} and ${maximum} items.`, 400);
  }
  return value.map((item) => requiredText(item, field, maxLength));
}

function validateReportRequest(body) {
  if (!hasKey(roleLabels, body.role) || !hasKey(experienceLabels, body.experience)) {
    throw new ApiError('Choose a supported interview focus and experience level.', 400);
  }
  if (!['easy', 'moderate', 'difficult'].includes(body.difficulty)
      || !answerLengths.includes(body.answerLength)) {
    throw new ApiError('Choose a supported question difficulty and answer length.', 400);
  }
  if (!Array.isArray(body.answers) || body.answers.length < 1 || body.answers.length > MAX_QUESTION_COUNT) {
    throw new ApiError(`Provide between 1 and ${MAX_QUESTION_COUNT} completed answers to generate a report.`, 400);
  }
  const answers = body.answers.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new ApiError('Report contains an invalid answer.', 400);
    }
    if (!item.evaluation || typeof item.evaluation !== 'object' || Array.isArray(item.evaluation)) {
      throw new ApiError('Each report answer must include its model evaluation.', 400);
    }
    const score = item.evaluation.score;
    if (!Number.isInteger(score) || score < 0 || score > 5) {
      throw new ApiError('Answer score must be an integer from 0 to 5.', 400);
    }
    return {
      question: requiredText(item.question, 'Question', 400),
      answer: requiredText(item.answer, 'Answer', 8000),
      evaluation: {
        score,
        summary: requiredText(item.evaluation.summary, 'Answer assessment', 1200),
        strengths: validateTextList(item.evaluation.strengths, 'Answer strengths', 1, 3, 300),
        improvements: validateTextList(item.evaluation.improvements, 'Answer improvements', 1, 3, 300),
      },
    };
  });
  return {
    role: roleLabels[body.role],
    experience: experienceLabels[body.experience],
    difficulty: body.difficulty,
    answerLength: body.answerLength,
    answers,
  };
}

function getAdminSessionId(request) {
  const cookies = (request.headers.cookie || '').split(';');
  for (const cookie of cookies) {
    const separator = cookie.indexOf('=');
    if (separator === -1) {
      continue;
    }
    if (cookie.slice(0, separator).trim() === ADMIN_SESSION_COOKIE) {
      return cookie.slice(separator + 1).trim();
    }
  }
  return '';
}

function requireAdminSession(request, auth) {
  if (!auth.isAuthenticated(getAdminSessionId(request))) {
    throw new ApiError('Sign in as Admin to access the question bank.', 401);
  }
}

function requireSameOrigin(request) {
  let origin;
  let expectedOrigin;
  try {
    origin = new URL(request.headers.origin).origin;
    expectedOrigin = new URL(`http://${request.headers.host}`).origin;
  } catch {
    throw new ApiError('This request must come from the interviewer app.', 403);
  }
  if (origin !== expectedOrigin) {
    throw new ApiError('This request must come from the interviewer app.', 403);
  }
}

async function handleQuestionBankItem(request, response, pathname, auth, bankStore) {
  const encodedId = pathname.slice('/api/question-bank/'.length);
  let id;
  try {
    id = decodeURIComponent(encodedId);
  } catch {
    throw new ApiError('Invalid question ID.', 400);
  }
  if (!id || id.includes('/')) {
    throw new ApiError('Invalid question ID.', 400);
  }
  requireAdminSession(request, auth);
  if (request.method === 'PUT' || request.method === 'DELETE') {
    requireSameOrigin(request);
  }
  if (request.method === 'PUT') {
    const body = await readJsonBody(request);
    sendJson(response, 200, { question: await bankStore.update(id, body) });
    return;
  }
  if (request.method === 'DELETE') {
    await bankStore.delete(id);
    sendJson(response, 200, { deleted: true });
    return;
  }
  response.writeHead(405, { Allow: 'PUT, DELETE' });
  response.end('Method not allowed');
}

async function handleApiRequest(request, response, pathname, dependencies) {
  const { adminAuth: auth, questionBank: bankStore } = dependencies;
  if (pathname === '/api/admin/session' && request.method === 'GET') {
    sendJson(response, 200, { authenticated: auth.isAuthenticated(getAdminSessionId(request)) });
    return;
  }

  if (pathname === '/api/admin/login' && request.method === 'POST') {
    requireSameOrigin(request);
    const body = await readJsonBody(request);
    const sessionId = auth.login(body.username, body.password);
    response.setHeader(
      'Set-Cookie',
      `${ADMIN_SESSION_COOKIE}=${sessionId}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ADMIN_SESSION_LIFETIME_MS / 1000}`,
    );
    sendJson(response, 200, { authenticated: true });
    return;
  }

  if (pathname === '/api/admin/logout' && request.method === 'POST') {
    requireSameOrigin(request);
    auth.logout(getAdminSessionId(request));
    response.setHeader('Set-Cookie', `${ADMIN_SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
    sendJson(response, 200, { authenticated: false });
    return;
  }

  if (pathname === '/api/status' && request.method === 'GET') {
    sendJson(response, 200, await getModelStatus());
    return;
  }

  if (request.method !== 'POST') {
    if (pathname === '/api/question-bank' && request.method === 'GET') {
      requireAdminSession(request, auth);
      sendJson(response, 200, { questions: await bankStore.list() });
      return;
    }
    if (pathname.startsWith('/api/question-bank/')) {
      await handleQuestionBankItem(request, response, pathname, auth, bankStore);
      return;
    }
    response.writeHead(405, { Allow: 'GET, POST, PUT, DELETE' });
    response.end('Method not allowed');
    return;
  }

  if (pathname === '/api/question-bank') {
    requireAdminSession(request, auth);
    requireSameOrigin(request);
    const body = await readJsonBody(request);
    sendJson(response, 201, { question: await bankStore.create(body) });
    return;
  }

  const body = await readJsonBody(request);
  if (pathname === '/api/interview/start') {
    if (!hasKey(roleLabels, body.role)
        || !hasKey(experienceLabels, body.experience)
        || !['easy', 'moderate', 'difficult'].includes(body.difficulty)
        || !answerLengths.includes(body.answerLength)
        || !Number.isInteger(body.questionCount)
        || body.questionCount < MIN_QUESTION_COUNT
        || body.questionCount > MAX_QUESTION_COUNT) {
      throw new ApiError(`Choose a supported focus, experience level, difficulty, answer length, and a question count from ${MIN_QUESTION_COUNT} to ${MAX_QUESTION_COUNT}.`, 400);
    }
    sendJson(response, 200, await generateQuestions(body.role, body.experience, body.difficulty, body.answerLength, body.questionCount));
    return;
  }
  if (pathname === '/api/interview/evaluate') {
    sendJson(response, 200, await evaluateAnswer(validateAnswerRequest(body)));
    return;
  }
  if (pathname === '/api/interview/report') {
    sendJson(response, 200, await generateReport(validateReportRequest(body)));
    return;
  }

  sendJson(response, 404, { error: 'API route not found.' });
}

function isApiError(error) {
  return error instanceof ApiError
    || error instanceof InterviewModelError
    || error instanceof QuestionBankError
    || error instanceof AdminAuthError;
}

module.exports = {
  handleApiRequest,
  isApiError,
  sendJson,
};
