export const MAX_RESPONSE_CHARS = 12000;
export const MIN_RECOMMENDED_WORDS = 15;
const LOCAL_DRAFT_PREFIX = 'mock_interview_response_draft_';

/**
 * Sanitizes candidate text input consistently with the backend capture service.
 * @param {unknown} rawText
 * @returns {string}
 */
export const sanitizeTextResponse = (rawText) => {
  if (rawText === undefined || rawText === null) return '';
  return String(rawText)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .slice(0, MAX_RESPONSE_CHARS);
};

/**
 * Computes real-time text metrics and STAR/clarity cues for the candidate's response.
 * @param {string} text
 * @returns {object}
 */
export const analyzeTextResponse = (text = '') => {
  const sanitized = sanitizeTextResponse(text);
  const trimmed = sanitized.trim();
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const characterCount = sanitized.length;
  const remainingChars = Math.max(0, MAX_RESPONSE_CHARS - characterCount);
  const lineCount = trimmed ? trimmed.split('\n').length : 0;

  const hasExampleCue = /\b(for example|in my|when i|we built|project|implemented|designed|led)\b/i.test(
    trimmed
  );
  const hasMetricCue = /\b(\d+%|\d+ms|\d+s|\d+x|\d+\s*(?:users|requests|rps|queries|hours|days))\b/i.test(
    trimmed
  );
  const hasTradeoffCue = /\b(trade-?off|versus|vs\.?|pros|cons|latency|throughput|scalab|consisten|availab)\b/i.test(
    trimmed
  );

  return {
    wordCount,
    characterCount,
    remainingChars,
    lineCount,
    isEmpty: trimmed.length === 0,
    meetsRecommendedDepth: wordCount >= MIN_RECOMMENDED_WORDS,
    isNearLimit: characterCount >= MAX_RESPONSE_CHARS * 0.85,
    isOverLimit: characterCount >= MAX_RESPONSE_CHARS,
    cues: {
      hasExampleCue,
      hasMetricCue,
      hasTradeoffCue,
    },
  };
};

/**
 * Normalizes initial per-question response records from questions, responses map,
 * and server responseRecords.
 */
export const buildInitialResponseRecords = (
  questions = [],
  existingResponses = {},
  existingRecords = {}
) => {
  const safeQuestions = Array.isArray(questions) ? questions : [];
  const safeResponses = existingResponses && typeof existingResponses === 'object' ? existingResponses : {};
  const safeRecords = existingRecords && typeof existingRecords === 'object' ? existingRecords : {};
  const records = {};

  safeQuestions.forEach((question, idx) => {
    const key = String(idx);
    const serverRec = safeRecords[key] || null;
    const rawText =
      safeResponses[key] !== undefined
        ? safeResponses[key]
        : serverRec?.answerText !== undefined
          ? serverRec.answerText
          : '';
    const answerText = sanitizeTextResponse(rawText);
    const metrics = analyzeTextResponse(answerText);

    const captureStatus =
      serverRec?.captureStatus &&
      ['unanswered', 'draft', 'captured', 'submitted', 'skipped'].includes(serverRec.captureStatus)
        ? serverRec.captureStatus
        : metrics.isEmpty
          ? 'unanswered'
          : 'draft';

    records[key] = {
      questionIndex: idx,
      questionId: question?.id ?? serverRec?.questionId ?? idx + 1,
      questionTitle: question?.title || serverRec?.questionTitle || `Question ${idx + 1}`,
      topic: question?.topic || question?.category || serverRec?.topic || 'Core Competency',
      answerText,
      captureStatus,
      inputMode: serverRec?.inputMode || 'text',
      wordCount: metrics.wordCount,
      characterCount: metrics.characterCount,
      lineCount: metrics.lineCount,
      timeSpentSeconds: Math.max(0, Number(serverRec?.timeSpentSeconds) || 0),
      revisionCount: Math.max(0, Number(serverRec?.revisionCount) || 0),
      isSkipped: captureStatus === 'skipped',
      startedAt: serverRec?.startedAt || null,
      lastUpdatedAt: serverRec?.lastUpdatedAt || null,
      submittedAt: serverRec?.submittedAt || null,
    };
  });

  return records;
};

/**
 * Updates a single question response record immutably.
 */
export const updateQuestionResponseRecord = (
  prevRecord = {},
  {
    questionIndex = 0,
    question = null,
    answerText,
    captureAction = 'draft',
    timeSpentSeconds,
    inputMode = 'text',
  } = {}
) => {
  const now = new Date().toISOString();
  const nextText =
    answerText !== undefined
      ? sanitizeTextResponse(answerText)
      : sanitizeTextResponse(prevRecord?.answerText || '');
  const prevText = sanitizeTextResponse(prevRecord?.answerText || '');
  const textChanged = nextText !== prevText;
  const metrics = analyzeTextResponse(nextText);

  let captureStatus = 'unanswered';
  if (captureAction === 'skip') {
    captureStatus = 'skipped';
  } else if (captureAction === 'submit') {
    captureStatus = metrics.isEmpty ? 'unanswered' : 'submitted';
  } else if (captureAction === 'capture') {
    captureStatus = metrics.isEmpty ? 'unanswered' : 'captured';
  } else if (!metrics.isEmpty) {
    if (prevRecord?.captureStatus === 'submitted' && !textChanged) {
      captureStatus = 'submitted';
    } else if (prevRecord?.captureStatus === 'captured' && !textChanged) {
      captureStatus = 'captured';
    } else {
      captureStatus = 'draft';
    }
  }

  const prevTime = Math.max(0, Number(prevRecord?.timeSpentSeconds) || 0);
  const nextTime =
    timeSpentSeconds !== undefined && Number.isFinite(Number(timeSpentSeconds))
      ? Math.max(prevTime, Math.round(Number(timeSpentSeconds)))
      : prevTime;

  const prevRevisions = Math.max(0, Number(prevRecord?.revisionCount) || 0);
  const nextRevisions = textChanged && !metrics.isEmpty ? prevRevisions + 1 : prevRevisions;

  return {
    questionIndex,
    questionId: question?.id ?? prevRecord?.questionId ?? questionIndex + 1,
    questionTitle: question?.title || prevRecord?.questionTitle || `Question ${questionIndex + 1}`,
    topic: question?.topic || question?.category || prevRecord?.topic || 'Core Competency',
    answerText: nextText,
    captureStatus,
    inputMode: inputMode === 'voice' ? 'voice' : 'text',
    wordCount: metrics.wordCount,
    characterCount: metrics.characterCount,
    lineCount: metrics.lineCount,
    timeSpentSeconds: nextTime,
    revisionCount: nextRevisions,
    isSkipped: captureStatus === 'skipped',
    startedAt: prevRecord?.startedAt || (!metrics.isEmpty || captureStatus === 'skipped' ? now : null),
    lastUpdatedAt: now,
    submittedAt:
      captureStatus === 'submitted'
        ? prevRecord?.submittedAt && !textChanged
          ? prevRecord.submittedAt
          : now
        : captureStatus === 'captured'
          ? prevRecord?.submittedAt || null
          : null,
  };
};

/**
 * Computes aggregate capture summary across all questions in the session.
 */
export const computeResponseCaptureSummary = (questions = [], responseRecords = {}) => {
  const safeQuestions = Array.isArray(questions) ? questions : [];
  const totalQuestions = safeQuestions.length;

  let answeredCount = 0;
  let draftCount = 0;
  let capturedCount = 0;
  let submittedCount = 0;
  let skippedCount = 0;
  let unansweredCount = 0;
  let totalWords = 0;
  let totalTimeSpentSeconds = 0;

  safeQuestions.forEach((_, idx) => {
    const rec = responseRecords[String(idx)] || {};
    const status = rec.captureStatus || 'unanswered';
    const hasText = Boolean(String(rec.answerText || '').trim());

    if (status === 'skipped') {
      skippedCount += 1;
    } else if (hasText) {
      answeredCount += 1;
      if (status === 'submitted') submittedCount += 1;
      else if (status === 'captured') capturedCount += 1;
      else draftCount += 1;
    } else {
      unansweredCount += 1;
    }

    totalWords += Number(rec.wordCount) || 0;
    totalTimeSpentSeconds += Number(rec.timeSpentSeconds) || 0;
  });

  const completionPercent =
    totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;

  return {
    totalQuestions,
    answeredCount,
    draftCount,
    capturedCount,
    submittedCount,
    skippedCount,
    unansweredCount,
    completionPercent,
    totalWords,
    totalTimeSpentSeconds,
  };
};

/**
 * Human-readable label and tone for a question's captureStatus.
 */
export const getCaptureStatusMeta = (captureStatus) => {
  switch (captureStatus) {
    case 'submitted':
      return { label: 'Submitted', tone: 'submitted' };
    case 'captured':
      return { label: 'Captured', tone: 'captured' };
    case 'draft':
      return { label: 'Draft', tone: 'draft' };
    case 'skipped':
      return { label: 'Skipped', tone: 'skipped' };
    default:
      return { label: 'Not Started', tone: 'unanswered' };
  }
};

/**
 * Saves local draft state to localStorage (with sessionStorage fallback) for offline/refresh resilience.
 */
export const saveLocalResponseDraft = (sessionKey, payload) => {
  if (!sessionKey) return;
  const fullKey = `${LOCAL_DRAFT_PREFIX}${sessionKey}`;
  const serialized = JSON.stringify({
    ...payload,
    savedAt: new Date().toISOString(),
  });
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(fullKey, serialized);
      return;
    }
  } catch {}
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(fullKey, serialized);
    }
  } catch {}
};

/**
 * Loads locally cached response draft for a session if available.
 */
export const loadLocalResponseDraft = (sessionKey) => {
  if (!sessionKey) return null;
  const fullKey = `${LOCAL_DRAFT_PREFIX}${sessionKey}`;
  try {
    const raw =
      (typeof localStorage !== 'undefined' && localStorage.getItem(fullKey)) ||
      (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(fullKey));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

/**
 * Clears locally cached response draft after session completion or abandonment.
 */
export const clearLocalResponseDraft = (sessionKey) => {
  if (!sessionKey) return;
  const fullKey = `${LOCAL_DRAFT_PREFIX}${sessionKey}`;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(fullKey);
    }
  } catch {}
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(fullKey);
    }
  } catch {}
};
