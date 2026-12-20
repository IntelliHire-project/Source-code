const MAX_RESPONSE_LENGTH = 12000;
const MIN_RECOMMENDED_WORDS = 15;

const ALLOWED_CAPTURE_STATUSES = [
  'unanswered',
  'draft',
  'captured',
  'submitted',
  'skipped',
];

const ALLOWED_CAPTURE_ACTIONS = ['draft', 'capture', 'submit', 'skip'];

/**
 * Normalizes and sanitizes candidate text response input while preserving
 * paragraph breaks and tabs.
 * @param {unknown} rawText
 * @returns {string}
 */
const sanitizeTextResponse = (rawText) => {
  if (rawText === undefined || rawText === null) return '';
  return String(rawText)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .slice(0, MAX_RESPONSE_LENGTH);
};

/**
 * Computes deterministic text metrics and validation hints for a response.
 * @param {string} text
 * @returns {object}
 */
const analyzeResponseText = (text = '') => {
  const sanitized = sanitizeTextResponse(text);
  const trimmed = sanitized.trim();
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const characterCount = sanitized.length;
  const lineCount = trimmed ? sanitized.split('\n').length : 0;

  return {
    wordCount,
    characterCount,
    lineCount,
    isEmpty: trimmed.length === 0,
    meetsMinLength: wordCount >= MIN_RECOMMENDED_WORDS,
    minWordThreshold: MIN_RECOMMENDED_WORDS,
    maxCharLimit: MAX_RESPONSE_LENGTH,
  };
};

/**
 * Resolves the target captureStatus given existing state, incoming text, and action.
 */
const resolveCaptureStatus = ({
  existingStatus = 'unanswered',
  captureAction = null,
  requestedStatus = null,
  answerText = '',
  isSkipped = false,
  textChanged = false,
}) => {
  const trimmed = String(answerText || '').trim();

  if (isSkipped || captureAction === 'skip' || requestedStatus === 'skipped') {
    return 'skipped';
  }
  if (captureAction === 'submit' || requestedStatus === 'submitted') {
    return trimmed ? 'submitted' : 'unanswered';
  }
  if (captureAction === 'capture' || requestedStatus === 'captured') {
    return trimmed ? 'captured' : 'unanswered';
  }
  if (!trimmed) {
    return 'unanswered';
  }
  if (existingStatus === 'submitted' && !textChanged) {
    return 'submitted';
  }
  if (existingStatus === 'captured' && !textChanged) {
    return 'captured';
  }
  return 'draft';
};

/**
 * Builds or normalizes a single structured question response record.
 */
const buildQuestionResponseRecord = ({
  questionIndex,
  question = null,
  existingRecord = null,
  answerText = '',
  captureAction = null,
  captureStatus = null,
  inputMode = 'text',
  timeSpentSeconds = undefined,
  isSkipped = false,
  audio = undefined,
  now = new Date().toISOString(),
}) => {
  const idx = Math.max(0, Number(questionIndex) || 0);
  const prev = existingRecord && typeof existingRecord === 'object' ? existingRecord : {};
  const sanitizedText = sanitizeTextResponse(
    answerText !== undefined ? answerText : prev.answerText || ''
  );
  const prevText = sanitizeTextResponse(prev.answerText || '');
  const textChanged = sanitizedText !== prevText;
  const metrics = analyzeResponseText(sanitizedText);

  const nextStatus = resolveCaptureStatus({
    existingStatus: prev.captureStatus || 'unanswered',
    captureAction,
    requestedStatus: captureStatus,
    answerText: sanitizedText,
    isSkipped,
    textChanged,
  });

  const prevTime = Math.max(0, Number(prev.timeSpentSeconds) || 0);
  const parsedIncomingTime =
    timeSpentSeconds !== undefined && timeSpentSeconds !== null && Number.isFinite(Number(timeSpentSeconds))
      ? Math.max(0, Math.round(Number(timeSpentSeconds)))
      : prevTime;
  const nextTimeSpent = Math.max(prevTime, parsedIncomingTime);

  const prevRevisions = Math.max(0, Number(prev.revisionCount) || 0);
  const nextRevisions =
    textChanged && !metrics.isEmpty ? prevRevisions + 1 : prevRevisions;

  const startedAt =
    prev.startedAt || (!metrics.isEmpty || nextStatus === 'skipped' ? now : null);
  const submittedAt =
    nextStatus === 'submitted'
      ? prev.submittedAt && !textChanged
        ? prev.submittedAt
        : now
      : nextStatus === 'captured'
        ? prev.submittedAt || null
        : null;

  const resolvedAudio = audio !== undefined ? audio : prev.audio || null;

  return {
    questionIndex: idx,
    questionId: question?.id ?? prev.questionId ?? idx + 1,
    questionTitle: question?.title || prev.questionTitle || `Question ${idx + 1}`,
    topic: question?.topic || question?.category || prev.topic || 'Core Competency',
    answerText: sanitizedText,
    captureStatus: ALLOWED_CAPTURE_STATUSES.includes(nextStatus) ? nextStatus : 'draft',
    inputMode: String(inputMode || prev.inputMode || 'text').toLowerCase() === 'voice' ? 'voice' : 'text',
    wordCount: metrics.wordCount,
    characterCount: metrics.characterCount,
    lineCount: metrics.lineCount,
    timeSpentSeconds: nextTimeSpent,
    revisionCount: nextRevisions,
    isSkipped: nextStatus === 'skipped',
    ...(resolvedAudio ? { audio: resolvedAudio } : {}),
    startedAt,
    lastUpdatedAt: now,
    submittedAt,
    validation: {
      isEmpty: metrics.isEmpty,
      meetsMinLength: metrics.meetsMinLength,
      minWordThreshold: metrics.minWordThreshold,
      maxCharLimit: metrics.maxCharLimit,
    },
  };
};

/**
 * Normalizes and reconciles existing flat `responses` map with `responseRecords`.
 */
const normalizeSessionResponseRecords = (
  questions = [],
  responses = {},
  responseRecords = {}
) => {
  const safeQuestions = Array.isArray(questions) ? questions : [];
  const safeResponses = responses && typeof responses === 'object' ? responses : {};
  const safeRecords =
    responseRecords && typeof responseRecords === 'object' ? responseRecords : {};

  const keys = new Set([
    ...safeQuestions.map((_, idx) => String(idx)),
    ...Object.keys(safeResponses),
    ...Object.keys(safeRecords),
  ]);

  const normalizedRecords = {};
  const normalizedResponses = {};

  for (const rawKey of keys) {
    const idx = Number(rawKey);
    if (!Number.isInteger(idx) || idx < 0) continue;
    const key = String(idx);
    const question = safeQuestions[idx] || null;
    const existingRecord = safeRecords[key] || null;
    const questionIdKey =
      question?.id !== undefined && question?.id !== null ? String(question.id) : null;
    const idCollidesWithQuestionIndex =
      questionIdKey !== null &&
      Number.isInteger(Number(questionIdKey)) &&
      Number(questionIdKey) >= 0 &&
      Number(questionIdKey) < safeQuestions.length &&
      questionIdKey !== key;
    const flatAnswer =
      safeResponses[key] !== undefined
        ? safeResponses[key]
        : questionIdKey && !idCollidesWithQuestionIndex && safeResponses[questionIdKey] !== undefined
          ? safeResponses[questionIdKey]
          : undefined;

    if (existingRecord && flatAnswer === undefined) {
      normalizedRecords[key] = buildQuestionResponseRecord({
        questionIndex: idx,
        question,
        existingRecord,
        answerText: existingRecord.answerText || '',
        captureStatus: existingRecord.captureStatus,
        inputMode: existingRecord.inputMode,
        timeSpentSeconds: existingRecord.timeSpentSeconds,
        isSkipped: existingRecord.isSkipped,
        now: existingRecord.lastUpdatedAt || new Date().toISOString(),
      });
      normalizedResponses[key] = normalizedRecords[key].answerText;
    } else if (existingRecord || flatAnswer !== undefined) {
      const answerText = flatAnswer !== undefined ? flatAnswer : existingRecord?.answerText || '';
      const existingMatchesFlat =
        existingRecord && sanitizeTextResponse(existingRecord.answerText) === sanitizeTextResponse(answerText);

      normalizedRecords[key] = existingMatchesFlat
        ? buildQuestionResponseRecord({
            questionIndex: idx,
            question,
            existingRecord,
            answerText,
            captureStatus: existingRecord.captureStatus,
            inputMode: existingRecord.inputMode,
            timeSpentSeconds: existingRecord.timeSpentSeconds,
            isSkipped: existingRecord.isSkipped,
            now: existingRecord.lastUpdatedAt || new Date().toISOString(),
          })
        : buildQuestionResponseRecord({
            questionIndex: idx,
            question,
            existingRecord,
            answerText,
            now: existingRecord?.lastUpdatedAt || new Date().toISOString(),
          });
      normalizedResponses[key] = normalizedRecords[key].answerText;
    } else if (question) {
      normalizedRecords[key] = buildQuestionResponseRecord({
        questionIndex: idx,
        question,
        answerText: '',
        captureStatus: 'unanswered',
      });
    }
  }

  return {
    responses: normalizedResponses,
    responseRecords: normalizedRecords,
  };
};

/**
 * Merges incoming response updates (flat `responses`, single-question capture,
 * or structured `responseRecords`) into the session's canonical response state.
 */
const mergeSessionResponseCapture = ({
  questions = [],
  existingResponses = {},
  existingRecords = {},
  incomingResponses = null,
  incomingRecords = null,
  singleCapture = null,
  defaultInputMode = 'text',
  finalizeAll = false,
}) => {
  const now = new Date().toISOString();
  const base = normalizeSessionResponseRecords(questions, existingResponses, existingRecords);
  const nextResponses = { ...base.responses };
  const nextRecords = { ...base.responseRecords };
  const safeQuestions = Array.isArray(questions) ? questions : [];

  if (incomingResponses && typeof incomingResponses === 'object') {
    for (const [rawKey, rawVal] of Object.entries(incomingResponses)) {
      const idx = Number(rawKey);
      if (!Number.isInteger(idx) || idx < 0) continue;
      const key = String(idx);
      const question = safeQuestions[idx] || null;
      const incomingRecord = incomingRecords?.[key] || null;

      const record = buildQuestionResponseRecord({
        questionIndex: idx,
        question,
        existingRecord: nextRecords[key],
        answerText: rawVal !== undefined && rawVal !== null ? String(rawVal) : '',
        captureAction: incomingRecord?.captureAction || null,
        captureStatus: incomingRecord?.captureStatus || null,
        inputMode: incomingRecord?.inputMode || defaultInputMode,
        timeSpentSeconds: incomingRecord?.timeSpentSeconds,
        isSkipped: Boolean(incomingRecord?.isSkipped),
        now,
      });

      nextRecords[key] = record;
      nextResponses[key] = record.answerText;
    }
  }

  if (incomingRecords && typeof incomingRecords === 'object') {
    for (const [rawKey, rawRec] of Object.entries(incomingRecords)) {
      const idx = Number(rawKey);
      if (!Number.isInteger(idx) || idx < 0 || !rawRec || typeof rawRec !== 'object') continue;
      const key = String(idx);
      const question = safeQuestions[idx] || null;
      const answerText =
        rawRec.answerText !== undefined
          ? rawRec.answerText
          : rawRec.answer !== undefined
            ? rawRec.answer
            : nextRecords[key]?.answerText ?? nextResponses[key] ?? '';

      const record = buildQuestionResponseRecord({
        questionIndex: idx,
        question,
        existingRecord: nextRecords[key],
        answerText,
        captureAction: rawRec.captureAction || null,
        captureStatus: rawRec.captureStatus || null,
        inputMode: rawRec.inputMode || defaultInputMode,
        timeSpentSeconds: rawRec.timeSpentSeconds,
        isSkipped: Boolean(rawRec.isSkipped),
        audio: rawRec.audio !== undefined ? rawRec.audio : undefined,
        now,
      });

      nextRecords[key] = record;
      nextResponses[key] = record.answerText;
    }
  }

  if (singleCapture && typeof singleCapture === 'object') {
    const idx = Math.max(0, Number(singleCapture.questionIndex) || 0);
    const key = String(idx);
    const question = safeQuestions[idx] || null;
    const answerText =
      singleCapture.answerText !== undefined
        ? singleCapture.answerText
        : singleCapture.answer !== undefined
          ? singleCapture.answer
          : nextRecords[key]?.answerText ?? nextResponses[key] ?? '';

    const record = buildQuestionResponseRecord({
      questionIndex: idx,
      question,
      existingRecord: nextRecords[key],
      answerText,
      captureAction: singleCapture.captureAction || 'capture',
      captureStatus: singleCapture.captureStatus || null,
      inputMode: singleCapture.inputMode || defaultInputMode,
      timeSpentSeconds: singleCapture.timeSpentSeconds,
      isSkipped: Boolean(singleCapture.isSkipped),
      audio: singleCapture.audio !== undefined ? singleCapture.audio : undefined,
      now,
    });

    nextRecords[key] = record;
    nextResponses[key] = record.answerText;
  }

  if (finalizeAll) {
    const total = Math.max(safeQuestions.length, Object.keys(nextRecords).length);
    for (let idx = 0; idx < total; idx += 1) {
      const key = String(idx);
      const existingRec = nextRecords[key];
      const flatText = nextResponses[key] ?? existingRec?.answerText ?? '';
      const trimmed = String(flatText || '').trim();
      if (trimmed) {
        const finalized = buildQuestionResponseRecord({
          questionIndex: idx,
          question: safeQuestions[idx] || null,
          existingRecord: existingRec,
          answerText: flatText,
          captureAction: 'submit',
          inputMode: existingRec?.inputMode || defaultInputMode,
          timeSpentSeconds: existingRec?.timeSpentSeconds,
          now,
        });
        nextRecords[key] = finalized;
        nextResponses[key] = finalized.answerText;
      } else if (!existingRec) {
        nextRecords[key] = buildQuestionResponseRecord({
          questionIndex: idx,
          question: safeQuestions[idx] || null,
          answerText: '',
          captureStatus: 'unanswered',
          now,
        });
      }
    }
  }

  return {
    responses: nextResponses,
    responseRecords: nextRecords,
  };
};

/**
 * Clears/resets the captured response for a single question back to unanswered.
 */
const clearSingleQuestionResponse = ({
  questions = [],
  existingResponses = {},
  existingRecords = {},
  questionIndex = 0,
}) => {
  const idx = Math.max(0, Number(questionIndex) || 0);
  const key = String(idx);
  const base = normalizeSessionResponseRecords(questions, existingResponses, existingRecords);
  const nextResponses = { ...base.responses, [key]: '' };
  const nextRecords = { ...base.responseRecords };

  nextRecords[key] = buildQuestionResponseRecord({
    questionIndex: idx,
    question: Array.isArray(questions) ? questions[idx] || null : null,
    existingRecord: {
      ...(nextRecords[key] || {}),
      timeSpentSeconds: nextRecords[key]?.timeSpentSeconds || 0,
      revisionCount: nextRecords[key]?.revisionCount || 0,
    },
    answerText: '',
    captureStatus: 'unanswered',
    isSkipped: false,
  });

  return {
    responses: nextResponses,
    responseRecords: nextRecords,
    clearedRecord: nextRecords[key],
  };
};

/**
 * Computes an aggregate response capture summary for a session.
 */
const buildResponseCaptureSummary = (questions = [], responseRecords = {}, responses = {}) => {
  const safeQuestions = Array.isArray(questions) ? questions : [];
  const normalized = normalizeSessionResponseRecords(safeQuestions, responses, responseRecords);
  const totalQuestions = safeQuestions.length || Object.keys(normalized.responseRecords).length;

  let answeredCount = 0;
  let draftCount = 0;
  let capturedCount = 0;
  let submittedCount = 0;
  let skippedCount = 0;
  let unansweredCount = 0;
  let totalWords = 0;
  let totalTimeSpentSeconds = 0;

  const questionStatuses = [];

  for (let idx = 0; idx < totalQuestions; idx += 1) {
    const key = String(idx);
    const question = safeQuestions[idx] || null;
    const rec =
      normalized.responseRecords[key] ||
      buildQuestionResponseRecord({
        questionIndex: idx,
        question,
        answerText: '',
        captureStatus: 'unanswered',
      });

    if (rec.captureStatus === 'skipped') {
      skippedCount += 1;
    } else if (!rec.validation.isEmpty) {
      answeredCount += 1;
      if (rec.captureStatus === 'submitted') submittedCount += 1;
      else if (rec.captureStatus === 'captured') capturedCount += 1;
      else draftCount += 1;
    } else {
      unansweredCount += 1;
    }

    totalWords += rec.wordCount || 0;
    totalTimeSpentSeconds += rec.timeSpentSeconds || 0;

    questionStatuses.push({
      questionIndex: idx,
      questionId: rec.questionId,
      captureStatus: rec.captureStatus,
      wordCount: rec.wordCount,
      characterCount: rec.characterCount,
      timeSpentSeconds: rec.timeSpentSeconds,
      lastUpdatedAt: rec.lastUpdatedAt,
    });
  }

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
    readyForSubmission: answeredCount > 0,
    questionStatuses,
  };
};

module.exports = {
  MAX_RESPONSE_LENGTH,
  MIN_RECOMMENDED_WORDS,
  ALLOWED_CAPTURE_STATUSES,
  ALLOWED_CAPTURE_ACTIONS,
  sanitizeTextResponse,
  analyzeResponseText,
  resolveCaptureStatus,
  buildQuestionResponseRecord,
  normalizeSessionResponseRecords,
  mergeSessionResponseCapture,
  clearSingleQuestionResponse,
  buildResponseCaptureSummary,
};
