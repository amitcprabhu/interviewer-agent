# Local Job Search and AI Interview Assistant

This repository contains two local tools: a browser-driven Naukri job-search helper and a voice-based technical interview practice application. The interview application uses a locally hosted Ollama model to generate questions, assess spoken answers, and produce a final report.

## AI interviewer

### Capabilities

- Candidate and Admin demo workspaces.
- Question bank browsing and filtering by technical focus, difficulty, and answer length.
- Read-only question and sample-answer cards for Admin, with add, edit, and delete actions available.
- Voice-only interview sessions with five generated questions, per-question evaluation, and a final report.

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

The browser requires speech synthesis and microphone speech recognition. The application does not persist interview transcripts; recognized text is sent to the local Ollama service for evaluation. Depending on the browser, microphone audio may be processed by its speech-recognition provider.

The Candidate/Admin selector is for demonstration only and is not authentication. Anyone with access to the application can select Admin. Question-bank changes are stored locally in the ignored `data/question-bank.json` file. The server binds to loopback for local use; do not expose this demo to the internet.

## Naukri job-search tools

Install the project dependencies and Playwright's Chromium browser:

```powershell
npm install
npx playwright install chromium
```

The search and application tools use Playwright to open a visible browser so you can sign in to Naukri yourself.

### Search for jobs

Run:

```powershell
npm run search
```

The search is configured for India-wide Java Lead and Java Architect roles with a minimum of 15 years of experience. Sign in directly in the browser, then press Enter in the terminal when ready. Search results are saved to `data/search-results.json`. The browser profile is stored in `.local/naukri-profile` to retain the local session.

To search and then review a batch of applications in one run:

```powershell
npm run search-and-apply
```

### Review and apply to jobs

After searching, run:

```powershell
npm run apply
```

The tool displays up to 10 listings and requires you to type `APPLY BATCH` before it clicks any Apply controls. Review the listings first. It uses the resume already saved in your Naukri account and does not invent answers to application questions. If an application needs additional steps or its outcome cannot be confirmed, the tool pauses for your review. If no Apply control appears, it waits up to 10 seconds and reports page details and visible actions for troubleshooting. Results are recorded in `data/application-results.json`.

### Retrieve profile context

Run the local keyword-based profile search with a question:

```powershell
npm run rag -- "How many years of Java and Spring Boot experience do I have?"
```

It retrieves relevant snippets from `data/profile.json` and documents in `data/documents/`; it does not generate an AI answer. Place PDF, TXT, or Markdown documents in `data/documents/` and keep profile details up to date in `data/profile.json`.

Do not store your Naukri password in this project; enter it only on Naukri's sign-in page. The persistent browser profile contains authentication cookies, so keep `.local/` private and do not share it.
