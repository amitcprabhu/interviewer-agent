# AI Interview Assistant

This repository contains browser-based job-search tools and a voice-based technical interview practice application. The interviewer uses a local Ollama model through a FastAPI service, with LangChain structured outputs and LangGraph workflow routing for question generation, answer assessment, and final reports.

## AI interviewer

### Capabilities

- Candidate workspace and password-protected Admin workspace.
- Admin can browse and manage questions and sample answers across technical focuses.
- Includes a Basic OOP focus with 27 foundational questions.
- Candidates can start voice interviews without seeing the question bank.
- Voice-only interview sessions with 1 to 15 generated questions, per-question evaluation, and a final report. The default is five questions.
- Generated questions support short, long, one-line, one-word, and true-or-false answer styles.

### Architecture

```mermaid
flowchart TD
    Browser["Browser UI<br/>HTML, CSS, JavaScript, Bootstrap"]
    Voice["Browser speech APIs<br/>speech synthesis and recognition"]
    Server["Node.js HTTP server<br/>UI, admin, question bank"]
    AI["FastAPI AI service<br/>LangChain + LangGraph"]
    Bank["SQLite question bank<br/>data/question-bank.sqlite"]
    Ollama["Ollama API<br/>127.0.0.1:11434"]
    Model["Local LLM<br/>qwen3:4b by default"]

    Browser -->|"HTTP API requests"| Server
    Browser -->|"Speak prompts and feedback"| Voice
    Voice -->|"Transcribed answer"| Browser
    Server -->|"Read and update"| Bank
    Server -->|"Question, evaluation, and report workflows"| AI
    AI -->|"LangChain ChatOllama"| Ollama
    Ollama --> Model
```

The browser renders the application with locally served Bootstrap assets, speaks interviewer prompts, and transcribes spoken answers. The Node.js server continues to handle the UI, API validation, admin auth, and SQLite question bank. It sends AI requests to the separate FastAPI service, which uses LangGraph to route requests to LangChain-powered question generation, answer evaluation, and report workflows. LangChain structured output and schema validation improve response consistency; answer quality still depends on the selected Ollama model. When no SQLite database or legacy JSON bank exists, the bank is initialized from `src/question-bank-seed.js`.

Key implementation files:

- `public/index.html`, `public/app.js`, `public/styles.css` — interface, Bootstrap components, browser history routes, and interview flow.
- `src/interviewer-server.js` — HTTP server orchestration.
- `src/api/interviewer-api.js` — API routes and request validation.
- `src/web/static-server.js` — static assets, SPA routes, and local Bootstrap assets.
- `src/interviewer-model.js` — FastAPI client and model-response validation.
- `ai_service/app.py` — FastAPI routes, LangChain model calls, structured output schemas, and LangGraph orchestration.
- `src/question-bank-store.js` — question validation, SQLite persistence, and one-time JSON migration.
- `src/question-bank-seed.js` — initial question and sample-answer data.

### Run the interviewer

Prerequisites: Node.js 22.5 or later (for built-in `node:sqlite`), Python 3.11–3.13, and Ollama installed on this computer.

1. Install project dependencies:

   ```powershell
   npm install
   ```

2. Create a Python environment and install the AI service dependencies:

   ```powershell
   py -3.13 -m venv .venv
   .venv\Scripts\python.exe -m pip install -r requirements.txt
   ```

3. Download the default model if it is not already installed:

   ```powershell
   ollama pull qwen3:4b
   ```

4. Ensure Ollama is running. The AI service expects its API at `http://127.0.0.1:11434`.
5. On the first startup only, configure the Admin password in the shell. The username is `admin`. The password is salted and hashed into the `admin_credentials` table in `data/question-bank.sqlite`; it is never stored as plaintext. Subsequent startups can run without `ADMIN_PASSWORD`:

   ```powershell
   $env:ADMIN_PASSWORD = "choose-a-local-password"
   .\start-interviewer-stack.bat
   ```

   The launcher starts the FastAPI service on `127.0.0.1:8000` and the Node.js application on `127.0.0.1:4173` in separate windows. To run them manually instead, start `ai_service.app:app` with Uvicorn, then run `npm.cmd run interviewer`.

6. Open [http://127.0.0.1:4173](http://127.0.0.1:4173) in a supported browser, such as current Chrome or Edge.

Run the Node.js tests with `npm test` and the AI service tests with `.venv\Scripts\python.exe -m unittest discover -s ai_service -p "test_*.py"`.

With both app services running, run `.venv\Scripts\python.exe ai_service\evaluate_quality.py` to generate questions for three representative setups. The report checks response structure, duplicates, Basic OOP language restrictions, and latency; review the printed questions for role relevance and difficulty calibration.

### SQLite setup and data

- No separate SQLite server or package installation is required; the app uses Node.js's built-in `node:sqlite`.
- On first startup, the app creates `data/question-bank.sqlite` and initializes the question bank automatically. It imports `data/question-bank.json` once if that legacy file exists; otherwise, it loads the bundled seed questions.
- The Admin password is stored as a salted hash in the `admin_credentials` table. Set `ADMIN_PASSWORD` for the first startup only; once the credential is initialized, later launches do not need the variable.
- The database is local and Git-ignored. Each fresh clone creates its own database, so do not commit the SQLite file. To keep local question-bank changes and Admin credentials, back up `data/question-bank.sqlite` while the app is stopped.

The browser interface supports direct routes for `/candidate`, `/admin/login`, `/admin/questions`, `/interview/setup`, `/interview/session`, and `/interview/results`. Interview-session and results routes redirect to the candidate workspace if the in-memory session is unavailable.

To select another model that is already installed in Ollama, set the environment variable before starting both services:

```powershell
$env:OLLAMA_MODEL = "your-model-name"
.\start-interviewer-stack.bat
```

The browser requires speech synthesis and microphone speech recognition. Spoken prompts use an available browser voice; voice quality varies by device. The application does not persist interview transcripts; recognized text is sent to the local Ollama service for evaluation. Depending on the browser, microphone audio may be processed by its speech-recognition provider.

Admin sessions use an HTTP-only, same-site cookie and expire after eight hours. If no Admin credential has been initialized yet, set `ADMIN_PASSWORD` once before starting the app; after that, the hash in SQLite is used. The SQLite database is stored in the ignored `data/question-bank.sqlite` file. On first startup, an existing `data/question-bank.json` is imported once; otherwise, the seeded questions initialize the database. Bootstrap is installed as a local dependency, so the interface does not load it from a third-party CDN. The server binds to loopback for local use; do not expose this demo to the internet or use a weak password outside local testing.
