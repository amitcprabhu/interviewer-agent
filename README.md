# AI interviewer Agent
A browser-based technical interviewing platform implemented with HTML, CSS, JavaScript, and a local Node.js service. Browser speech APIs enable synthesized interviewer prompts and microphone-based response transcription. The server orchestrates Ollama for question generation, rubric-based evaluation, and interview-report synthesis. Candidate and Admin workflows use a categorized question bank persisted locally in JSON format. Interview transcripts are not retained by the application; browser speech recognition may transmit audio to its provider.
## AI interviewer practice MVP

The local demo now has Candidate and Admin entry options. Candidates can browse the question bank and filter by interview focus, easy/moderate/difficult difficulty, and short/long answers. Each bank question includes a sample answer. Candidates can also generate a voice interview using their selected difficulty and answer length. Admins first see the question bank in a read-only card view; the add/edit form appears when they choose to add or edit a question.

### Architecture

```mermaid
flowchart TD
    Browser["Browser UI<br/>public/index.html, app.js, styles.css"]
    Server["Local Node.js server<br/>127.0.0.1:4173"]
    Bank["Question bank<br/>data/question-bank.json"]
    Ollama["Ollama service<br/>127.0.0.1:11434"]
    Model["Local model<br/>qwen3:4b by default"]
    Voice["Browser speech APIs<br/>speech synthesis + speech recognition"]

    Browser -->|"HTTP API requests"| Server
    Server -->|"Read and write questions"| Bank
    Server -->|"Generate questions, evaluate answers,<br/>create final report"| Ollama
    Ollama --> Model
    Browser -->|"Questions and feedback to speak"| Voice
    Voice -->|"Recognized transcript"| Browser
```

The browser handles the interface, speaks interview questions using speech synthesis, and converts spoken answers into transcripts using browser speech recognition. The Node.js server validates API requests, serves the UI, manages question-bank data, and sends question-generation, answer-evaluation, and report requests to Ollama. The question bank is initialized from `src/question-bank-seed.js` when `data/question-bank.json` does not yet exist.

Key implementation files:

- `public/index.html`, `public/app.js`, `public/styles.css` — browser interface and voice-interview flow.
- `src/interviewer-server.js` — local web server and API routes.
- `src/interviewer-model.js` — Ollama connection, prompts, and model-response validation.
- `src/question-bank-store.js` — question-bank validation and local persistence.
- `src/question-bank-seed.js` — initial sample questions and answers.

The demo role selector is not real login or security: anyone using this local app can choose Admin. Question bank changes persist locally in the ignored `data/question-bank.json` file. Do not expose this unauthenticated demo to the internet.

The interviewer uses Ollama on this computer. The default model is `qwen3:4b`; if it is missing, install it with `ollama pull qwen3:4b`. Ollama must be running locally at `127.0.0.1:11434`.

In PowerShell, run `npm.cmd run interviewer` and open [http://127.0.0.1:4173](http://127.0.0.1:4173). The model generates five questions for the selected focus and experience level, evaluates each spoken answer against a question-specific rubric, and generates a final report with an overall score, strengths, growth areas, and a suggested next step. Set `$env:OLLAMA_MODEL` before starting the server to use a different model already installed in Ollama.

The interview is voice-only and requires a browser with speech synthesis and microphone speech recognition, such as current Chrome or Edge. The app does not save transcripts. They are sent to the local Ollama service for evaluation; your browser may separately send microphone audio to its own speech-recognition service.

## Setup

1. Install Node.js.
2. Run `npm install`.
3. Run `npx playwright install chromium`.
4. Put your CV in `data/documents/` as a PDF, TXT, or Markdown file.

## Search

Run `npm run search`. Sign in directly in the opened browser and press Enter in the terminal when ready. The browser profile is stored locally in `.local/naukri-profile` so the session can persist between runs. Search results are saved locally.

Searches cover India because the profile indicates you are open to relocate anywhere in the country. The minimum experience filter is 15 years.

To run search and then bulk apply in one command, use `npm run search-and-apply`. It completes the search first, then shows the application batch for your review.

## Bulk apply

After searching, run `npm run apply`. It displays up to 10 Naukri job listings and requires you to type `APPLY BATCH` before clicking any Apply controls. Review the list carefully first. The script uses the resume already saved in your Naukri account; it does not invent answers to application questions. When it cannot confirm an application outcome or encounters additional steps, it pauses for you to review and complete or skip that application. If no Apply control appears, it waits up to 10 seconds and reports the page title, URL, and visible actions so you can check for sign-in prompts, CAPTCHA, or an unavailable listing. Outcomes are recorded in `data/application-results.json`.

## Retrieve profile context

Run `npm run rag -- "How many years of Java and Spring Boot experience do I have?"` to retrieve relevant snippets from `data/profile.json` and documents in `data/documents/`. This is local keyword-based retrieval, not an AI-generated answer; use the returned facts when drafting a response.

Your profile details are in `data/profile.json`. Update them there if anything changes. Never put your Naukri password in this project; enter it only on Naukri's own sign-in page. The persistent browser profile contains authentication cookies, so keep `.local/` private and do not share it.
