const db = require('../config/db');
const {
  normalizeSessionResponseRecords,
  mergeSessionResponseCapture,
  clearSingleQuestionResponse,
  buildResponseCaptureSummary,
} = require('../services/mockInterviewResponseCaptureService');
const {
  computeSessionTimeLimitSeconds,
  buildInitialTimerState,
  reconcileTimerState,
  buildTimerSummary,
} = require('../services/mockInterviewTimerService');
const {
  upsertInterviewResponses,
  findResponsesBySessionId,
  deleteResponsesBySessionId,
} = require('./mockInterviewResponseModel');

const ALLOWED_SESSION_STATUSES = ['in_progress', 'completed', 'abandoned'];

const inMemorySessions = new Map();
let inMemorySequence = 1000;

const parseJsonField = (value, fallback) => {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }
  return value;
};

const generateSessionCode = () => {
  const randomDigits = Math.floor(10000 + Math.random() * 90000);
  const timeSuffix = Date.now().toString().slice(-3);
  return `#INT-${randomDigits}${timeSuffix}`;
};

const normalizeSessionIdLookup = (idOrCode) => String(idOrCode || '').trim();

const saveInMemorySession = (session) => {
  inMemorySessions.set(String(session.id), session);
  if (session.sessionCode) {
    inMemorySessions.set(String(session.sessionCode).toLowerCase(), session);
  }
  return session;
};

const getInMemorySession = (idOrCode) => {
  const key = normalizeSessionIdLookup(idOrCode);
  if (!key) return null;
  return inMemorySessions.get(key) || inMemorySessions.get(key.toLowerCase()) || null;
};

const removeInMemorySession = (session) => {
  if (!session) return;
  inMemorySessions.delete(String(session.id));
  if (session.sessionCode) {
    inMemorySessions.delete(String(session.sessionCode).toLowerCase());
  }
};

/**
 * Formats a raw database row into a standardized camelCase session object.
 */
const formatSessionRow = (row) => {
  if (!row) return null;

  const questions = parseJsonField(row.questions, []);
  const rawResponses = parseJsonField(row.responses, {});
  const rawResponseRecords = parseJsonField(row.response_records, {});
  const { responses, responseRecords } = normalizeSessionResponseRecords(
    questions,
    rawResponses,
    rawResponseRecords
  );
  const responseSummary = buildResponseCaptureSummary(
    questions,
    responseRecords,
    responses
  );
  const timeLimitSeconds = computeSessionTimeLimitSeconds(
    questions,
    row.time_limit_seconds
  );
  const durationSeconds = Number(row.duration_seconds) || 0;
  const rawTimerState = parseJsonField(row.timer_state, {});
  const timerState = reconcileTimerState({
    existingTimerState: rawTimerState,
    timeLimitSeconds,
    elapsedSeconds: durationSeconds,
    action: 'sync',
    sessionStatus: row.status || 'in_progress',
    questions,
    now: rawTimerState?.lastSyncedAt || row.updated_at || new Date().toISOString(),
  });
  const timerSummary = buildTimerSummary({
    timerState,
    timeLimitSeconds,
    durationSeconds,
    status: row.status || 'in_progress',
    questions,
  });

  return {
    id: row.id,
    sessionCode: row.session_code,
    userId: row.user_id !== null && row.user_id !== undefined ? Number(row.user_id) : null,
    roleId: row.role_id || null,
    roleTitle: row.role_title || 'Mock Interview',
    category: row.category || 'engineering',
    candidateName: row.candidate_name || 'Candidate',
    jobDescription: row.job_description || '',
    jdAnalysis: parseJsonField(row.jd_analysis, null),
    interviewMode: row.interview_mode || 'text',
    persona: row.persona || 'balanced',
    focusType: row.focus_type || 'balanced',
    difficulty: row.difficulty || 'mixed',
    status: row.status || 'in_progress',
    questions,
    responses,
    responseRecords,
    responseSummary,
    conversationHistory: parseJsonField(row.conversation_history, []),
    currentQuestionIndex: Number(row.current_question_index) || 0,
    followUpCounts: parseJsonField(row.follow_up_counts, {}),
    questionEvaluations: parseJsonField(row.question_evaluations, []),
    evaluation: parseJsonField(row.evaluation, null),
    overallScore:
      row.overall_score !== null && row.overall_score !== undefined
        ? Number(row.overall_score)
        : null,
    durationSeconds,
    timeLimitSeconds,
    timerState,
    timerSummary,
    startedAt: row.started_at || row.created_at || new Date().toISOString(),
    completedAt: row.completed_at || null,
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
  };
};

/**
 * Verifies whether the caller is authorized to read or modify a session.
 */
const assertSessionAccess = (existing, user = null, action = 'access') => {
  if (!existing) {
    const error = new Error('Mock interview session not found.');
    error.statusCode = 404;
    throw error;
  }

  if (existing.userId === null || existing.userId === undefined) {
    return;
  }

  if (!user || !user.id) {
    const error = new Error(`Authentication required to ${action} this mock interview session.`);
    error.statusCode = 401;
    throw error;
  }

  const isAdmin = user.role === 'admin';
  if (!isAdmin && Number(existing.userId) !== Number(user.id)) {
    const error = new Error(`Access denied. You do not have permission to ${action} this mock interview session.`);
    error.statusCode = 403;
    throw error;
  }
};

/**
 * Creates and persists a new Mock Interview session.
 */
const createInterviewSession = async (data = {}, user = null, executor = db) => {
  const userId = user && user.id ? Number(user.id) : data.userId ? Number(data.userId) : null;
  const sessionCode = (data.sessionCode && String(data.sessionCode).trim()) || generateSessionCode();
  const roleId = data.roleId ? String(data.roleId).trim() : null;
  const roleTitle = (data.roleTitle && String(data.roleTitle).trim()) || 'Mock Interview';
  const category = (data.category && String(data.category).trim().toLowerCase()) || 'engineering';
  const candidateName =
    (data.candidateName && String(data.candidateName).trim()) ||
    (user && user.fullName) ||
    'Candidate';
  const jobDescription = data.jobDescription ? String(data.jobDescription).trim() : '';
  const jdAnalysis = data.jdAnalysis && typeof data.jdAnalysis === 'object' ? data.jdAnalysis : null;
  const interviewMode = String(data.interviewMode || 'text').toLowerCase() === 'voice' ? 'voice' : 'text';
  const persona = ['supportive', 'balanced', 'strict'].includes(String(data.persona || '').toLowerCase())
    ? String(data.persona).toLowerCase()
    : 'balanced';
  const focusType = (data.focusType && String(data.focusType).toLowerCase()) || 'balanced';
  const difficulty = (data.difficulty && String(data.difficulty).toLowerCase()) || 'mixed';
  const questions = Array.isArray(data.questions) ? data.questions : [];
  const rawResponses = data.responses && typeof data.responses === 'object' ? data.responses : {};
  const rawRecords = data.responseRecords && typeof data.responseRecords === 'object' ? data.responseRecords : {};
  const { responses, responseRecords } = mergeSessionResponseCapture({
    questions,
    existingResponses: {},
    existingRecords: {},
    incomingResponses: rawResponses,
    incomingRecords: rawRecords,
    defaultInputMode: interviewMode,
  });
  const responseSummary = buildResponseCaptureSummary(questions, responseRecords, responses);
  const conversationHistory = Array.isArray(data.conversationHistory) ? data.conversationHistory : [];
  const currentQuestionIndex = Math.max(0, Number(data.currentQuestionIndex) || 0);
  const followUpCounts = data.followUpCounts && typeof data.followUpCounts === 'object' ? data.followUpCounts : {};
  const explicitLimitSeconds =
    data.timeLimitSeconds !== undefined && data.timeLimitSeconds !== null
      ? Number(data.timeLimitSeconds)
      : data.durationMinutes !== undefined && data.durationMinutes !== null
        ? Number(data.durationMinutes) * 60
        : null;
  const timeLimitSeconds = computeSessionTimeLimitSeconds(questions, explicitLimitSeconds);
  const timerState = buildInitialTimerState({ timeLimitSeconds, questions });
  const timerSummary = buildTimerSummary({
    timerState,
    timeLimitSeconds,
    durationSeconds: 0,
    status: 'in_progress',
    questions,
  });

  try {
    const query = `
      INSERT INTO mock_interview_sessions (
        session_code, user_id, role_id, role_title, category, candidate_name,
        job_description, jd_analysis, interview_mode, persona, focus_type, difficulty,
        status, questions, responses, conversation_history, current_question_index,
        follow_up_counts, response_records, time_limit_seconds, timer_state,
        question_evaluations, duration_seconds, started_at, created_at, updated_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8::jsonb, $9, $10, $11, $12,
        'in_progress', $13::jsonb, $14::jsonb, $15::jsonb, $16,
        $17::jsonb, $18::jsonb, $19, $20::jsonb,
        '[]'::jsonb, 0, NOW(), NOW(), NOW()
      )
      RETURNING *;
    `;
    const values = [
      sessionCode,
      userId,
      roleId,
      roleTitle,
      category,
      candidateName,
      jobDescription,
      jdAnalysis ? JSON.stringify(jdAnalysis) : null,
      interviewMode,
      persona,
      focusType,
      difficulty,
      JSON.stringify(questions),
      JSON.stringify(responses),
      JSON.stringify(conversationHistory),
      currentQuestionIndex,
      JSON.stringify(followUpCounts),
      JSON.stringify(responseRecords),
      timeLimitSeconds,
      JSON.stringify(timerState),
    ];

    const result = await executor.query(query, values);
    if (result && result.rows && result.rows.length > 0) {
      return formatSessionRow(result.rows[0]);
    }
  } catch (err) {
    console.warn('Database query failed in createInterviewSession, using in-memory store:', err.message);
  }

  const now = new Date().toISOString();
  const fallbackSession = {
    id: ++inMemorySequence,
    sessionCode,
    userId,
    roleId,
    roleTitle,
    category,
    candidateName,
    jobDescription,
    jdAnalysis,
    interviewMode,
    persona,
    focusType,
    difficulty,
    status: 'in_progress',
    questions,
    responses,
    responseRecords,
    responseSummary,
    conversationHistory,
    currentQuestionIndex,
    followUpCounts,
    questionEvaluations: [],
    evaluation: null,
    overallScore: null,
    durationSeconds: 0,
    timeLimitSeconds,
    timerState,
    timerSummary,
    startedAt: now,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  return saveInMemorySession(fallbackSession);
};

/**
 * Lists mock interview sessions with optional user, status, role, search, and pagination filters.
 */
const findAllInterviewSessions = async (filters = {}, executor = db) => {
  const { userId, includeGuest = false, status, roleId, search, page, limit } = filters;

  try {
    let query = `SELECT * FROM mock_interview_sessions WHERE 1=1`;
    const params = [];

    if (userId) {
      params.push(Number(userId));
      query += includeGuest
        ? ` AND (user_id = $${params.length} OR user_id IS NULL)`
        : ` AND user_id = $${params.length}`;
    } else if (filters.onlyPublicGuest) {
      query += ` AND user_id IS NULL`;
    }

    if (status && ALLOWED_SESSION_STATUSES.includes(String(status).toLowerCase())) {
      params.push(String(status).toLowerCase());
      query += ` AND status = $${params.length}`;
    }

    if (roleId) {
      params.push(String(roleId).trim());
      query += ` AND role_id = $${params.length}`;
    }

    if (search && String(search).trim()) {
      params.push(`%${String(search).trim().toLowerCase()}%`);
      const idx = params.length;
      query += ` AND (LOWER(role_title) LIKE $${idx} OR LOWER(candidate_name) LIKE $${idx} OR LOWER(session_code) LIKE $${idx})`;
    }

    query += ` ORDER BY updated_at DESC, id DESC`;

    if (limit && Number(limit) > 0) {
      const take = Math.min(100, Number(limit));
      const skip = page && Number(page) > 1 ? (Number(page) - 1) * take : 0;
      params.push(take);
      query += ` LIMIT $${params.length}`;
      params.push(skip);
      query += ` OFFSET $${params.length}`;
    }

    const result = await executor.query(query, params);
    if (result && Array.isArray(result.rows)) {
      return result.rows.map(formatSessionRow);
    }
  } catch (err) {
    console.warn('Database query failed in findAllInterviewSessions, reading in-memory store:', err.message);
  }

  const seenIds = new Set();
  const uniqueSessions = [];
  for (const session of inMemorySessions.values()) {
    if (!seenIds.has(session.id)) {
      seenIds.add(session.id);
      uniqueSessions.push(session);
    }
  }

  return uniqueSessions
    .filter((session) => {
      if (userId && Number(session.userId) !== Number(userId)) {
        if (!(includeGuest && session.userId === null)) return false;
      } else if (filters.onlyPublicGuest && session.userId !== null) {
        return false;
      }
      if (status && session.status !== String(status).toLowerCase()) return false;
      if (roleId && session.roleId !== String(roleId).trim()) return false;
      if (search && String(search).trim()) {
        const q = String(search).trim().toLowerCase();
        const matches =
          session.roleTitle.toLowerCase().includes(q) ||
          session.candidateName.toLowerCase().includes(q) ||
          session.sessionCode.toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
};

/**
 * Retrieves a single mock interview session by numeric ID or sessionCode.
 */
const findInterviewSessionById = async (idOrCode, executor = db) => {
  const lookup = normalizeSessionIdLookup(idOrCode);
  if (!lookup) return null;

  try {
    const query = `
      SELECT * FROM mock_interview_sessions
      WHERE CAST(id AS TEXT) = $1 OR LOWER(session_code) = LOWER($1)
      LIMIT 1;
    `;
    const result = await executor.query(query, [lookup]);
    if (result && result.rows && result.rows.length > 0) {
      return formatSessionRow(result.rows[0]);
    }
  } catch (err) {
    console.warn('Database query failed in findInterviewSessionById, checking in-memory store:', err.message);
  }

  return getInMemorySession(lookup);
};

/**
 * Updates mutable session progress fields (responses, responseRecords, question index, duration, mode, persona).
 */
const updateInterviewSession = async (idOrCode, data = {}, user = null, executor = db) => {
  const existing = await findInterviewSessionById(idOrCode, executor);
  assertSessionAccess(existing, user, 'update');

  const interviewMode =
    data.interviewMode !== undefined
      ? String(data.interviewMode).toLowerCase() === 'voice'
        ? 'voice'
        : 'text'
      : existing.interviewMode;

  let mergedResponses;
  let mergedResponseRecords;

  if (data.replaceResponseState && data.responses && data.responseRecords) {
    mergedResponses = data.responses;
    mergedResponseRecords = data.responseRecords;
  } else {
    const mergedCapture = mergeSessionResponseCapture({
      questions: existing.questions,
      existingResponses: existing.responses,
      existingRecords: existing.responseRecords,
      incomingResponses:
        data.responses && typeof data.responses === 'object' ? data.responses : null,
      incomingRecords:
        data.responseRecords && typeof data.responseRecords === 'object'
          ? data.responseRecords
          : null,
      singleCapture: data.singleCapture || null,
      defaultInputMode: interviewMode,
    });
    mergedResponses = mergedCapture.responses;
    mergedResponseRecords = mergedCapture.responseRecords;
  }

  const responseSummary = buildResponseCaptureSummary(
    existing.questions,
    mergedResponseRecords,
    mergedResponses
  );

  const currentQuestionIndex =
    data.currentQuestionIndex !== undefined
      ? Math.max(0, Number(data.currentQuestionIndex) || 0)
      : existing.currentQuestionIndex;

  const durationSeconds =
    data.durationSeconds !== undefined
      ? Math.max(0, Number(data.durationSeconds) || 0)
      : existing.durationSeconds;

  const persona =
    data.persona !== undefined &&
    ['supportive', 'balanced', 'strict'].includes(String(data.persona).toLowerCase())
      ? String(data.persona).toLowerCase()
      : existing.persona;

  const status =
    data.status !== undefined && ALLOWED_SESSION_STATUSES.includes(String(data.status).toLowerCase())
      ? String(data.status).toLowerCase()
      : existing.status;

  const conversationHistory = Array.isArray(data.conversationHistory)
    ? data.conversationHistory
    : existing.conversationHistory;

  const followUpCounts =
    data.followUpCounts && typeof data.followUpCounts === 'object'
      ? data.followUpCounts
      : existing.followUpCounts;

  const questionEvaluations = Array.isArray(data.questionEvaluations)
    ? data.questionEvaluations
    : existing.questionEvaluations;

  const timeLimitSeconds =
    data.timeLimitSeconds !== undefined && data.timeLimitSeconds !== null
      ? computeSessionTimeLimitSeconds(existing.questions, data.timeLimitSeconds)
      : existing.timeLimitSeconds || computeSessionTimeLimitSeconds(existing.questions);

  const timerState = reconcileTimerState({
    existingTimerState:
      data.timerState && typeof data.timerState === 'object'
        ? { ...(existing.timerState || {}), ...data.timerState }
        : existing.timerState || {},
    timeLimitSeconds,
    elapsedSeconds: durationSeconds,
    action: data.timerAction || 'sync',
    sessionStatus: status,
    questions: existing.questions,
    graceSeconds: data.graceSeconds || 0,
  });

  const effectiveDurationSeconds =
    data.timerAction === 'reset' ? 0 : Math.max(durationSeconds, timerState.elapsedSeconds || 0);
  const timerSummary = buildTimerSummary({
    timerState,
    timeLimitSeconds: timerState.timeLimitSeconds,
    durationSeconds: effectiveDurationSeconds,
    status,
    questions: existing.questions,
  });

  try {
    const query = `
      UPDATE mock_interview_sessions
      SET
        responses = $1::jsonb,
        current_question_index = $2,
        duration_seconds = $3,
        interview_mode = $4,
        persona = $5,
        status = $6,
        conversation_history = $7::jsonb,
        follow_up_counts = $8::jsonb,
        question_evaluations = $9::jsonb,
        response_records = $10::jsonb,
        time_limit_seconds = $11,
        timer_state = $12::jsonb,
        updated_at = NOW()
      WHERE id = $13
      RETURNING *;
    `;
    const values = [
      JSON.stringify(mergedResponses),
      currentQuestionIndex,
      effectiveDurationSeconds,
      interviewMode,
      persona,
      status,
      JSON.stringify(conversationHistory),
      JSON.stringify(followUpCounts),
      JSON.stringify(questionEvaluations),
      JSON.stringify(mergedResponseRecords),
      timerState.timeLimitSeconds,
      JSON.stringify(timerState),
      existing.id,
    ];
    const result = await executor.query(query, values);
    if (result && result.rows && result.rows.length > 0) {
      const formatted = formatSessionRow(result.rows[0]);
      if (
        data.responses !== undefined ||
        data.responseRecords !== undefined ||
        data.singleCapture ||
        data.replaceResponseState
      ) {
        await upsertInterviewResponses(formatted, executor).catch(() => {});
      }
      return formatted;
    }
  } catch (err) {
    console.warn('Database query failed in updateInterviewSession, updating in-memory store:', err.message);
  }

  const updated = {
    ...existing,
    responses: mergedResponses,
    responseRecords: mergedResponseRecords,
    responseSummary,
    currentQuestionIndex,
    durationSeconds: effectiveDurationSeconds,
    timeLimitSeconds: timerState.timeLimitSeconds,
    timerState,
    timerSummary,
    interviewMode,
    persona,
    status,
    conversationHistory,
    followUpCounts,
    questionEvaluations,
    updatedAt: new Date().toISOString(),
  };
  const saved = saveInMemorySession(updated);
  if (
    data.responses !== undefined ||
    data.responseRecords !== undefined ||
    data.singleCapture ||
    data.replaceResponseState
  ) {
    await upsertInterviewResponses(saved, executor).catch(() => {});
  }
  return saved;
};

/**
 * Replaces a session's question set with newly loaded JD-based questions and updates JD context.
 */
const replaceSessionQuestions = async (idOrCode, data = {}, user = null, executor = db) => {
  const existing = await findInterviewSessionById(idOrCode, executor);
  assertSessionAccess(existing, user, 'update');

  const questions = Array.isArray(data.questions) ? data.questions : existing.questions;
  const roleId = data.roleId !== undefined ? data.roleId : existing.roleId;
  const roleTitle =
    typeof data.roleTitle === 'string' && data.roleTitle.trim()
      ? data.roleTitle.trim()
      : existing.roleTitle;
  const category =
    typeof data.category === 'string' && data.category.trim()
      ? data.category.trim().toLowerCase()
      : existing.category;
  const jobDescription =
    data.jobDescription !== undefined ? String(data.jobDescription || '').trim() : existing.jobDescription;
  const jdAnalysis = data.jdAnalysis !== undefined ? data.jdAnalysis : existing.jdAnalysis;
  const focusType = data.focusType || existing.focusType;
  const difficulty = data.difficulty || existing.difficulty;
  const conversationHistory = Array.isArray(data.conversationHistory)
    ? data.conversationHistory
    : existing.conversationHistory;
  const timeLimitSeconds = computeSessionTimeLimitSeconds(questions);
  const timerState = buildInitialTimerState({ timeLimitSeconds, questions });
  const timerSummary = buildTimerSummary({
    timerState,
    timeLimitSeconds,
    durationSeconds: 0,
    status: 'in_progress',
    questions,
  });

  try {
    const query = `
      UPDATE mock_interview_sessions
      SET
        questions = $1::jsonb,
        role_id = $2,
        role_title = $3,
        category = $4,
        job_description = $5,
        jd_analysis = $6::jsonb,
        focus_type = $7,
        difficulty = $8,
        responses = '{}'::jsonb,
        response_records = '{}'::jsonb,
        current_question_index = 0,
        follow_up_counts = '{}'::jsonb,
        question_evaluations = '[]'::jsonb,
        conversation_history = $9::jsonb,
        duration_seconds = 0,
        time_limit_seconds = $11,
        timer_state = $12::jsonb,
        updated_at = NOW()
      WHERE id = $10
      RETURNING *;
    `;
    const values = [
      JSON.stringify(questions),
      roleId,
      roleTitle,
      category,
      jobDescription,
      jdAnalysis ? JSON.stringify(jdAnalysis) : null,
      focusType,
      difficulty,
      JSON.stringify(conversationHistory),
      existing.id,
      timeLimitSeconds,
      JSON.stringify(timerState),
    ];
    const result = await executor.query(query, values);
    if (result && result.rows && result.rows.length > 0) {
      await deleteResponsesBySessionId(existing.id, executor).catch(() => {});
      return formatSessionRow(result.rows[0]);
    }
  } catch (err) {
    console.warn('Database query failed in replaceSessionQuestions, updating in-memory store:', err.message);
  }

  const updated = {
    ...existing,
    questions,
    roleId,
    roleTitle,
    category,
    jobDescription,
    jdAnalysis,
    focusType,
    difficulty,
    responses: {},
    responseRecords: {},
    responseSummary: buildResponseCaptureSummary(questions, {}, {}),
    durationSeconds: 0,
    timeLimitSeconds,
    timerState,
    timerSummary,
    currentQuestionIndex: 0,
    followUpCounts: {},
    questionEvaluations: [],
    conversationHistory,
    updatedAt: new Date().toISOString(),
  };
  return saveInMemorySession(updated);
};

/**
 * Persists a candidate turn and AI agent response onto the session.
 */
const appendSessionTurn = async (idOrCode, turnData = {}, user = null, executor = db) => {
  const existing = await findInterviewSessionById(idOrCode, executor);
  assertSessionAccess(existing, user, 'update');

  const questionIndex = Number.isInteger(Number(turnData.questionIndex))
    ? Number(turnData.questionIndex)
    : existing.currentQuestionIndex;
  const key = String(questionIndex);

  const nextResponses = {
    ...existing.responses,
    ...(turnData.answer !== undefined ? { [key]: turnData.answer } : {}),
  };

  const nextFollowUpCounts = { ...existing.followUpCounts };
  if (turnData.agentResponse?.action === 'follow_up') {
    nextFollowUpCounts[key] = (Number(nextFollowUpCounts[key]) || 0) + 1;
  }

  const now = new Date().toISOString();
  const nextHistory = [...(existing.conversationHistory || [])];
  if (turnData.answer) {
    nextHistory.push({
      role: 'candidate',
      questionIndex,
      text: turnData.answer,
      timestamp: now,
    });
  }
  if (turnData.agentResponse) {
    nextHistory.push({
      role: 'ai',
      questionIndex,
      action: turnData.agentResponse.action,
      text: turnData.agentResponse.interviewerMessage,
      followUpQuestion: turnData.agentResponse.followUpQuestion || null,
      microFeedback: turnData.agentResponse.microFeedback || null,
      answerSignal: turnData.agentResponse.answerSignal || null,
      timestamp: now,
    });
  }

  const totalQuestions = Array.isArray(existing.questions) ? existing.questions.length : 0;
  let nextQuestionIndex = existing.currentQuestionIndex;
  if (turnData.agentResponse?.shouldAdvance && totalQuestions > 0) {
    nextQuestionIndex = Math.min(totalQuestions - 1, questionIndex + 1);
  }

  const nextQuestionEvaluations = [...(existing.questionEvaluations || [])];
  if (turnData.answerEvaluation) {
    const existingIdx = nextQuestionEvaluations.findIndex(
      (item) => Number(item.questionIndex) === questionIndex
    );
    const entry = {
      questionIndex,
      questionId: turnData.questionId ?? existing.questions?.[questionIndex]?.id ?? questionIndex + 1,
      ...turnData.answerEvaluation,
    };
    if (existingIdx >= 0) {
      nextQuestionEvaluations[existingIdx] = entry;
    } else {
      nextQuestionEvaluations.push(entry);
    }
  }

  return updateInterviewSession(
    existing.id,
    {
      responses: nextResponses,
      singleCapture:
        turnData.answer !== undefined
          ? {
              questionIndex,
              answerText: turnData.answer,
              captureAction: 'submit',
              inputMode: existing.interviewMode || 'text',
              timeSpentSeconds: turnData.questionTimeSpentSeconds,
            }
          : null,
      conversationHistory: nextHistory,
      followUpCounts: nextFollowUpCounts,
      currentQuestionIndex: nextQuestionIndex,
      questionEvaluations: nextQuestionEvaluations,
      durationSeconds: turnData.durationSeconds,
    },
    user,
    executor
  );
};

/**
 * Captures and persists one or more candidate text responses (draft, captured, submitted, or skipped)
 * onto an active mock interview session.
 */
const captureSessionResponse = async (idOrCode, captureData = {}, user = null, executor = db) => {
  const existing = await findInterviewSessionById(idOrCode, executor);
  assertSessionAccess(existing, user, 'update');

  if (existing.status !== 'in_progress') {
    const error = new Error(`Cannot capture responses for a session with status '${existing.status}'.`);
    error.statusCode = 400;
    throw error;
  }

  const totalQuestions = Array.isArray(existing.questions) ? existing.questions.length : 0;
  const hasSingleIndex =
    captureData.questionIndex !== undefined && captureData.questionIndex !== null;
  const singleQuestionIndex = hasSingleIndex
    ? Math.max(0, Number(captureData.questionIndex) || 0)
    : existing.currentQuestionIndex;

  if (totalQuestions > 0 && hasSingleIndex && singleQuestionIndex >= totalQuestions) {
    const error = new Error(
      `Invalid questionIndex ${singleQuestionIndex}. Session has ${totalQuestions} questions.`
    );
    error.statusCode = 400;
    throw error;
  }

  const hasIncomingText =
    captureData.answerText !== undefined ||
    captureData.answer !== undefined ||
    captureData.responseText !== undefined ||
    captureData.isSkipped === true ||
    captureData.captureAction === 'skip';

  const singleCapture = hasIncomingText
    ? {
        questionIndex: singleQuestionIndex,
        answerText:
          captureData.answerText !== undefined
            ? captureData.answerText
            : captureData.answer !== undefined
              ? captureData.answer
              : captureData.responseText,
        captureAction: captureData.captureAction || 'capture',
        captureStatus: captureData.captureStatus || null,
        inputMode: captureData.inputMode || existing.interviewMode || 'text',
        timeSpentSeconds: captureData.timeSpentSeconds,
        isSkipped: Boolean(captureData.isSkipped),
      }
    : null;

  let nextQuestionIndex =
    captureData.currentQuestionIndex !== undefined
      ? Math.max(0, Number(captureData.currentQuestionIndex) || 0)
      : singleQuestionIndex;

  if (captureData.advanceToNext && totalQuestions > 0) {
    nextQuestionIndex = Math.min(totalQuestions - 1, singleQuestionIndex + 1);
  }

  const updatedSession = await updateInterviewSession(
    existing.id,
    {
      responses:
        captureData.responses && typeof captureData.responses === 'object'
          ? captureData.responses
          : undefined,
      responseRecords:
        captureData.responseRecords && typeof captureData.responseRecords === 'object'
          ? captureData.responseRecords
          : undefined,
      singleCapture,
      currentQuestionIndex: nextQuestionIndex,
      durationSeconds: captureData.durationSeconds,
      interviewMode: captureData.interviewMode,
    },
    user,
    executor
  );

  const savedResponses = await upsertInterviewResponses(updatedSession, executor).catch(() => []);

  return {
    session: updatedSession,
    capturedRecord: updatedSession.responseRecords?.[String(singleQuestionIndex)] || null,
    savedResponses,
    responseSummary: updatedSession.responseSummary,
  };
};

/**
 * Saves one or more candidate interview responses (draft, captured, or submitted)
 * to both `mock_interview_sessions` and the normalized `mock_interview_responses` table.
 */
const saveInterviewResponses = async (idOrCode, saveData = {}, user = null, executor = db) => {
  const existing = await findInterviewSessionById(idOrCode, executor);
  assertSessionAccess(existing, user, 'update');

  if (existing.status !== 'in_progress') {
    const error = new Error(`Cannot save responses for a session with status '${existing.status}'.`);
    error.statusCode = 400;
    throw error;
  }

  const hasSingle =
    saveData.questionIndex !== undefined &&
    saveData.questionIndex !== null &&
    (saveData.answerText !== undefined ||
      saveData.answer !== undefined ||
      saveData.responseText !== undefined ||
      saveData.isSkipped === true ||
      saveData.captureAction === 'skip');

  const updatedSession = await updateInterviewSession(
    existing.id,
    {
      responses:
        saveData.responses && typeof saveData.responses === 'object'
          ? saveData.responses
          : undefined,
      responseRecords:
        saveData.responseRecords && typeof saveData.responseRecords === 'object'
          ? saveData.responseRecords
          : undefined,
      singleCapture: hasSingle
        ? {
            questionIndex: Number(saveData.questionIndex),
            answerText:
              saveData.answerText !== undefined
                ? saveData.answerText
                : saveData.answer !== undefined
                  ? saveData.answer
                  : saveData.responseText,
            captureAction: saveData.captureAction || 'capture',
            captureStatus: saveData.captureStatus || null,
            inputMode: saveData.inputMode || existing.interviewMode || 'text',
            timeSpentSeconds: saveData.timeSpentSeconds,
            isSkipped: Boolean(saveData.isSkipped),
          }
        : null,
      currentQuestionIndex: saveData.currentQuestionIndex,
      durationSeconds: saveData.durationSeconds,
      interviewMode: saveData.interviewMode,
    },
    user,
    executor
  );

  const savedResponses =
    (await upsertInterviewResponses(updatedSession, executor).catch(() => [])) ||
    (await findResponsesBySessionId(updatedSession.id, executor).catch(() => []));

  return {
    session: updatedSession,
    savedResponses,
    responseSummary: updatedSession.responseSummary,
  };
};

/**
 * Clears a candidate's captured response for a specific question index.
 */
const clearSessionQuestionResponse = async (idOrCode, questionIndex, user = null, executor = db) => {
  const existing = await findInterviewSessionById(idOrCode, executor);
  assertSessionAccess(existing, user, 'update');

  if (existing.status !== 'in_progress') {
    const error = new Error(`Cannot clear responses for a session with status '${existing.status}'.`);
    error.statusCode = 400;
    throw error;
  }

  const totalQuestions = Array.isArray(existing.questions) ? existing.questions.length : 0;
  const idx = Number(questionIndex);
  if (!Number.isInteger(idx) || idx < 0 || (totalQuestions > 0 && idx >= totalQuestions)) {
    const error = new Error('Valid questionIndex is required to clear a response.');
    error.statusCode = 400;
    throw error;
  }

  const cleared = clearSingleQuestionResponse({
    questions: existing.questions,
    existingResponses: existing.responses,
    existingRecords: existing.responseRecords,
    questionIndex: idx,
  });

  const updatedSession = await updateInterviewSession(
    existing.id,
    {
      replaceResponseState: true,
      responses: cleared.responses,
      responseRecords: cleared.responseRecords,
    },
    user,
    executor
  );

  return {
    session: updatedSession,
    clearedRecord: cleared.clearedRecord,
    responseSummary: updatedSession.responseSummary,
  };
};

/**
 * Synchronizes, pauses, resumes, or expires the session's interview timer.
 */
const syncSessionTimer = async (idOrCode, timerData = {}, user = null, executor = db) => {
  const existing = await findInterviewSessionById(idOrCode, executor);
  assertSessionAccess(existing, user, 'update');

  if (existing.status !== 'in_progress') {
    const error = new Error(`Cannot update timer for a session with status '${existing.status}'.`);
    error.statusCode = 400;
    throw error;
  }

  const incomingElapsed =
    timerData.elapsedSeconds !== undefined
      ? timerData.elapsedSeconds
      : timerData.durationSeconds;

  let nextRecords = null;
  if (
    timerData.questionIndex !== undefined &&
    timerData.questionTimeSpentSeconds !== undefined
  ) {
    const qIdx = Math.max(0, Number(timerData.questionIndex) || 0);
    const key = String(qIdx);
    const existingRec = existing.responseRecords?.[key] || {};
    nextRecords = {
      [key]: {
        ...existingRec,
        questionIndex: qIdx,
        timeSpentSeconds: Math.max(
          Number(existingRec.timeSpentSeconds) || 0,
          Math.max(0, Math.round(Number(timerData.questionTimeSpentSeconds) || 0))
        ),
      },
    };
  }

  const updatedSession = await updateInterviewSession(
    existing.id,
    {
      durationSeconds: incomingElapsed,
      timeLimitSeconds: timerData.timeLimitSeconds,
      timerAction: timerData.action || 'sync',
      graceSeconds: timerData.graceSeconds || 0,
      currentQuestionIndex: timerData.currentQuestionIndex,
      responseRecords: nextRecords,
    },
    user,
    executor
  );

  return {
    session: updatedSession,
    timerState: updatedSession.timerState,
    timerSummary: updatedSession.timerSummary,
  };
};

/**
 * Completes a mock interview session and stores the AI evaluation report.
 */
const completeInterviewSession = async (idOrCode, completionData = {}, user = null, executor = db) => {
  const existing = await findInterviewSessionById(idOrCode, executor);
  assertSessionAccess(existing, user, 'complete');

  const finalizedCapture = mergeSessionResponseCapture({
    questions: existing.questions,
    existingResponses: existing.responses,
    existingRecords: existing.responseRecords,
    incomingResponses:
      completionData.responses && typeof completionData.responses === 'object'
        ? completionData.responses
        : null,
    incomingRecords:
      completionData.responseRecords && typeof completionData.responseRecords === 'object'
        ? completionData.responseRecords
        : null,
    defaultInputMode: existing.interviewMode || 'text',
    finalizeAll: true,
  });

  const mergedResponses = finalizedCapture.responses;
  const mergedResponseRecords = finalizedCapture.responseRecords;
  const responseSummary = buildResponseCaptureSummary(
    existing.questions,
    mergedResponseRecords,
    mergedResponses
  );

  const durationSeconds =
    completionData.durationSeconds !== undefined
      ? Math.max(0, Number(completionData.durationSeconds) || 0)
      : existing.durationSeconds;

  const evaluation = completionData.evaluation || existing.evaluation || null;
  const overallScore =
    evaluation && evaluation.overallScore !== undefined
      ? Number(evaluation.overallScore)
      : completionData.overallScore !== undefined
        ? Number(completionData.overallScore)
        : existing.overallScore;

  const questionEvaluations = Array.isArray(evaluation?.questionEvaluations)
    ? evaluation.questionEvaluations
    : existing.questionEvaluations;

  const finalizedTimerState = reconcileTimerState({
    existingTimerState: existing.timerState || {},
    timeLimitSeconds: existing.timeLimitSeconds,
    elapsedSeconds: durationSeconds,
    action: 'sync',
    sessionStatus: 'completed',
    questions: existing.questions,
  });
  const finalizedTimerSummary = buildTimerSummary({
    timerState: finalizedTimerState,
    timeLimitSeconds: finalizedTimerState.timeLimitSeconds,
    durationSeconds,
    status: 'completed',
    questions: existing.questions,
  });

  try {
    const query = `
      UPDATE mock_interview_sessions
      SET
        status = 'completed',
        responses = $1::jsonb,
        duration_seconds = $2,
        evaluation = $3::jsonb,
        overall_score = $4,
        question_evaluations = $5::jsonb,
        response_records = $6::jsonb,
        timer_state = $7::jsonb,
        completed_at = NOW(),
        updated_at = NOW()
      WHERE id = $8
      RETURNING *;
    `;
    const values = [
      JSON.stringify(mergedResponses),
      durationSeconds,
      evaluation ? JSON.stringify(evaluation) : null,
      overallScore !== null && overallScore !== undefined ? overallScore : null,
      JSON.stringify(questionEvaluations),
      JSON.stringify(mergedResponseRecords),
      JSON.stringify(finalizedTimerState),
      existing.id,
    ];
    const result = await executor.query(query, values);
    if (result && result.rows && result.rows.length > 0) {
      const formatted = formatSessionRow(result.rows[0]);
      await upsertInterviewResponses(formatted, executor).catch(() => {});
      return formatted;
    }
  } catch (err) {
    console.warn('Database query failed in completeInterviewSession, updating in-memory store:', err.message);
  }

  const now = new Date().toISOString();
  const completed = {
    ...existing,
    status: 'completed',
    responses: mergedResponses,
    responseRecords: mergedResponseRecords,
    responseSummary,
    durationSeconds,
    timeLimitSeconds: finalizedTimerState.timeLimitSeconds,
    timerState: finalizedTimerState,
    timerSummary: finalizedTimerSummary,
    evaluation,
    overallScore,
    questionEvaluations,
    completedAt: now,
    updatedAt: now,
  };
  return saveInMemorySession(completed);
};

/**
 * Attaches uploaded audio metadata to a specific question response in an active session.
 */
const attachSessionQuestionAudio = async (
  idOrCode,
  questionIndex,
  audioMeta = {},
  options = {},
  user = null,
  executor = db
) => {
  const existing = await findInterviewSessionById(idOrCode, executor);
  assertSessionAccess(existing, user, 'update');

  if (existing.status !== 'in_progress') {
    const error = new Error(
      `Cannot upload audio for a session with status '${existing.status}'.`
    );
    error.statusCode = 400;
    throw error;
  }

  const totalQuestions = Array.isArray(existing.questions) ? existing.questions.length : 0;
  const idx = Number(questionIndex);
  if (!Number.isInteger(idx) || idx < 0 || (totalQuestions > 0 && idx >= totalQuestions)) {
    const error = new Error(
      `Invalid questionIndex ${questionIndex}. Session has ${totalQuestions} questions.`
    );
    error.statusCode = 400;
    throw error;
  }

  const key = String(idx);
  const existingRecord = existing.responseRecords?.[key] || {};
  const previousAudio = existingRecord.audio || null;
  const incomingTranscript =
    options.transcriptText !== undefined
      ? options.transcriptText
      : existingRecord.answerText ?? existing.responses?.[key] ?? '';

  const updatedSession = await updateInterviewSession(
    existing.id,
    {
      singleCapture: {
        questionIndex: idx,
        answerText: incomingTranscript,
        captureAction:
          options.captureAction ||
          (existingRecord.captureStatus === 'submitted'
            ? 'submit'
            : String(incomingTranscript || '').trim()
              ? 'capture'
              : 'draft'),
        captureStatus: existingRecord.captureStatus || null,
        inputMode: 'voice',
        timeSpentSeconds: options.timeSpentSeconds,
        audio: audioMeta,
      },
      interviewMode: 'voice',
      durationSeconds: options.durationSeconds,
    },
    user,
    executor
  );

  return {
    session: updatedSession,
    capturedRecord: updatedSession.responseRecords?.[key] || null,
    previousAudio,
  };
};

/**
 * Removes uploaded audio metadata from a specific question response in a session.
 */
const removeSessionQuestionAudio = async (
  idOrCode,
  questionIndex,
  user = null,
  executor = db
) => {
  const existing = await findInterviewSessionById(idOrCode, executor);
  assertSessionAccess(existing, user, 'update');

  const totalQuestions = Array.isArray(existing.questions) ? existing.questions.length : 0;
  const idx = Number(questionIndex);
  if (!Number.isInteger(idx) || idx < 0 || (totalQuestions > 0 && idx >= totalQuestions)) {
    const error = new Error('Valid questionIndex is required to delete response audio.');
    error.statusCode = 400;
    throw error;
  }

  const key = String(idx);
  const existingRecord = existing.responseRecords?.[key] || {};
  const removedAudio = existingRecord.audio || null;

  const updatedSession = await updateInterviewSession(
    existing.id,
    {
      singleCapture: {
        questionIndex: idx,
        answerText: existingRecord.answerText ?? existing.responses?.[key] ?? '',
        captureStatus: existingRecord.captureStatus || null,
        inputMode: existingRecord.inputMode || existing.interviewMode || 'voice',
        timeSpentSeconds: existingRecord.timeSpentSeconds,
        isSkipped: Boolean(existingRecord.isSkipped),
        audio: null,
      },
    },
    user,
    executor
  );

  return {
    session: updatedSession,
    removedAudio,
    updatedRecord: updatedSession.responseRecords?.[key] || null,
  };
};

/**
 * Marks a mock interview session as abandoned when ended early.
 */
const abandonInterviewSession = async (idOrCode, data = {}, user = null, executor = db) => {
  const existing = await findInterviewSessionById(idOrCode, executor);
  assertSessionAccess(existing, user, 'abandon');

  return updateInterviewSession(
    existing.id,
    {
      status: 'abandoned',
      responses: data.responses,
      durationSeconds: data.durationSeconds,
      currentQuestionIndex: data.currentQuestionIndex,
    },
    user,
    executor
  );
};

/**
 * Deletes a mock interview session with ownership verification.
 */
const deleteInterviewSession = async (idOrCode, user = null, executor = db) => {
  const existing = await findInterviewSessionById(idOrCode, executor);
  assertSessionAccess(existing, user, 'delete');

  try {
    const result = await executor.query(
      `DELETE FROM mock_interview_sessions WHERE id = $1;`,
      [existing.id]
    );
    removeInMemorySession(existing);
    return (result.rowCount || 0) > 0;
  } catch (err) {
    console.warn('Database query failed in deleteInterviewSession, removing from in-memory store:', err.message);
    removeInMemorySession(existing);
    return true;
  }
};

module.exports = {
  ALLOWED_SESSION_STATUSES,
  formatSessionRow,
  generateSessionCode,
  assertSessionAccess,
  createInterviewSession,
  findAllInterviewSessions,
  findInterviewSessionById,
  updateInterviewSession,
  replaceSessionQuestions,
  appendSessionTurn,
  captureSessionResponse,
  saveInterviewResponses,
  clearSessionQuestionResponse,
  attachSessionQuestionAudio,
  removeSessionQuestionAudio,
  syncSessionTimer,
  completeInterviewSession,
  abandonInterviewSession,
  deleteInterviewSession,
};
