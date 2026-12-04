const http = require('node:http');
const path = require('node:path');
const { AdminAuth } = require('./admin-auth');
const { AdminCredentialStore } = require('./admin-credential-store');
const { handleApiRequest, isApiError, sendJson } = require('./api/interviewer-api');
const { serveWebRequest } = require('./web/static-server');
const { QuestionBankStore } = require('./question-bank-store');

const databasePath = path.resolve(__dirname, '..', 'data', 'question-bank.sqlite');
const questionBank = new QuestionBankStore(databasePath);
const adminCredentialStore = new AdminCredentialStore(databasePath);

function handleRequest(request, response, dependencies) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
  } catch {
    response.writeHead(400);
    response.end('Bad request');
    return;
  }

  if (pathname.startsWith('/api/')) {
    handleApiRequest(request, response, pathname, dependencies).catch((error) => {
      if (isApiError(error)) {
        sendJson(response, error.statusCode, { error: error.message });
        return;
      }
      console.error('Interviewer API request failed:', error);
      sendJson(response, 500, { error: 'The interviewer could not complete this request.' });
    });
    return;
  }

  serveWebRequest(request, response, pathname);
}

function createInterviewerServer(options = {}) {
  const dependencies = {
    adminAuth: options.adminAuth || new AdminAuth(process.env.ADMIN_PASSWORD, adminCredentialStore),
    questionBank: options.questionBank || questionBank,
  };
  return http.createServer((request, response) => {
    handleRequest(request, response, dependencies);
  });
}

function startServer() {
  const server = createInterviewerServer();
  const port = Number(process.env.PORT) || 4173;
  server.listen(port, '127.0.0.1', () => {
    console.log(`AI interviewer is running at http://127.0.0.1:${port} (Ollama model: ${process.env.OLLAMA_MODEL || 'qwen3:4b'})`);
  });

  server.on('error', (error) => {
    console.error(`Unable to start the interviewer server: ${error.message}`);
    process.exitCode = 1;
  });
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = {
  createInterviewerServer,
  startServer,
};
