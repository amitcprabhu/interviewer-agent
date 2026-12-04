const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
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
} = require('./interviewer-model');
const {
  QuestionBankError,
  QuestionBankStore,
} = require('./question-bank-store');

const publicDirectory = path.resolve(__dirname, '..', 'public');
const questionBank = new QuestionBankStore(path.resolve(__dirname, '..', 'data', 'question-bank.json'));
const maxRequestBytes = 80 * 1024;
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

class RequestError extends Error {
  constructor(message, statusCode) {
    super(message);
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
      throw new RequestError('Request body is too large.', 413);
    }
    chunks.push(chunk);
  }

  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError('Request body must be valid JSON.', 400);
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new RequestError('Request body must be a JSON object.', 400);
  }
  return body;
}

function requiredText(value, field, maxLength) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maxLength) {
    throw new RequestError(`${field} must be a non-empty string of at most ${maxLength} characters.`, 400);
  }
  return value.trim();
}

function hasKey(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function validateAnswerRequest(body) {
  const question = body.question;
  if (!question || typeof question !== 'object' || Array.isArray(question)) {
    throw new RequestError('Question details are required.', 400);
  }
  if (!Array.isArray(question.rubric) || question.rubric.length < 3 || question.rubric.length > 6) {
    throw new RequestError('Question rubric must contain between 3 and 6 items.', 400);
  }
  if (!['easy', 'moderate', 'difficult'].includes(question.difficulty)
      || !['short', 'long'].includes(question.answerLength)) {
    throw new RequestError('Question must include a supported difficulty and answer length.', 400);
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

function validateReportRequest(body) {
  if (!hasKey(roleLabels, body.role) || !hasKey(experienceLabels, body.experience)) {
    throw new RequestError('Choose a supported interview focus and experience level.', 400);
  }
  if (!['easy', 'moderate', 'difficult'].includes(body.difficulty)
      || !['short', 'long'].includes(body.answerLength)) {
    throw new RequestError('Choose a supported question difficulty and answer length.', 400);
  }
  if (!Array.isArray(body.answers) || body.answers.length < 1 || body.answers.length > 5) {
    throw new RequestError('At least one completed answer is required to generate a report.', 400);
  }
  const answers = body.answers.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new RequestError('Report contains an invalid answer.', 400);
    }
    if (!item.evaluation || typeof item.evaluation !== 'object' || Array.isArray(item.evaluation)) {
      throw new RequestError('Each report answer must include its model evaluation.', 400);
    }
    const score = item.evaluation.score;
    if (!Number.isInteger(score) || score < 0 || score > 5) {
      throw new RequestError('Answer score must be an integer from 0 to 5.', 400);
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

function validateTextList(value, field, minimum, maximum, maxLength) {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum) {
    throw new RequestError(`${field} must contain between ${minimum} and ${maximum} items.`, 400);
  }
  return value.map((item) => requiredText(item, field, maxLength));
}

async function handleApiRequest(request, response, pathname) {
  if (pathname === '/api/status' && request.method === 'GET') {
    sendJson(response, 200, await getModelStatus());
    return;
  }

  if (request.method !== 'POST') {
    if (pathname === '/api/question-bank' && request.method === 'GET') {
      sendJson(response, 200, { questions: await questionBank.list() });
      return;
    }
    if (pathname.startsWith('/api/question-bank/')) {
      await handleQuestionBankItem(request, response, pathname);
      return;
    }
    response.writeHead(405, { Allow: 'GET, POST, PUT, DELETE' });
    response.end('Method not allowed');
    return;
  }

  if (pathname === '/api/question-bank') {
    requireAdminRole(request);
    const body = await readJsonBody(request);
    sendJson(response, 201, { question: await questionBank.create(body) });
    return;
  }

  const body = await readJsonBody(request);
  if (pathname === '/api/interview/start') {
    if (!hasKey(roleLabels, body.role)
        || !hasKey(experienceLabels, body.experience)
        || !['easy', 'moderate', 'difficult'].includes(body.difficulty)
        || !['short', 'long'].includes(body.answerLength)
        || !Number.isInteger(body.questionCount)
        || body.questionCount < MIN_QUESTION_COUNT
        || body.questionCount > MAX_QUESTION_COUNT) {
      throw new RequestError(`Choose a supported focus, experience level, difficulty, answer length, and a question count from ${MIN_QUESTION_COUNT} to ${MAX_QUESTION_COUNT}.`, 400);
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

function requireAdminRole(request) {
  if (request.headers['x-demo-role'] !== 'admin') {
    throw new RequestError('Select the Admin demo role to manage the question bank.', 403);
  }
}

async function handleQuestionBankItem(request, response, pathname) {
  const encodedId = pathname.slice('/api/question-bank/'.length);
  let id;
  try {
    id = decodeURIComponent(encodedId);
  } catch {
    throw new RequestError('Invalid question ID.', 400);
  }
  if (!id || id.includes('/')) {
    throw new RequestError('Invalid question ID.', 400);
  }
  requireAdminRole(request);
  if (request.method === 'PUT') {
    const body = await readJsonBody(request);
    sendJson(response, 200, { question: await questionBank.update(id, body) });
    return;
  }
  if (request.method === 'DELETE') {
    await questionBank.delete(id);
    sendJson(response, 200, { deleted: true });
    return;
  }
  response.writeHead(405, { Allow: 'PUT, DELETE' });
  response.end('Method not allowed');
}

async function handleRequest(request, response) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
  } catch {
    response.writeHead(400);
    response.end('Bad request');
    return;
  }

  if (pathname.startsWith('/api/')) {
    await handleApiRequest(request, response, pathname);
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' });
    response.end('Method not allowed');
    return;
  }

  if (pathname === '/') {
    pathname = '/index.html';
  }

  const filePath = path.resolve(publicDirectory, `.${pathname}`);
  const relativePath = path.relative(publicDirectory, filePath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    response.writeHead(404);
    response.end('Not found');
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      response.writeHead(error.code === 'ENOENT' ? 404 : 500);
      response.end(error.code === 'ENOENT' ? 'Not found' : 'Unable to read file');
      return;
    }

    response.writeHead(200, {
      'Content-Type': contentTypes[path.extname(filePath)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
    });
    response.end(request.method === 'HEAD' ? undefined : content);
  });
}

const server = http.createServer((request, response) => {
  handleRequest(request, response).catch((error) => {
    if (error instanceof RequestError || error instanceof InterviewModelError || error instanceof QuestionBankError) {
      sendJson(response, error.statusCode, { error: error.message });
      return;
    }
    console.error('Interviewer request failed:', error);
    sendJson(response, 500, { error: 'The interviewer could not complete this request.' });
  });
});

const port = Number(process.env.PORT) || 4173;
server.listen(port, '127.0.0.1', () => {
  console.log(`AI interviewer is running at http://127.0.0.1:${port} (Ollama model: ${process.env.OLLAMA_MODEL || 'qwen3:4b'})`);
});

server.on('error', (error) => {
  console.error(`Unable to start the interviewer server: ${error.message}`);
  process.exitCode = 1;
});
