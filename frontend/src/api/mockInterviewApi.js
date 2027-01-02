import apiInstance from './apiInstance';

/**
 * Fetches all available job roles for candidate mock interview preparation.
 * @param {object} [params] - e.g. { category, search, sortBy }
 * @returns {Promise<object>}
 */
export const fetchAvailableRoles = async (params = {}) => {
  try {
    const response = await apiInstance.get('/mock-interviews/roles/available', { params });
    return response.data;
  } catch (error) {
    // Graceful fallback to standard /mock-interviews/roles endpoint
    const fallback = await apiInstance.get('/mock-interviews/roles', { params });
    return fallback.data;
  }
};

/**
 * Fetches all job roles with optional search and category filters.
 * @param {object} [params]
 * @returns {Promise<object>}
 */
export const fetchJobRoles = async (params = {}) => {
  const response = await apiInstance.get('/mock-interviews/roles', { params });
  return response.data;
};

/**
 * Retrieves a single job role by ID or slug.
 * @param {string|number} id
 * @returns {Promise<object>}
 */
export const getJobRoleById = async (id) => {
  const response = await apiInstance.get(`/mock-interviews/roles/${id}`);
  return response.data;
};

/**
 * Fetches all available job role categories with active counts.
 * @returns {Promise<object>}
 */
export const fetchJobRoleCategories = async () => {
  const response = await apiInstance.get('/mock-interviews/categories');
  return response.data;
};

/**
 * Creates a new custom job role for mock interview.
 * @param {object} roleData
 * @returns {Promise<object>}
 */
export const createCustomJobRole = async (roleData) => {
  const response = await apiInstance.post('/mock-interviews/roles', roleData);
  return response.data;
};

/**
 * Stores the candidate's selected job role for the mock interview session.
 * @param {object} selectionData - { roleId, roleTitle, jobDescription, interviewMode }
 * @returns {Promise<object>}
 */
export const storeSelectedRole = async (selectionData) => {
  const response = await apiInstance.post('/mock-interviews/roles/selected', selectionData);
  return response.data;
};

/**
 * Retrieves the candidate's currently selected job role.
 * @returns {Promise<object>}
 */
export const fetchSelectedRole = async () => {
  const response = await apiInstance.get('/mock-interviews/roles/selected');
  return response.data;
};

/**
 * Creates a new job description for mock interview preparation.
 * @param {object} jdData - { jobDescription, roleId, title, skills, experienceLevel }
 * @returns {Promise<object>}
 */
export const createJobDescription = async (jdData) => {
  const response = await apiInstance.post('/mock-interviews/job-descriptions', jdData);
  return response.data;
};

/**
 * Saves/submits a job description for the candidate's mock interview session.
 * Stores in the job descriptions repository and syncs with selected role.
 * @param {object} jdData - { jobDescription, roleId, roleTitle, category, skills, experienceLevel }
 * @returns {Promise<object>}
 */
export const saveMockInterviewJobDescription = async (jdData) => {
  try {
    const response = await apiInstance.post('/mock-interviews/job-descriptions/save', jdData);
    return response.data;
  } catch (error) {
    // Graceful fallback to selected-role endpoint if standalone endpoint is unavailable
    const fallback = await apiInstance.post('/mock-interviews/roles/selected', jdData);
    return fallback.data;
  }
};

/**
 * Fetches all job descriptions with optional search and filters.
 * @param {object} [params] - { roleId, search }
 * @returns {Promise<object>}
 */
export const fetchJobDescriptions = async (params = {}) => {
  const response = await apiInstance.get('/mock-interviews/job-descriptions', { params });
  return response.data;
};

/**
 * Retrieves a single job description by ID.
 * @param {string|number} id
 * @returns {Promise<object>}
 */
export const getJobDescriptionById = async (id) => {
  const response = await apiInstance.get(`/mock-interviews/job-descriptions/${id}`);
  return response.data;
};

/**
 * Retrieves the candidate's latest mock interview job description.
 * @returns {Promise<object>}
 */
export const fetchLatestJobDescription = async () => {
  const response = await apiInstance.get('/mock-interviews/job-descriptions/latest');
  return response.data;
};

/**
 * Updates an existing job description.
 * @param {string|number} id
 * @param {object} jdData
 * @returns {Promise<object>}
 */
export const updateJobDescription = async (id, jdData) => {
  const response = await apiInstance.put(`/mock-interviews/job-descriptions/${id}`, jdData);
  return response.data;
};

/**
 * Deletes a job description by ID.
 * @param {string|number} id
 * @returns {Promise<object>}
 */
export const deleteJobDescription = async (id) => {
  const response = await apiInstance.delete(`/mock-interviews/job-descriptions/${id}`);
  return response.data;
};

/**
 * Retrieves the integrated job description template and any saved JD for a specific job role.
 * @param {string} roleId
 * @returns {Promise<object>}
 */
export const fetchRoleIntegratedJobDescription = async (roleId) => {
  const response = await apiInstance.get(`/mock-interviews/roles/${roleId}/job-description`);
  return response.data;
};

/**
 * Attaches and integrates a job description directly to the candidate's selected job role.
 * @param {object} integrationData - { roleId, jobDescription, roleTitle, category, skills }
 * @returns {Promise<object>}
 */
export const attachJobDescriptionToSelectedRole = async (integrationData) => {
  try {
    const response = await apiInstance.post('/mock-interviews/roles/selected/job-description', integrationData);
    return response.data;
  } catch (error) {
    // Fallback to storing via selected role endpoint
    const fallback = await apiInstance.post('/mock-interviews/roles/selected', integrationData);
    return fallback.data;
  }
};

/**
 * Retrieves the currently active job description for the candidate's selected role session.
 * @returns {Promise<object>}
 */
export const fetchSelectedRoleJobDescription = async () => {
  try {
    const response = await apiInstance.get('/mock-interviews/roles/selected/job-description');
    return response.data;
  } catch (error) {
    const fallback = await apiInstance.get('/mock-interviews/job-descriptions/latest');
    return fallback.data;
  }
};

/**
 * Updates the job description attached to the currently selected role.
 * @param {object} updateData - { roleId, jobDescription, roleTitle, category }
 * @returns {Promise<object>}
 */
export const updateSelectedRoleJobDescription = async (updateData) => {
  try {
    const response = await apiInstance.put('/mock-interviews/roles/selected/job-description', updateData);
    return response.data;
  } catch (error) {
    const fallback = await apiInstance.post('/mock-interviews/roles/selected/job-description', updateData);
    return fallback.data;
  }
};

/**
 * Runs AI Job Description Analysis for a mock interview job description.
 * Returns structured skills, seniority, focus areas, prep tips, and tailored questions.
 * @param {object} jdData - { jobDescription, roleId, roleTitle, category, skills, jdId }
 * @returns {Promise<object>}
 */
export const analyzeMockInterviewJobDescription = async (jdData) => {
  const response = await apiInstance.post('/mock-interviews/job-descriptions/analyze', jdData);
  return response.data;
};

/**
 * Generates mock interview questions integrated with a job description and its AI analysis.
 * @param {object} payload - { jobDescription, jdAnalysis, roleId, roleTitle, category, skills, questionCount, focusType, difficulty, excludeDescriptions, variantSeed, jdId }
 * @returns {Promise<object>}
 */
export const generateMockInterviewQuestions = async (payload) => {
  const response = await apiInstance.post('/mock-interviews/questions/generate', payload);
  return response.data;
};

/**
 * Starts a new mock interview session (generates questions if omitted and opens the AI Agent).
 * @param {object} payload - { roleId, roleTitle, category, jobDescription, jdAnalysis, questions, interviewMode, persona, focusType, difficulty, questionCount, candidateName }
 * @returns {Promise<object>}
 */
export const startMockInterviewSession = async (payload) => {
  const response = await apiInstance.post('/mock-interviews/sessions/start', payload);
  return response.data;
};

/**
 * Fetches mock interview sessions for the current candidate.
 * @param {object} [params] - { status, roleId, search, page, limit }
 * @returns {Promise<object>}
 */
export const fetchMockInterviewSessions = async (params = {}) => {
  const response = await apiInstance.get('/mock-interviews/sessions', { params });
  return response.data;
};

/**
 * Retrieves a single mock interview session by numeric ID or sessionCode.
 * @param {string|number} sessionId
 * @returns {Promise<object>}
 */
export const getMockInterviewSessionById = async (sessionId) => {
  const response = await apiInstance.get(`/mock-interviews/sessions/${encodeURIComponent(sessionId)}`);
  return response.data;
};

/**
 * Autosaves session progress (responses, currentQuestionIndex, durationSeconds, interviewMode, persona).
 * @param {string|number} sessionId
 * @param {object} progressData
 * @returns {Promise<object>}
 */
export const saveMockInterviewSessionProgress = async (sessionId, progressData) => {
  const response = await apiInstance.patch(
    `/mock-interviews/sessions/${encodeURIComponent(sessionId)}`,
    progressData
  );
  return response.data;
};

/**
 * Retrieves captured responses, per-question metadata records, and summary for a session.
 * @param {string|number} sessionId
 * @returns {Promise<object>}
 */
export const fetchMockInterviewSessionResponses = async (sessionId) => {
  const response = await apiInstance.get(
    `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/responses`
  );
  return response.data;
};

/**
 * Captures and persists a candidate's response for a question (draft, captured, submitted, or skipped).
 * @param {string|number} sessionId
 * @param {object} captureData - { questionIndex, answerText, captureAction, timeSpentSeconds, durationSeconds, advanceToNext, inputMode }
 * @returns {Promise<object>}
 */
export const captureMockInterviewResponse = async (sessionId, captureData) => {
  const response = await apiInstance.post(
    `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/responses`,
    captureData
  );
  return response.data;
};

/**
 * Saves one or more candidate interview responses (batch or single) to persistent storage.
 * @param {string|number} sessionId
 * @param {object} saveData - { responses, responseRecords, questionIndex, answerText, captureAction, currentQuestionIndex, durationSeconds }
 * @returns {Promise<object>}
 */
export const saveMockInterviewResponses = async (sessionId, saveData) => {
  try {
    const response = await apiInstance.put(
      `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/responses`,
      saveData
    );
    return response.data;
  } catch (error) {
    const fallback = await apiInstance.patch(
      `/mock-interviews/sessions/${encodeURIComponent(sessionId)}`,
      saveData
    );
    return fallback.data;
  }
};

/**
 * Clears/resets a candidate's captured response for a specific question index.
 * @param {string|number} sessionId
 * @param {number} questionIndex
 * @returns {Promise<object>}
 */
export const clearMockInterviewResponse = async (sessionId, questionIndex) => {
  const response = await apiInstance.delete(
    `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/responses/${encodeURIComponent(questionIndex)}`
  );
  return response.data;
};

/**
 * Uploads a recorded audio answer for a specific question in a mock interview session.
 * @param {string|number} sessionId
 * @param {object} payload
 * @param {Blob|File} payload.audioBlob
 * @param {number} payload.questionIndex
 * @param {number} [payload.durationMs]
 * @param {string} [payload.mimeType]
 * @param {string} [payload.transcriptText]
 * @param {string} [payload.captureAction]
 * @param {number} [payload.timeSpentSeconds]
 * @param {number} [payload.durationSeconds]
 * @param {Function} [payload.onUploadProgress]
 * @returns {Promise<object>}
 */
export const uploadMockInterviewAudio = async (
  sessionId,
  {
    audioBlob,
    questionIndex,
    durationMs,
    mimeType,
    transcriptText,
    captureAction,
    timeSpentSeconds,
    durationSeconds,
    onUploadProgress,
  } = {}
) => {
  const formData = new FormData();
  const resolvedMime = mimeType || audioBlob?.type || 'audio/webm';
  const ext = resolvedMime.includes('ogg')
    ? 'ogg'
    : resolvedMime.includes('mp4') || resolvedMime.includes('m4a')
      ? 'mp4'
      : resolvedMime.includes('wav')
        ? 'wav'
        : resolvedMime.includes('mpeg') || resolvedMime.includes('mp3')
          ? 'mp3'
          : 'webm';

  const fileName =
    audioBlob?.name || `mock-interview-q${Number(questionIndex) || 0}.${ext}`;

  formData.append('audio', audioBlob, fileName);
  formData.append('questionIndex', String(questionIndex));

  if (durationMs !== undefined && durationMs !== null) {
    formData.append('durationMs', String(durationMs));
  }
  if (transcriptText !== undefined && transcriptText !== null) {
    formData.append('transcriptText', String(transcriptText));
  }
  if (captureAction) {
    formData.append('captureAction', String(captureAction));
  }
  if (timeSpentSeconds !== undefined && timeSpentSeconds !== null) {
    formData.append('timeSpentSeconds', String(timeSpentSeconds));
  }
  if (durationSeconds !== undefined && durationSeconds !== null) {
    formData.append('durationSeconds', String(durationSeconds));
  }

  const response = await apiInstance.post(
    `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/responses/${encodeURIComponent(questionIndex)}/audio`,
    formData,
    onUploadProgress ? { onUploadProgress } : undefined
  );
  return response.data;
};

/**
 * Transcribes a recorded audio answer using the backend Speech-to-Text API.
 * @param {object} payload
 * @param {Blob|File} payload.audioBlob
 * @param {string|number} [payload.sessionId]
 * @param {number} [payload.questionIndex]
 * @param {string} [payload.mimeType]
 * @param {string} [payload.language='en']
 * @param {boolean} [payload.saveToResponse=false]
 * @param {string} [payload.questionText]
 * @param {string} [payload.roleTitle]
 * @returns {Promise<object>}
 */
export const transcribeMockInterviewAudio = async ({
  audioBlob,
  sessionId,
  questionIndex,
  mimeType,
  language = 'en',
  durationMs,
  removeFillers = false,
  saveToResponse = false,
  questionText,
  roleTitle,
} = {}) => {
  const formData = new FormData();
  const resolvedMime = mimeType || audioBlob?.type || 'audio/webm';
  const ext = resolvedMime.includes('ogg')
    ? 'ogg'
    : resolvedMime.includes('mp4') || resolvedMime.includes('m4a')
      ? 'mp4'
      : resolvedMime.includes('wav')
        ? 'wav'
        : resolvedMime.includes('mpeg') || resolvedMime.includes('mp3')
          ? 'mp3'
          : 'webm';

  const idx = Number.isInteger(Number(questionIndex)) ? Number(questionIndex) : 0;
  const fileName = audioBlob?.name || `mock-interview-q${idx}.${ext}`;

  formData.append('audio', audioBlob, fileName);
  formData.append('questionIndex', String(idx));
  if (language) {
    formData.append('language', String(language));
  }
  if (durationMs !== undefined && durationMs !== null) {
    formData.append('durationMs', String(durationMs));
  }
  if (removeFillers) {
    formData.append('removeFillers', 'true');
  }
  if (saveToResponse) {
    formData.append('saveToResponse', 'true');
  }
  if (questionText) {
    formData.append('questionText', String(questionText));
  }
  if (roleTitle) {
    formData.append('roleTitle', String(roleTitle));
  }

  const endpoint = sessionId
    ? `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/responses/${encodeURIComponent(idx)}/transcribe`
    : '/mock-interviews/speech-to-text';

  const response = await apiInstance.post(endpoint, formData);
  return response.data;
};

/**
 * Processes and normalizes a candidate transcript (cleaning, filler removal, pacing & clarity metrics).
 * @param {object} payload
 * @param {string} payload.transcript
 * @param {string|number} [payload.sessionId]
 * @param {number} [payload.questionIndex]
 * @param {number|null} [payload.durationMs]
 * @param {boolean} [payload.removeFillers=false]
 * @param {boolean} [payload.saveToResponse=false]
 * @param {string} [payload.questionText]
 * @param {string} [payload.roleTitle]
 * @returns {Promise<object>}
 */
export const processMockInterviewTranscript = async ({
  transcript,
  sessionId,
  questionIndex,
  durationMs = null,
  removeFillers = false,
  saveToResponse = false,
  questionText,
  roleTitle,
} = {}) => {
  const idx = Number.isInteger(Number(questionIndex)) ? Number(questionIndex) : 0;
  const endpoint =
    sessionId && Number.isInteger(Number(questionIndex))
      ? `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/responses/${encodeURIComponent(idx)}/process-transcript`
      : '/mock-interviews/transcripts/process';

  const response = await apiInstance.post(endpoint, {
    transcript,
    questionIndex: idx,
    durationMs,
    removeFillers,
    saveToResponse,
    questionText,
    roleTitle,
  });
  return response.data;
};

/**
 * Synthesizes spoken audio from text via the backend Text-to-Speech API.
 * @param {object} payload
 * @param {string} payload.text
 * @param {string|number} [payload.sessionId]
 * @param {number} [payload.questionIndex]
 * @param {string} [payload.voiceName]
 * @param {string} [payload.persona='balanced']
 * @param {string} [payload.language='en']
 * @param {AbortSignal} [payload.signal]
 * @returns {Promise<object>}
 */
export const synthesizeMockInterviewSpeech = async ({
  text,
  sessionId,
  questionIndex,
  voiceName,
  persona = 'balanced',
  language = 'en',
  signal,
} = {}) => {
  const endpoint = sessionId
    ? `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/text-to-speech`
    : '/mock-interviews/text-to-speech';

  const response = await apiInstance.post(
    endpoint,
    {
      text,
      questionIndex,
      voiceName,
      persona,
      language,
    },
    signal ? { signal } : undefined
  );
  return response.data;
};

/**
 * Deletes an uploaded audio recording for a specific session question.
 * @param {string|number} sessionId
 * @param {number} questionIndex
 * @returns {Promise<object>}
 */
export const deleteMockInterviewAudio = async (sessionId, questionIndex) => {
  const response = await apiInstance.delete(
    `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/responses/${encodeURIComponent(questionIndex)}/audio`
  );
  return response.data;
};

/**
 * Retrieves the interview timer state and summary for a mock interview session.
 * @param {string|number} sessionId
 * @returns {Promise<object>}
 */
export const fetchMockInterviewSessionTimer = async (sessionId) => {
  const response = await apiInstance.get(
    `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/timer`
  );
  return response.data;
};

/**
 * Synchronizes, pauses, resumes, or expires the session's interview timer.
 * @param {string|number} sessionId
 * @param {object} timerData - { action, elapsedSeconds, timeLimitSeconds, graceSeconds, questionIndex, questionTimeSpentSeconds }
 * @returns {Promise<object>}
 */
export const syncMockInterviewSessionTimer = async (sessionId, timerData = {}) => {
  const response = await apiInstance.post(
    `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/timer`,
    timerData
  );
  return response.data;
};

/**
 * Submits a candidate answer turn to the AI Agent for an active session.
 * @param {string|number} sessionId
 * @param {object} turnData - { answer, questionIndex, durationSeconds, evaluateAnswer }
 * @returns {Promise<object>}
 */
export const submitMockInterviewSessionTurn = async (sessionId, turnData) => {
  const response = await apiInstance.post(
    `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/respond`,
    turnData
  );
  return response.data;
};

/**
 * Requests a contextual coaching hint from the AI Agent for the active session question.
 * @param {string|number} sessionId
 * @param {object} [hintParams] - { questionIndex, partialAnswer }
 * @returns {Promise<object>}
 */
export const requestMockInterviewSessionHint = async (sessionId, hintParams = {}) => {
  const response = await apiInstance.post(
    `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/hint`,
    hintParams
  );
  return response.data;
};

/**
 * Completes and evaluates a mock interview session via the AI Agent.
 * @param {string|number} sessionId
 * @param {object} [completionData] - { responses, durationSeconds }
 * @returns {Promise<object>}
 */
export const completeMockInterviewSession = async (sessionId, completionData = {}) => {
  const response = await apiInstance.post(
    `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/complete`,
    completionData
  );
  return response.data;
};

/**
 * Ends an active mock interview session early without full evaluation.
 * @param {string|number} sessionId
 * @param {object} [data] - { responses, durationSeconds, currentQuestionIndex }
 * @returns {Promise<object>}
 */
export const abandonMockInterviewSession = async (sessionId, data = {}) => {
  const response = await apiInstance.post(
    `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/abandon`,
    data
  );
  return response.data;
};

/**
 * Loads or refreshes JD-based questions into an active mock interview session.
 * @param {string|number} sessionId
 * @param {object} [payload] - { jdId, jobDescription, roleId, roleTitle, focusType, difficulty, questionCount, excludeDescriptions, variantSeed }
 * @returns {Promise<object>}
 */
export const loadJdQuestionsIntoSession = async (sessionId, payload = {}) => {
  const response = await apiInstance.post(
    `/mock-interviews/sessions/${encodeURIComponent(sessionId)}/load-jd-questions`,
    payload
  );
  return response.data;
};

/**
 * Deletes a mock interview session.
 * @param {string|number} sessionId
 * @returns {Promise<object>}
 */
export const deleteMockInterviewSession = async (sessionId) => {
  const response = await apiInstance.delete(`/mock-interviews/sessions/${encodeURIComponent(sessionId)}`);
  return response.data;
};




