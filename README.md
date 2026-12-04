# AI Interview Assistant

This repository contains browser-based job-search tools and a voice-based technical interview practice application. The interview application uses a locally hosted Ollama model to generate questions, assess spoken answers, and produce a final report.

## AI interviewer

### Capabilities

- Candidate and Admin demo workspaces.
- Admin can browse and manage questions and sample answers across technical focuses.
- Includes a Basic OOP focus with 27 foundational questions.
- Candidates can start voice interviews without seeing the question bank.
- Voice-only interview sessions with 1 to 15 generated questions, per-question evaluation, and a final report. The default is five questions.

### Architecture

```mermaid
flowchart TD
    Browser["Browser UI<br/>HTML, CSS, JavaScript"]
    Voice["Browser speech APIs<br/>speech synthesis and recognition"]
    Server["Node.js HTTP server<br/>127.0.0.1:4173"]
    Bank["Local question bank<br/>data/question-bank.json"]
    Ollama["Ollama API<br/>127.0.0.1:11434"]
    Model["Local LLM<br/>qwen3:4b by default"]

    Browser -->|"HTTP API requests"| Server
    Browser -->|"Speak prompts and feedback"| Voice
    Voice -->|"Transcribed answer"| Browser
    Server -->|"Read and update"| Bank
    Server -->|"Generate questions, evaluate answers,<br/>and create report"| Ollama
    Ollama --> Model
```

The browser renders the application, speaks interviewer prompts, and transcribes spoken answers. The Node.js server serves the UI, validates requests, manages question-bank persistence, and calls Ollama for question generation, answer evaluation, and report generation. If no saved bank exists, it is initialized from `src/question-bank-seed.js`.

Key implementation files:

- `public/index.html`, `public/app.js`, `public/styles.css` — interface and browser-side interview flow.
- `src/interviewer-server.js` — HTTP server and API routes.
- `src/interviewer-model.js` — Ollama integration, prompts, and model-response validation.
- `src/question-bank-store.js` — question validation and JSON persistence.
- `src/question-bank-seed.js` — initial question and sample-answer data.

### Run the interviewer

Prerequisites: Node.js and Ollama installed on this computer.

1. Install project dependencies:

   ```powershell
   npm install
   ```

2. Download the default model if it is not already installed:

   ```powershell
   ollama pull qwen3:4b
   ```

3. Ensure Ollama is running. The application expects its API at `http://127.0.0.1:11434`.
4. Start the interviewer:

   ```powershell
   npm.cmd run interviewer
   ```

5. Open [http://127.0.0.1:4173](http://127.0.0.1:4173) in a supported browser, such as current Chrome or Edge.

To select another model that is already installed in Ollama, set the environment variable before starting the server:

```powershell
$env:OLLAMA_MODEL = "your-model-name"
npm.cmd run interviewer
```

The browser requires speech synthesis and microphone speech recognition. Spoken prompts use an available browser voice; voice quality varies by device. The application does not persist interview transcripts; recognized text is sent to the local Ollama service for evaluation. Depending on the browser, microphone audio may be processed by its speech-recognition provider.

The Candidate/Admin selector is for demonstration only and is not authentication. Anyone with access to the application can select Admin. Question-bank changes are stored locally in the ignored `data/question-bank.json` file. The server binds to loopback for local use; do not expose this demo to the internet.
