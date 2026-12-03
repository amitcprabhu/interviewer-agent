(function () {
  const homeView = document.getElementById('home-view');
  const candidateView = document.getElementById('candidate-view');
  const adminView = document.getElementById('admin-view');
  const setupView = document.getElementById('setup-view');
  const interviewView = document.getElementById('interview-view');
  const resultsView = document.getElementById('results-view');
  const form = document.getElementById('setup-form');
  const startButton = form.querySelector('button[type="submit"]');
  const voiceSupportNote = document.getElementById('voice-support-note');
  const localModelStatus = document.getElementById('local-model-status');
  const transcriptDisplay = document.getElementById('transcript-display');
  const micToggle = document.getElementById('mic-toggle');
  const micLabel = document.getElementById('mic-label');
  const micStatus = document.getElementById('mic-status');
  const submitButton = document.getElementById('submit-answer');
  const skipButton = document.getElementById('skip-question');
  const nextButton = document.getElementById('next-question');
  const feedbackPanel = document.getElementById('feedback-panel');
  const endSessionButton = document.getElementById('leave-interview');
  const newInterviewButton = document.getElementById('new-interview');
  const bankForm = document.getElementById('bank-form');
  const recognitionConstructor = window.SpeechRecognition || window.webkitSpeechRecognition;
  const voiceSupported = Boolean(
    recognitionConstructor
    && 'speechSynthesis' in window
    && typeof window.SpeechSynthesisUtterance === 'function',
  );
  const roleLabels = {
    java: 'JAVA ENGINEERING',
    javascript: 'JAVASCRIPT ENGINEERING',
    python: 'PYTHON ENGINEERING',
    backend: 'BACKEND & API ENGINEERING',
    'system-design': 'SYSTEM DESIGN',
    playwright: 'PLAYWRIGHT AUTOMATION TESTING',
  };

  let session;
  let currentQuestion = 0;
  let recognition;
  let isListening = false;
  let currentTranscript = '';
  let modelReady = false;
  let modelName = 'local model';
  let isStarting = false;
  let isEvaluating = false;
  let isFinishing = false;
  let selectedDemoRole = '';
  let bankQuestions = [];
  let bankLoading = false;

  if (!voiceSupported) {
    micToggle.disabled = true;
    voiceSupportNote.textContent = 'Voice-only mode needs speech recognition and spoken playback. Try a current version of Chrome or Edge.';
  } else {
    voiceSupportNote.textContent = 'Voice mode is ready. Your browser may process microphone audio using its speech-recognition service.';
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    startInterview();
  });
  document.getElementById('candidate-login').addEventListener('click', () => enterWorkspace('candidate'));
  document.getElementById('admin-login').addEventListener('click', () => enterWorkspace('admin'));
  document.getElementById('candidate-home').addEventListener('click', returnToRoleSelection);
  document.getElementById('admin-home').addEventListener('click', returnToRoleSelection);
  document.getElementById('setup-home').addEventListener('click', () => showView(candidateView));
  document.getElementById('open-interview-setup').addEventListener('click', () => {
    applyCandidateFiltersToSetup();
    showView(setupView);
    refreshModelStatus();
  });
  ['bank-filter-role', 'bank-filter-difficulty', 'bank-filter-length'].forEach((id) => {
    document.getElementById(id).addEventListener('change', renderCandidateBank);
  });
  ['difficulty', 'answer-length'].forEach((id) => {
    document.getElementById(id).addEventListener('change', updateSessionFormatSummary);
  });
  bankForm.addEventListener('submit', saveBankQuestion);
  document.getElementById('cancel-bank-edit').addEventListener('click', resetBankForm);
  document.getElementById('open-bank-form').addEventListener('click', () => {
    resetBankForm();
    bankForm.classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    document.getElementById('bank-topic').focus();
  });
  document.getElementById('repeat-question').addEventListener('click', speakQuestion);
  submitButton.addEventListener('click', () => submitCurrentAnswer(false));
  skipButton.addEventListener('click', () => submitCurrentAnswer(true));
  nextButton.addEventListener('click', goToNextQuestion);
  endSessionButton.addEventListener('click', finishInterview);
  newInterviewButton.addEventListener('click', () => showView(setupView));
  micToggle.addEventListener('click', toggleMicrophone);

  refreshModelStatus();

  async function requestJson(url, options) {
    let response;
    try {
      response = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...(options && options.headers),
        },
      });
    } catch {
      throw new Error('Could not reach the interviewer server. Check that it is still running.');
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error('The interviewer server returned an unreadable response.');
    }
    if (!response.ok) {
      throw new Error(typeof data.error === 'string' ? data.error : `Request failed (${response.status}).`);
    }
    return data;
  }

  function enterWorkspace(role) {
    selectedDemoRole = role;
    document.getElementById('role-indicator').textContent = `${role === 'admin' ? 'Admin' : 'Candidate'} · local demo`;
    if (role === 'admin') {
      showView(adminView);
      loadQuestionBank('admin');
    } else {
      showView(candidateView);
      loadQuestionBank('candidate');
    }
  }

  function returnToRoleSelection() {
    selectedDemoRole = '';
    document.getElementById('role-indicator').textContent = 'Local practice demo';
    showView(homeView);
  }

  async function loadQuestionBank(role) {
    bankLoading = true;
    setBankStatus(role, 'Loading question bank…');
    try {
      const data = await requestJson('/api/question-bank');
      bankQuestions = Array.isArray(data.questions) ? data.questions : [];
      renderCandidateBank();
      renderAdminBank();
      setBankStatus(role, bankQuestions.length ? '' : 'There are no questions in the bank yet.');
    } catch (error) {
      setBankStatus(role, `Could not load question bank: ${error.message}`);
    } finally {
      bankLoading = false;
    }
  }

  function setBankStatus(role, message) {
    const status = document.getElementById(role === 'admin' ? 'admin-bank-status' : 'candidate-bank-status');
    status.textContent = message;
    if (role === 'admin') {
      document.getElementById('admin-bank-count').textContent = message || `${bankQuestions.length} questions in the local bank`;
    }
  }

  function renderCandidateBank() {
    const list = document.getElementById('candidate-bank-list');
    list.replaceChildren();
    const role = document.getElementById('bank-filter-role').value;
    const difficulty = document.getElementById('bank-filter-difficulty').value;
    const answerLength = document.getElementById('bank-filter-length').value;
    const filtered = bankQuestions.filter((question) => (
      (role === 'all' || question.role === role)
      && (difficulty === 'all' || question.difficulty === difficulty)
      && (answerLength === 'all' || question.answerLength === answerLength)
    ));

    if (!filtered.length && !bankLoading) {
      document.getElementById('candidate-bank-status').textContent = 'No questions match these filters. Try another combination.';
      return;
    }
    if (filtered.length) {
      document.getElementById('candidate-bank-status').textContent = `${filtered.length} question${filtered.length === 1 ? '' : 's'} found`;
    }

    filtered.forEach((question) => {
      const card = document.createElement('article');
      card.className = 'bank-question-card';
      const tags = document.createElement('div');
      tags.className = 'bank-tags';
      tags.append(
        createTag(roleLabels[question.role], 'role-tag'),
        createTag(question.topic, 'topic-tag'),
        createTag(capitalize(question.difficulty), `difficulty-${question.difficulty}`),
        createTag(`${capitalize(question.answerLength)} answer`, 'length-tag'),
      );
      const prompt = document.createElement('h3');
      prompt.textContent = question.question;
      const answerLabel = document.createElement('p');
      answerLabel.className = 'sample-answer-label';
      answerLabel.textContent = 'SAMPLE ANSWER';
      const answer = document.createElement('p');
      answer.className = 'sample-answer';
      answer.textContent = question.sampleAnswer;
      card.append(tags, prompt, answerLabel, answer);
      list.append(card);
    });
  }

  function createTag(label, className) {
    const tag = document.createElement('span');
    tag.className = `bank-tag ${className}`;
    tag.textContent = label;
    return tag;
  }

  function capitalize(value) {
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  function renderAdminBank() {
    const list = document.getElementById('admin-bank-list');
    list.replaceChildren();
    document.getElementById('admin-bank-count').textContent = bankLoading
      ? 'Loading questions…'
      : `${bankQuestions.length} questions in the local bank`;
    bankQuestions.forEach((question) => {
      const card = document.createElement('article');
      card.className = 'admin-bank-item';
      const content = document.createElement('div');
      const tags = document.createElement('div');
      tags.className = 'bank-tags';
      tags.append(
        createTag(roleLabels[question.role], 'role-tag'),
        createTag(question.topic, 'topic-tag'),
        createTag(capitalize(question.difficulty), `difficulty-${question.difficulty}`),
        createTag(`${capitalize(question.answerLength)} answer`, 'length-tag'),
      );
      const title = document.createElement('h3');
      title.textContent = question.question;
      const summary = document.createElement('p');
      summary.textContent = question.sampleAnswer;
      content.append(tags, title, summary);

      const actions = document.createElement('div');
      actions.className = 'admin-item-actions';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'button button-quiet';
      edit.textContent = 'Edit';
      edit.addEventListener('click', () => editBankQuestion(question));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'button button-quiet delete-question';
      remove.textContent = 'Delete';
      remove.addEventListener('click', () => deleteBankQuestion(question));
      actions.append(edit, remove);
      card.append(content, actions);
      list.append(card);
    });
  }

  function editBankQuestion(question) {
    bankForm.classList.remove('hidden');
    document.getElementById('bank-question-id').value = question.id;
    document.getElementById('bank-form-title').textContent = 'Edit question';
    document.getElementById('bank-role').value = question.role;
    document.getElementById('bank-difficulty').value = question.difficulty;
    document.getElementById('bank-answer-length').value = question.answerLength;
    document.getElementById('bank-topic').value = question.topic;
    document.getElementById('bank-question').value = question.question;
    document.getElementById('bank-sample-answer').value = question.sampleAnswer;
    document.getElementById('save-bank-question').innerHTML = 'Save changes <span aria-hidden="true">→</span>';
    document.getElementById('admin-bank-status').textContent = 'Editing selected question.';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function resetBankForm() {
    bankForm.reset();
    bankForm.classList.add('hidden');
    document.getElementById('bank-question-id').value = '';
    document.getElementById('bank-form-title').textContent = 'Add a question';
    document.getElementById('save-bank-question').innerHTML = 'Add to question bank <span aria-hidden="true">→</span>';
    document.getElementById('admin-bank-status').textContent = '';
  }

  async function saveBankQuestion(event) {
    event.preventDefault();
    const id = document.getElementById('bank-question-id').value;
    const question = {
      role: document.getElementById('bank-role').value,
      difficulty: document.getElementById('bank-difficulty').value,
      answerLength: document.getElementById('bank-answer-length').value,
      topic: document.getElementById('bank-topic').value,
      question: document.getElementById('bank-question').value,
      sampleAnswer: document.getElementById('bank-sample-answer').value,
    };
    document.getElementById('save-bank-question').disabled = true;
    setBankStatus('admin', id ? 'Saving question…' : 'Adding question…');
    try {
      const data = await requestJson(id ? `/api/question-bank/${encodeURIComponent(id)}` : '/api/question-bank', {
        method: id ? 'PUT' : 'POST',
        headers: { 'X-Demo-Role': selectedDemoRole },
        body: JSON.stringify(question),
      });
      if (id) {
        bankQuestions = bankQuestions.map((item) => item.id === id ? data.question : item);
      } else {
        bankQuestions.unshift(data.question);
      }
      resetBankForm();
      renderAdminBank();
      document.getElementById('admin-bank-status').textContent = id ? 'Question updated.' : 'Question added.';
    } catch (error) {
      setBankStatus('admin', `Could not save question: ${error.message}`);
    } finally {
      document.getElementById('save-bank-question').disabled = false;
    }
  }

  async function deleteBankQuestion(question) {
    if (!window.confirm(`Delete “${question.question}” from the question bank?`)) {
      return;
    }
    setBankStatus('admin', 'Deleting question…');
    try {
      await requestJson(`/api/question-bank/${encodeURIComponent(question.id)}`, {
        method: 'DELETE',
        headers: { 'X-Demo-Role': selectedDemoRole },
      });
      bankQuestions = bankQuestions.filter((item) => item.id !== question.id);
      renderAdminBank();
      document.getElementById('admin-bank-status').textContent = 'Question deleted.';
    } catch (error) {
      setBankStatus('admin', `Could not delete question: ${error.message}`);
    }
  }

  function updateSessionFormatSummary() {
    const difficulty = document.getElementById('difficulty').value;
    const answerLength = document.getElementById('answer-length').value;
    document.getElementById('session-format-summary').textContent = `${capitalize(difficulty)} · ${answerLength}-answer practice`;
  }

  function applyCandidateFiltersToSetup() {
    const roleFilter = document.getElementById('bank-filter-role').value;
    const difficultyFilter = document.getElementById('bank-filter-difficulty').value;
    const answerLengthFilter = document.getElementById('bank-filter-length').value;
    if (roleFilter !== 'all') {
      document.getElementById('role').value = roleFilter;
    }
    if (difficultyFilter !== 'all') {
      document.getElementById('difficulty').value = difficultyFilter;
    }
    if (answerLengthFilter !== 'all') {
      document.getElementById('answer-length').value = answerLengthFilter;
    }
    updateSessionFormatSummary();
    const carried = [
      roleFilter !== 'all' ? 'focus' : '',
      difficultyFilter !== 'all' ? 'difficulty' : '',
      answerLengthFilter !== 'all' ? 'answer length' : '',
    ].filter(Boolean);
    document.getElementById('setup-prefill-note').textContent = carried.length
      ? `Carried from your question-bank filters: ${carried.join(', ')}. Adjust any setting here if needed.`
      : 'Choose your focus, difficulty, and answer length for this interview.';
  }

  async function refreshModelStatus() {
    localModelStatus.textContent = 'Checking local Ollama model…';
    try {
      const status = await requestJson('/api/status');
      modelName = status.model || modelName;
      modelReady = Boolean(status.ready);
      localModelStatus.textContent = modelReady
        ? `Ready: ${modelName} is installed and running locally.`
        : status.error || `The local model ${modelName} is not ready.`;
    } catch (error) {
      modelReady = false;
      localModelStatus.textContent = error.message;
    }
    updateStartButton();
  }

  function updateStartButton() {
    startButton.disabled = isStarting || !voiceSupported || !modelReady;
  }

  async function startInterview() {
    if (isStarting || !voiceSupported || !modelReady) {
      return;
    }
    isStarting = true;
    updateStartButton();
    localModelStatus.textContent = `${modelName} is generating your questions…`;
    const role = document.getElementById('role').value;
    const experience = document.getElementById('experience').value;
    const difficulty = document.getElementById('difficulty').value;
    const answerLength = document.getElementById('answer-length').value;
    let generationSucceeded = false;

    try {
      const generated = await requestJson('/api/interview/start', {
        method: 'POST',
        body: JSON.stringify({ role, experience, difficulty, answerLength }),
      });
      if (!Array.isArray(generated.questions) || generated.questions.length !== 5) {
        throw new Error('The local model did not return five interview questions. Please try again.');
      }
      session = {
        role,
        experience,
        difficulty,
        answerLength,
        questions: generated.questions,
        answers: [],
        model: generated.model || modelName,
      };
      generationSucceeded = true;
      currentQuestion = 0;
      showView(interviewView);
      renderQuestion();
    } catch (error) {
      localModelStatus.textContent = `Could not generate interview questions: ${error.message}`;
    } finally {
      isStarting = false;
      if (generationSucceeded) {
        localModelStatus.textContent = `Ready: ${modelName} is installed and running locally.`;
      }
      updateStartButton();
    }
  }

  function showView(activeView) {
    [homeView, candidateView, adminView, setupView, interviewView, resultsView].forEach((view) => {
      view.classList.toggle('hidden', view !== activeView);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderQuestion() {
    const question = session.questions[currentQuestion];
    document.getElementById('progress-label').textContent = `QUESTION ${currentQuestion + 1} OF ${session.questions.length}`;
    document.getElementById('progress-fill').style.width = `${((currentQuestion + 1) / session.questions.length) * 100}%`;
    document.getElementById('question-category').textContent = roleLabels[session.role];
    document.getElementById('question-number').textContent = String(currentQuestion + 1).padStart(2, '0');
    document.getElementById('question-title').textContent = question.prompt;
    document.getElementById('question-hint').textContent = `Focus: ${question.focus} · ${capitalize(question.difficulty || session.difficulty)} · ${capitalize(question.answerLength || session.answerLength)} answer`;
    currentTranscript = '';
    transcriptDisplay.textContent = 'Your spoken answer will appear here.';
    feedbackPanel.classList.add('hidden');
    submitButton.classList.remove('hidden');
    submitButton.disabled = true;
    skipButton.classList.remove('hidden');
    skipButton.disabled = false;
    micToggle.disabled = false;
    micLabel.textContent = 'Start speaking';
    micStatus.textContent = 'Your answer must be spoken.';
    speakQuestion();
  }

  function speakText(text) {
    if (!voiceSupported || !text) {
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new window.SpeechSynthesisUtterance(text);
    utterance.rate = 0.96;
    window.speechSynthesis.speak(utterance);
  }

  function speakQuestion() {
    if (session && session.questions[currentQuestion]) {
      speakText(session.questions[currentQuestion].prompt);
    }
  }

  function toggleMicrophone() {
    if (!voiceSupported) {
      return;
    }
    if (isListening) {
      recognition.stop();
      return;
    }

    recognition = new recognitionConstructor();
    recognition.lang = 'en-US';
    recognition.continuous = true;
    recognition.interimResults = true;
    const previousTranscript = currentTranscript;
    recognition.onstart = () => {
      isListening = true;
      micToggle.classList.add('is-listening');
      micLabel.textContent = 'Finish speaking';
      submitButton.disabled = true;
      micStatus.textContent = 'Listening… speak naturally. You can submit once your answer is transcribed.';
    };
    recognition.onresult = (event) => {
      const newTranscript = Array.from(event.results)
        .map((result) => result[0].transcript)
        .join(' ')
        .trim();
      currentTranscript = [previousTranscript, newTranscript].filter(Boolean).join(' ');
      if (currentTranscript) {
        transcriptDisplay.textContent = currentTranscript;
        submitButton.disabled = false;
        micStatus.textContent = 'Answer captured. Submit when you’re ready, or keep speaking.';
      }
    };
    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        micStatus.textContent = 'Microphone access was denied. Allow it in your browser site settings, then try again.';
      } else if (event.error === 'network') {
        micStatus.textContent = 'The speech-recognition service is unavailable. Check your connection and try again.';
      } else if (event.error === 'no-speech') {
        micStatus.textContent = 'No speech detected. Check your microphone and try again.';
      } else if (event.error !== 'aborted') {
        micStatus.textContent = 'Voice input stopped unexpectedly. Please try again.';
      }
    };
    recognition.onend = () => {
      isListening = false;
      micToggle.classList.remove('is-listening');
      micLabel.textContent = currentTranscript ? 'Continue speaking' : 'Start speaking';
      if (currentTranscript) {
        submitButton.disabled = false;
        micStatus.textContent = 'Review the transcript, then submit your spoken answer.';
      } else if (!micStatus.textContent.startsWith('Microphone access was denied')
          && !micStatus.textContent.startsWith('The speech-recognition service')
          && !micStatus.textContent.startsWith('No speech detected')
          && !micStatus.textContent.startsWith('Voice input stopped unexpectedly')) {
        micStatus.textContent = 'No speech was captured. Try again or skip this question.';
      }
    };

    try {
      recognition.start();
    } catch (error) {
      micStatus.textContent = `Could not start voice input: ${error.message}. Try again or skip this question.`;
    }
  }

  function stopMicrophone() {
    if (!isListening || !recognition) {
      return Promise.resolve();
    }

    const activeRecognition = recognition;
    return new Promise((resolve, reject) => {
      const previousOnEnd = activeRecognition.onend;
      const timeout = window.setTimeout(() => {
        activeRecognition.onend = previousOnEnd;
        reject(new Error('Voice input did not stop. Click Finish speaking and try submitting again.'));
      }, 5000);
      activeRecognition.onend = (event) => {
        window.clearTimeout(timeout);
        if (previousOnEnd) {
          previousOnEnd.call(activeRecognition, event);
        }
        resolve();
      };
      try {
        activeRecognition.stop();
      } catch (error) {
        window.clearTimeout(timeout);
        activeRecognition.onend = previousOnEnd;
        reject(new Error(`Could not finish voice input: ${error.message}`));
      }
    });
  }

  async function submitCurrentAnswer(skipped) {
    if (!session || isEvaluating || isFinishing) {
      return;
    }
    if (!skipped && !currentTranscript) {
      micStatus.textContent = isListening
        ? 'Keep speaking until your answer appears in the transcript.'
        : 'Speak your answer before submitting, or skip this question.';
      return;
    }

    isEvaluating = true;
    submitButton.disabled = true;
    skipButton.disabled = true;
    micToggle.disabled = true;
    micStatus.textContent = isListening ? 'Finishing your spoken answer…' : 'Preparing your answer…';
    const question = session.questions[currentQuestion];
    let answer = '';
    let evaluation;
    try {
      await stopMicrophone();
      answer = skipped ? '' : currentTranscript.trim();
      if (skipped) {
        evaluation = {
          score: null,
          summary: 'No score for this question. You can revisit this topic another time.',
          strengths: [],
          improvements: [],
          evidence: [],
        };
      } else {
        micStatus.textContent = `Evaluating your answer with ${session.model}…`;
        evaluation = await requestJson('/api/interview/evaluate', {
          method: 'POST',
          body: JSON.stringify({
            question,
            answer,
          }),
        });
      }
    } catch (error) {
      micStatus.textContent = skipped
        ? `Could not stop voice input: ${error.message}`
        : `Answer submission failed: ${error.message}`;
      submitButton.disabled = !currentTranscript;
      skipButton.disabled = false;
      micToggle.disabled = false;
      isEvaluating = false;
      return;
    }
    isEvaluating = false;

    session.answers[currentQuestion] = {
      question: question.prompt,
      answer,
      skipped,
      evaluation,
    };
    renderAnswerFeedback(evaluation, skipped);
  }

  function renderAnswerFeedback(evaluation, skipped) {
    document.getElementById('feedback-score').textContent = skipped ? '—' : `${evaluation.score}/5`;
    document.getElementById('feedback-title').textContent = skipped ? 'Question skipped' : `${evaluation.model || session.model} assessment`;
    document.getElementById('feedback-message').textContent = evaluation.summary;
    const details = [];
    if (evaluation.strengths && evaluation.strengths.length) {
      details.push(`Strengths: ${evaluation.strengths.join(' ')}`);
    }
    if (evaluation.improvements && evaluation.improvements.length) {
      details.push(`To improve: ${evaluation.improvements.join(' ')}`);
    }
    if (evaluation.evidence && evaluation.evidence.length) {
      details.push(`Evidence: ${evaluation.evidence.join(' ')}`);
    }
    document.getElementById('feedback-detail').textContent = details.join(' ');
    micToggle.disabled = true;
    micLabel.textContent = skipped ? 'Question skipped' : 'Answer submitted';
    micStatus.textContent = skipped ? 'Continue when you’re ready.' : 'Your spoken answer has been submitted.';
    submitButton.classList.add('hidden');
    skipButton.classList.add('hidden');
    nextButton.innerHTML = currentQuestion === session.questions.length - 1
      ? 'See your report <span aria-hidden="true">→</span>'
      : 'Next question <span aria-hidden="true">→</span>';
    feedbackPanel.classList.remove('hidden');
    if (!skipped) {
      speakText(`Your practice score is ${evaluation.score} out of five. ${evaluation.summary}`);
    }
  }

  function goToNextQuestion() {
    if (currentQuestion + 1 >= session.questions.length) {
      finishInterview();
      return;
    }
    currentQuestion += 1;
    renderQuestion();
  }

  async function finishInterview() {
    if (!session || isEvaluating || isFinishing) {
      return;
    }
    isFinishing = true;
    endSessionButton.disabled = true;
    newInterviewButton.disabled = true;
    try {
      await stopMicrophone();
    } catch (error) {
      isFinishing = false;
      endSessionButton.disabled = false;
      newInterviewButton.disabled = false;
      micStatus.textContent = `Could not stop voice input: ${error.message}`;
      return;
    }
    window.speechSynthesis.cancel();
    showView(resultsView);
    document.getElementById('average-score').textContent = '…';
    document.getElementById('results-message').textContent = 'Generating your local AI report…';
    document.getElementById('answered-count').textContent = '';
    document.getElementById('report-details').classList.add('hidden');
    document.getElementById('report-summary').textContent = 'The local model is reviewing your completed answers…';
    document.getElementById('report-recommendation').textContent = '';
    document.getElementById('report-model').textContent = session.model;
    renderList('report-strengths', []);
    renderList('report-growth-areas', []);
    renderQuestionReview();

    const completedAnswers = session.answers
      .filter((answer) => answer && !answer.skipped)
      .map((answer) => ({
        question: answer.question,
        answer: answer.answer,
        evaluation: {
          score: answer.evaluation.score,
          summary: answer.evaluation.summary,
          strengths: answer.evaluation.strengths,
          improvements: answer.evaluation.improvements,
        },
      }));

    if (completedAnswers.length === 0) {
      document.getElementById('average-score').textContent = '—';
      document.getElementById('results-message').textContent = 'No spoken answers to evaluate yet.';
      document.getElementById('report-summary').textContent = 'Answer at least one question to receive a model-generated report.';
      document.getElementById('report-details').classList.remove('hidden');
      isFinishing = false;
      endSessionButton.disabled = false;
      newInterviewButton.disabled = false;
      return;
    }

    try {
      const report = await requestJson('/api/interview/report', {
        method: 'POST',
        body: JSON.stringify({
          role: session.role,
          experience: session.experience,
          difficulty: session.difficulty,
          answerLength: session.answerLength,
          answers: completedAnswers,
        }),
      });
      renderReport(report, completedAnswers.length);
      speakText(`${report.overall_feedback} ${report.recommendation}`);
    } catch (error) {
      document.getElementById('average-score').textContent = '—';
      document.getElementById('results-message').textContent = 'The local model could not generate your report.';
      document.getElementById('answered-count').textContent = error.message;
    } finally {
      isFinishing = false;
      endSessionButton.disabled = false;
      newInterviewButton.disabled = false;
    }
  }

  function renderReport(report, answerCount) {
    document.getElementById('average-score').textContent = report.overall_score.toFixed(1);
    document.getElementById('results-message').textContent = report.overall_feedback;
    document.getElementById('answered-count').textContent = `${answerCount} answer${answerCount === 1 ? '' : 's'} reviewed · ${session.model}`;
    document.getElementById('report-summary').textContent = report.summary;
    document.getElementById('report-recommendation').textContent = `Next step: ${report.recommendation}`;
    renderList('report-strengths', report.strengths);
    renderList('report-growth-areas', report.growth_areas);
    document.getElementById('report-model').textContent = report.model || session.model;
    document.getElementById('report-details').classList.remove('hidden');
    renderQuestionReview();
  }

  function renderList(id, items) {
    const list = document.getElementById(id);
    list.replaceChildren();
    items.forEach((item) => {
      const entry = document.createElement('li');
      entry.textContent = item;
      list.append(entry);
    });
  }

  function renderQuestionReview() {
    const reviewList = document.getElementById('review-list');
    reviewList.replaceChildren();
    session.questions.forEach((question, index) => {
      const answer = session.answers[index];
      const item = document.createElement('article');
      item.className = 'review-item';
      const number = document.createElement('span');
      number.className = 'review-number';
      number.textContent = String(index + 1).padStart(2, '0');
      const content = document.createElement('div');
      content.className = 'review-content';
      const title = document.createElement('h3');
      title.textContent = question.prompt;
      const summary = document.createElement('p');
      summary.textContent = answer
        ? answer.skipped ? 'Skipped — no score.' : answer.evaluation.summary
        : 'Not reached — no score.';
      content.append(title, summary);

      if (answer && !answer.skipped) {
        const detail = document.createElement('p');
        detail.textContent = `Strengths: ${answer.evaluation.strengths.join(' ')} Areas to develop: ${answer.evaluation.improvements.join(' ')}`;
        content.append(detail);
      }

      const score = document.createElement('span');
      score.className = 'review-score';
      score.textContent = answer && !answer.skipped ? `${answer.evaluation.score}/5` : '—';
      item.append(number, content, score);
      reviewList.append(item);
    });
  }
})();
