const {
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
  assertSessionAccess,
} = require('../models/mockInterviewSessionModel');
const fs = require('fs');
const { findResponsesBySessionId } = require('../models/mockInterviewResponseModel');
const {
  hasValidAudioBuffer,
  resolveLocalAudioFilePath,
  storeInterviewAudio,
  deleteInterviewAudio,
} = require('../services/mockInterviewAudioService');
const {
  transcribeInterviewAudio,
  transcribeStoredInterviewAudio,
} = require('../services/mockInterviewSpeechToTextService');
const { processTranscript } = require('../services/mockInterviewTranscriptService');
const { synthesizeInterviewSpeech } = require('../services/mockInterviewTextToSpeechService');
const {
  findJobDescriptionById,
  findLatestJobDescription,
} = require('../models/mockInterviewJobDescriptionModel');
const { getSelectedRole } = require('../models/mockInterviewRoleModel');
const { recordAuditEvent } = require('../models/auditLogModel');
const { createMockInterviewAgent } = require('../services/mockInterviewAgentService');
const {
  generateQuestionsFromJobDescription,
  resolveRoleProfile,
} = require('../services/mockInterviewQuestionGeneratorService');
const { successResponse, errorResponse } = require('../utils/response');

const normalizeSessionQuestion = (q, idx) => ({
  id: q?.id ?? idx + 1,
  number: q?.number ?? idx + 1,
  title: q?.title || `Question ${idx + 1}`,
  topic: q?.topic || q?.category || 'Core Competency',
  category: q?.category || q?.topic || 'Core Competency',
  difficulty: q?.difficulty || 'Medium',
  duration: q?.duration || '5 min',
  roleAlignment: q?.roleAlignment || null,
  jdReference: q?.jdReference || null,
  description: (q?.description || q?.question || '').trim(),
  question: (q?.question || q?.description || '').trim(),
  hint: q?.hint || 'Structure your answer with concrete examples, trade-offs, and measurable outcomes.',
});

const buildAgentForSession = (session) =>
  createMockInterviewAgent({
    candidateName: session.candidateName,
    roleProfile: {
      roleId: session.roleId,
      title: session.roleTitle,
      category: session.category,
      skills: session.jdAnalysis?.technicalSkills || [],
    },
    roleTitle: session.roleTitle,
    jobDescription: session.jobDescription,
    jdAnalysis: session.jdAnalysis,
    questions: session.questions,
    interviewMode: session.interviewMode,
    persona: session.persona,
    focusType: session.focusType,
    difficulty: session.difficulty,
  });

const handleSessionError = (res, error, fallbackMessage) => {
  console.error(`${fallbackMessage}:`, error);
  const statusCode = error.statusCode || error.status || 500;
  return errorResponse(res, error.message || fallbackMessage, statusCode);
};

const resolveAuditActor = (req, session = null, fallbackName = 'Candidate') => {
  if (req?.user) {
    return {
      userId: req.user.id,
      name: req.user.fullName || session?.candidateName || fallbackName,
      email: req.user.email || null,
      role: req.user.role || 'candidate',
    };
  }
  return {
    userId: session?.userId ?? null,
    name: session?.candidateName || fallbackName,
    email: null,
    role: session?.userId ? 'candidate' : 'anonymous',
  };
};

/**
 * Records a canonical MOCK_INTERVIEW_SESSION_STARTED audit event for interview start
 * attempts (both successful starts and failures) without blocking the primary flow.
 */
const recordInterviewStartAuditEvent = async ({
  req,
  session = null,
  candidateName = 'Candidate',
  generationSource = null,
  status = 'success',
  errorMessage = null,
}) => {
  try {
    const isFailure = status === 'failure';
    const actor = resolveAuditActor(req, session, candidateName);

    const targetLabel = session
      ? `${session.sessionCode || `#${session.id}`} - ${session.roleTitle}`
      : req?.body?.roleTitle || req?.body?.roleId || 'Mock Interview Session';

    const questionCount = Array.isArray(session?.questions) ? session.questions.length : 0;

    return await recordAuditEvent({
      eventType: 'MOCK_INTERVIEW_SESSION_STARTED',
      req,
      actor,
      status: isFailure ? 'failure' : 'success',
      severity: isFailure ? 'medium' : 'info',
      target: {
        type: 'mock_interview_session',
        id: session ? String(session.id) : null,
        label: targetLabel,
      },
      description: isFailure
        ? `${actor.name} failed to start mock interview session (${targetLabel}): ${errorMessage || 'Unknown error'}`
        : `${actor.name} started ${session.interviewMode} mock interview session (${session.sessionCode || session.id}) for ${session.roleTitle}.`,
      changes: session
        ? {
            before: null,
            after: {
              status: session.status,
              interviewMode: session.interviewMode,
              persona: session.persona,
              questionCount,
              timeLimitSeconds: session.timeLimitSeconds,
            },
            fields: ['status', 'interviewMode', 'persona', 'questions', 'timeLimitSeconds'],
          }
        : {},
      metadata: session
        ? {
            sessionId: session.id,
            sessionCode: session.sessionCode,
            roleId: session.roleId,
            roleTitle: session.roleTitle,
            category: session.category,
            interviewMode: session.interviewMode,
            persona: session.persona,
            focusType: session.focusType,
            difficulty: session.difficulty,
            questionCount,
            generationSource,
            timeLimitSeconds: session.timeLimitSeconds,
            startedAt: session.startedAt,
          }
        : {
            roleId: req?.body?.roleId || null,
            roleTitle: req?.body?.roleTitle || null,
            interviewMode: req?.body?.interviewMode || 'text',
            persona: req?.body?.persona || 'balanced',
            errorMessage: errorMessage || null,
          },
    });
  } catch (auditError) {
    console.warn('Failed to record interview start audit event:', auditError.message);
    return null;
  }
};

/**
 * Records a canonical MOCK_INTERVIEW_RESPONSE_SAVED or MOCK_INTERVIEW_RESPONSE_SUBMITTED
 * audit event when candidate interview responses are saved, captured, cleared, or submitted.
 */
const recordInterviewResponseSavedAuditEvent = async ({
  req,
  session,
  eventType = 'MOCK_INTERVIEW_RESPONSE_SAVED',
  questionIndex = null,
  captureAction = 'save',
  savedCount = null,
  wordCount = null,
  timeSpentSeconds = null,
  agentAction = null,
  answerScore = null,
  status = 'success',
  errorMessage = null,
}) => {
  try {
    if (!session && status !== 'failure') return null;
    const isFailure = status === 'failure';
    const actor = resolveAuditActor(req, session);
    const qIdx =
      questionIndex !== null && questionIndex !== undefined ? Number(questionIndex) : null;
    const qLabel =
      qIdx !== null
        ? `Q${qIdx + 1}`
        : `${savedCount ?? session?.responseSummary?.answeredCount ?? 0} response(s)`;
    const sessionLabel = session?.sessionCode || session?.id || req?.params?.id || 'unknown';

    return await recordAuditEvent({
      eventType,
      req,
      actor,
      status: isFailure ? 'failure' : 'success',
      severity: isFailure ? 'medium' : 'info',
      target: {
        type: 'mock_interview_response',
        id: session ? String(session.id) : req?.params?.id ? String(req.params.id) : null,
        label: `${sessionLabel} (${qLabel})`,
      },
      description: isFailure
        ? `${actor.name} failed to record interview response (${qLabel}) for session ${sessionLabel}: ${errorMessage || 'Unknown error'}`
        : `${actor.name} ${eventType === 'MOCK_INTERVIEW_RESPONSE_SUBMITTED' ? 'submitted' : 'saved'} interview response (${qLabel}) for session ${sessionLabel}.`,
      metadata: {
        sessionId: session?.id ?? null,
        sessionCode: session?.sessionCode ?? null,
        questionIndex: qIdx,
        captureAction,
        wordCount:
          wordCount !== null && wordCount !== undefined
            ? Number(wordCount)
            : qIdx !== null
              ? session?.responseRecords?.[String(qIdx)]?.wordCount ?? null
              : null,
        timeSpentSeconds:
          timeSpentSeconds !== null && timeSpentSeconds !== undefined
            ? Number(timeSpentSeconds)
            : qIdx !== null
              ? session?.responseRecords?.[String(qIdx)]?.timeSpentSeconds ?? null
              : null,
        agentAction: agentAction || null,
        answerScore: answerScore !== null && answerScore !== undefined ? Number(answerScore) : null,
        answeredCount: session?.responseSummary?.answeredCount ?? 0,
        totalQuestions: session?.responseSummary?.totalQuestions ?? 0,
        totalWords: session?.responseSummary?.totalWords ?? 0,
        durationSeconds: session?.durationSeconds ?? 0,
        ...(errorMessage ? { errorMessage } : {}),
      },
    });
  } catch (auditError) {
    console.warn('Failed to record interview response audit event:', auditError.message);
    return null;
  }
};

/**
 * Records a canonical MOCK_INTERVIEW_SESSION_COMPLETED or MOCK_INTERVIEW_SESSION_ABANDONED
 * audit event when an interview session finishes or ends early.
 */
const recordInterviewCompletionAuditEvent = async ({
  req,
  session = null,
  previousStatus = 'in_progress',
  eventType = 'MOCK_INTERVIEW_SESSION_COMPLETED',
  evaluation = null,
  status = null,
  errorMessage = null,
}) => {
  try {
    const isAbandoned = eventType === 'MOCK_INTERVIEW_SESSION_ABANDONED';
    const isFailure = status === 'failure';
    const actor = resolveAuditActor(req, session);
    const targetId = session ? String(session.id) : req?.params?.id ? String(req.params.id) : null;
    const targetLabel = session
      ? `${session.sessionCode || `#${session.id}`} - ${session.roleTitle}`
      : `Session ${targetId || 'unknown'}`;

    const resolvedStatus = isFailure
      ? 'failure'
      : status || (isAbandoned ? 'warning' : 'success');
    const resolvedSeverity = isFailure ? 'medium' : isAbandoned ? 'low' : 'info';

    return await recordAuditEvent({
      eventType,
      req,
      actor,
      status: resolvedStatus,
      severity: resolvedSeverity,
      target: {
        type: 'mock_interview_session',
        id: targetId,
        label: targetLabel,
      },
      description: isFailure
        ? `${actor.name} failed to ${isAbandoned ? 'end' : 'complete'} mock interview session (${targetLabel}): ${errorMessage || 'Unknown error'}`
        : isAbandoned
          ? `${actor.name} ended mock interview session early (${targetLabel}) at question ${(session?.currentQuestionIndex ?? 0) + 1}.`
          : `${actor.name} completed mock interview session (${targetLabel}) with score ${session?.overallScore ?? evaluation?.overallScore ?? 'N/A'}.`,
      changes: session
        ? {
            before: { status: previousStatus },
            after: {
              status: session.status,
              overallScore: session.overallScore ?? null,
              answeredCount: session.responseSummary?.answeredCount ?? 0,
              completedAt: session.completedAt || null,
            },
            fields: isAbandoned
              ? ['status', 'durationSeconds', 'currentQuestionIndex']
              : ['status', 'overallScore', 'evaluation', 'completedAt'],
          }
        : {},
      metadata: {
        sessionId: session?.id ?? null,
        sessionCode: session?.sessionCode ?? null,
        roleId: session?.roleId ?? null,
        roleTitle: session?.roleTitle ?? null,
        interviewMode: session?.interviewMode ?? null,
        durationSeconds: session?.durationSeconds ?? req?.body?.durationSeconds ?? 0,
        currentQuestionIndex: session?.currentQuestionIndex ?? null,
        answeredCount: session?.responseSummary?.answeredCount ?? 0,
        totalQuestions: session?.responseSummary?.totalQuestions ?? 0,
        totalWords: session?.responseSummary?.totalWords ?? 0,
        overallScore: session?.overallScore ?? evaluation?.overallScore ?? null,
        evaluationSource: evaluation?.source || null,
        completedAt: session?.completedAt || null,
        ...(errorMessage ? { errorMessage } : {}),
      },
    });
  } catch (auditError) {
    console.warn('Failed to record interview completion audit event:', auditError.message);
    return null;
  }
};

/**
 * Resolves JD text, saved JD analysis, and role metadata from request body,
 * stored job descriptions, or the candidate's selected role.
 */
const resolveSessionJdContext = async (body = {}, user = null, existingSession = null) => {
  const userId = user && user.id ? user.id : null;
  let jobDescription = String(
    body.jobDescription || body.description || body.content || existingSession?.jobDescription || ''
  ).trim();
  let jdAnalysis =
    body.jdAnalysis && typeof body.jdAnalysis === 'object'
      ? body.jdAnalysis
      : existingSession?.jdAnalysis || null;
  let roleId = body.roleId || existingSession?.roleId || null;
  let roleTitle = body.roleTitle || existingSession?.roleTitle || null;
  let category = body.category || existingSession?.category || null;
  let skills = Array.isArray(body.skills) ? body.skills : [];

  let savedJd = null;
  if (body.jdId) {
    savedJd = await findJobDescriptionById(body.jdId).catch(() => null);
  } else if (!jobDescription && userId) {
    savedJd = await findLatestJobDescription(userId).catch(() => null);
  }

  if (savedJd) {
    if (!jobDescription && savedJd.jobDescription) jobDescription = savedJd.jobDescription;
    if (!jdAnalysis && savedJd.analysis) jdAnalysis = savedJd.analysis;
    if (!roleId && savedJd.roleId) roleId = savedJd.roleId;
    if (!roleTitle && savedJd.title) roleTitle = savedJd.title;
    if (skills.length === 0 && Array.isArray(savedJd.skills)) skills = savedJd.skills;
  }

  if ((!jobDescription || !roleId) && userId) {
    const selectedRole = await getSelectedRole(userId).catch(() => null);
    if (selectedRole) {
      if (!roleId && selectedRole.roleId) roleId = selectedRole.roleId;
      if (!roleTitle && selectedRole.roleTitle) roleTitle = selectedRole.roleTitle;
      if (!category && selectedRole.category) category = selectedRole.category;
      if (!jobDescription && selectedRole.jobDescription) jobDescription = selectedRole.jobDescription;
    }
  }

  return {
    jobDescription,
    jdAnalysis,
    roleId,
    roleTitle,
    category,
    skills,
  };
};

/**
 * Starts a new Mock Interview session, auto-generating questions if omitted,
 * initializing the AI Agent, and recording the opening interviewer turn.
 * POST /api/mock-interviews/sessions or POST /api/mock-interviews/sessions/start
 */
const startInterviewSessionHandler = async (req, res) => {
  try {
    const body = req.body || {};
    const resolvedContext = await resolveSessionJdContext(body, req.user);
    const jobDescription = resolvedContext.jobDescription;
    const candidateName =
      (body.candidateName && String(body.candidateName).trim()) ||
      (req.user && req.user.fullName) ||
      'Candidate';

    let roleProfile = await resolveRoleProfile({
      roleId: resolvedContext.roleId,
      roleTitle: resolvedContext.roleTitle,
      roleDescription: body.roleDescription,
      category: resolvedContext.category,
      skills: resolvedContext.skills,
    });

    let jdAnalysis = resolvedContext.jdAnalysis;
    let questions = Array.isArray(body.questions)
      ? body.questions.map(normalizeSessionQuestion).filter((q) => q.description)
      : [];

    let generationSource = questions.length > 0 ? 'provided' : 'fallback';

    if (questions.length === 0) {
      const generated = await generateQuestionsFromJobDescription({
        jobDescription,
        jdAnalysis,
        roleId: roleProfile.roleId,
        roleTitle: roleProfile.title || resolvedContext.roleTitle,
        roleDescription: roleProfile.description,
        category: roleProfile.category,
        skills: roleProfile.skills,
        questionCount: body.questionCount || 5,
        focusType: body.focusType || 'balanced',
        difficulty: body.difficulty || 'mixed',
        interviewMode: body.interviewMode || 'text',
        persona: body.persona || 'balanced',
        candidateName,
      });

      questions = generated.questions.map(normalizeSessionQuestion);
      jdAnalysis = generated.analysis || jdAnalysis;
      roleProfile = generated.roleProfile || roleProfile;
      generationSource = generated.generationSource;
    }

    const resolvedRoleTitle =
      (resolvedContext.roleTitle && String(resolvedContext.roleTitle).trim()) ||
      roleProfile.title ||
      jdAnalysis?.detectedRole ||
      'Mock Interview';

    const agent = createMockInterviewAgent({
      candidateName,
      roleProfile,
      roleTitle: resolvedRoleTitle,
      jobDescription,
      jdAnalysis,
      questions,
      interviewMode: body.interviewMode || 'text',
      persona: body.persona || 'balanced',
      focusType: body.focusType || 'balanced',
      difficulty: body.difficulty || 'mixed',
      interviewerName: body.interviewerName,
    });

    const opening = await agent.startSession({
      firstQuestion: questions[0] || null,
      totalQuestions: questions.length,
    });

    const initialHistory = [
      {
        role: 'ai',
        questionIndex: 0,
        action: 'opening',
        text: opening.interviewerMessage,
        greeting: opening.greeting,
        sessionBrief: opening.sessionBrief,
        timestamp: new Date().toISOString(),
      },
    ];

    const session = await createInterviewSession(
      {
        roleId: roleProfile.roleId,
        roleTitle: resolvedRoleTitle,
        category: roleProfile.category || body.category || 'engineering',
        candidateName,
        jobDescription,
        jdAnalysis,
        interviewMode: agent.config.interviewMode,
        persona: agent.config.persona.id,
        focusType: agent.config.focusType,
        difficulty: agent.config.difficulty,
        questions,
        responses: {},
        conversationHistory: initialHistory,
        currentQuestionIndex: 0,
        timeLimitSeconds: body.timeLimitSeconds,
        durationMinutes: body.durationMinutes,
      },
      req.user
    );

    const auditEvent = await recordInterviewStartAuditEvent({
      req,
      session,
      candidateName,
      generationSource,
      status: 'success',
    });

    return successResponse(
      res,
      'Mock interview session started successfully.',
      {
        session,
        opening,
        generationSource,
        agentProfile: agent.getConfiguration(),
        ...(auditEvent?.eventId ? { auditEventId: auditEvent.eventId } : {}),
      },
      201
    );
  } catch (error) {
    await recordInterviewStartAuditEvent({
      req,
      candidateName:
        (req.body?.candidateName && String(req.body.candidateName).trim()) ||
        (req.user && req.user.fullName) ||
        'Candidate',
      status: 'failure',
      errorMessage: error.message,
    });
    return handleSessionError(res, error, 'Failed to start mock interview session');
  }
};

/**
 * Retrieves mock interview sessions for the current candidate (or filtered list for admin).
 * GET /api/mock-interviews/sessions
 */
const getInterviewSessionsHandler = async (req, res) => {
  try {
    const { status, roleId, search, q, page, limit } = req.query;
    const isAdmin = req.user && req.user.role === 'admin';
    const userId = isAdmin
      ? req.query.userId || null
      : req.user
        ? req.user.id
        : null;

    const sessions = await findAllInterviewSessions({
      userId,
      onlyPublicGuest: !req.user,
      status,
      roleId,
      search: search || q,
      page,
      limit,
    });

    return successResponse(res, 'Mock interview sessions retrieved successfully.', {
      sessions,
      total: sessions.length,
    });
  } catch (error) {
    return handleSessionError(res, error, 'Failed to retrieve mock interview sessions');
  }
};

/**
 * Retrieves a single mock interview session by numeric ID or sessionCode.
 * GET /api/mock-interviews/sessions/:id
 */
const getInterviewSessionByIdHandler = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !String(id).trim()) {
      return errorResponse(res, 'Session identifier is required.', 400);
    }

    const session = await findInterviewSessionById(id);
    assertSessionAccess(session, req.user, 'view');

    return successResponse(res, 'Mock interview session retrieved successfully.', { session });
  } catch (error) {
    return handleSessionError(res, error, 'Failed to retrieve mock interview session');
  }
};

/**
 * Autosaves session progress (responses, current question index, duration, mode, persona).
 * PUT / PATCH /api/mock-interviews/sessions/:id
 */
const saveSessionProgressHandler = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !String(id).trim()) {
      return errorResponse(res, 'Session identifier is required.', 400);
    }

    const session = await updateInterviewSession(id, req.body || {}, req.user);
    if (req.body?.responses || req.body?.responseRecords) {
      await recordInterviewResponseSavedAuditEvent({
        req,
        session,
        questionIndex: req.body?.currentQuestionIndex ?? null,
        captureAction: 'autosave',
        savedCount: Object.keys(req.body?.responses || req.body?.responseRecords || {}).length,
      });
    }
    return successResponse(res, 'Mock interview session progress saved.', { session });
  } catch (error) {
    return handleSessionError(res, error, 'Failed to save mock interview session progress');
  }
};

/**
 * Submits a candidate answer turn to the AI Agent, receives follow-up or next-question guidance,
 * and persists the turn onto the session.
 * POST /api/mock-interviews/sessions/:id/respond or POST /api/mock-interviews/sessions/:id/turn
 */
const submitSessionTurnHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const session = await findInterviewSessionById(id);
    assertSessionAccess(session, req.user, 'update');

    if (session.status !== 'in_progress') {
      return errorResponse(
        res,
        `Cannot submit responses to a session with status '${session.status}'.`,
        400
      );
    }

    const { answer, durationSeconds, evaluateAnswer, timeSpentSeconds } = req.body || {};
    const questionIndex =
      req.body?.questionIndex !== undefined
        ? Number(req.body.questionIndex)
        : session.currentQuestionIndex;
    const questions = Array.isArray(session.questions) ? session.questions : [];
    const currentQuestion = questions[questionIndex] || questions[0] || {};
    const nextQuestion =
      questionIndex + 1 < questions.length ? questions[questionIndex + 1] : null;
    const followUpCount = Number(session.followUpCounts?.[String(questionIndex)]) || 0;

    const agent = buildAgentForSession(session);
    const agentResponse = await agent.respondToCandidate({
      question: currentQuestion,
      nextQuestion,
      questionIndex,
      totalQuestions: questions.length || 1,
      followUpCount,
      answer,
      conversationHistory: session.conversationHistory,
    });

    let answerEvaluation = null;
    if (evaluateAnswer || agentResponse.shouldAdvance) {
      answerEvaluation = await agent.evaluateAnswer({
        question: currentQuestion,
        answer,
      });
    }

    const updatedSession = await appendSessionTurn(
      session.id,
      {
        questionIndex,
        questionId: currentQuestion?.id ?? questionIndex + 1,
        answer,
        agentResponse,
        answerEvaluation,
        durationSeconds,
        questionTimeSpentSeconds: timeSpentSeconds,
      },
      req.user
    );

    const auditEvent = await recordInterviewResponseSavedAuditEvent({
      req,
      session: updatedSession,
      eventType: 'MOCK_INTERVIEW_RESPONSE_SUBMITTED',
      questionIndex,
      captureAction: 'turn_submit',
      timeSpentSeconds,
      agentAction: agentResponse?.action || null,
      answerScore: answerEvaluation?.score ?? null,
    });

    return successResponse(res, 'Interview turn processed successfully.', {
      session: updatedSession,
      agentResponse,
      answerEvaluation,
      ...(auditEvent?.eventId ? { auditEventId: auditEvent.eventId } : {}),
    });
  } catch (error) {
    await recordInterviewResponseSavedAuditEvent({
      req,
      session: null,
      eventType: 'MOCK_INTERVIEW_RESPONSE_SUBMITTED',
      questionIndex: req.body?.questionIndex ?? null,
      captureAction: 'turn_submit',
      status: 'failure',
      errorMessage: error.message,
    });
    return handleSessionError(res, error, 'Failed to process interview turn');
  }
};

/**
 * Generates a contextual coaching hint from the AI Agent for the active session question.
 * POST /api/mock-interviews/sessions/:id/hint
 */
const getSessionHintHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const session = await findInterviewSessionById(id);
    assertSessionAccess(session, req.user, 'access');

    const questionIndex =
      req.body?.questionIndex !== undefined
        ? Number(req.body.questionIndex)
        : session.currentQuestionIndex;
    const questions = Array.isArray(session.questions) ? session.questions : [];
    const currentQuestion = questions[questionIndex] || questions[0] || {};
    const partialAnswer =
      req.body?.partialAnswer !== undefined
        ? req.body.partialAnswer
        : session.responses?.[String(questionIndex)] || '';

    const agent = buildAgentForSession(session);
    const hintPayload = await agent.provideHint({
      question: currentQuestion,
      partialAnswer,
    });

    return successResponse(res, 'Coaching hint generated successfully.', hintPayload);
  } catch (error) {
    return handleSessionError(res, error, 'Failed to generate coaching hint');
  }
};

/**
 * Finalizes and evaluates a Mock Interview session, producing the performance analysis report.
 * POST /api/mock-interviews/sessions/:id/complete or POST /api/mock-interviews/sessions/:id/submit
 */
const completeInterviewSessionHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const session = await findInterviewSessionById(id);
    assertSessionAccess(session, req.user, 'complete');

    const bodyResponses =
      req.body?.responses && typeof req.body.responses === 'object' ? req.body.responses : {};
    const mergedResponses = { ...(session.responses || {}), ...bodyResponses };
    const durationSeconds =
      req.body?.durationSeconds !== undefined
        ? Number(req.body.durationSeconds)
        : session.durationSeconds;

    const questions = Array.isArray(session.questions) ? session.questions : [];
    const qaPairs = questions.map((question, idx) => ({
      question,
      answer: String(
        mergedResponses[String(idx)] ??
          mergedResponses[String(question?.id)] ??
          ''
      ).trim(),
    }));

    const agent = buildAgentForSession(session);
    const evaluation = await agent.evaluateSession({
      qaPairs,
      durationSeconds,
    });

    const completedSession = await completeInterviewSession(
      session.id,
      {
        responses: mergedResponses,
        responseRecords:
          req.body?.responseRecords && typeof req.body.responseRecords === 'object'
            ? req.body.responseRecords
            : undefined,
        durationSeconds,
        evaluation,
      },
      req.user
    );

    if (
      (req.body?.responses && Object.keys(req.body.responses).length > 0) ||
      (req.body?.responseRecords && Object.keys(req.body.responseRecords).length > 0)
    ) {
      await recordInterviewResponseSavedAuditEvent({
        req,
        session: completedSession,
        eventType: 'MOCK_INTERVIEW_RESPONSE_SUBMITTED',
        captureAction: 'final_submit',
        savedCount: completedSession.responseSummary?.answeredCount ?? 0,
      });
    }

    const auditEvent = await recordInterviewCompletionAuditEvent({
      req,
      session: completedSession,
      previousStatus: session.status,
      eventType: 'MOCK_INTERVIEW_SESSION_COMPLETED',
      evaluation,
      status: 'success',
    });

    return successResponse(res, 'Mock interview session completed and evaluated.', {
      session: completedSession,
      evaluation,
      ...(auditEvent?.eventId ? { auditEventId: auditEvent.eventId } : {}),
    });
  } catch (error) {
    await recordInterviewCompletionAuditEvent({
      req,
      eventType: 'MOCK_INTERVIEW_SESSION_COMPLETED',
      status: 'failure',
      errorMessage: error.message,
    });
    return handleSessionError(res, error, 'Failed to complete mock interview session');
  }
};

/**
 * Ends an active mock interview session early without full evaluation.
 * POST /api/mock-interviews/sessions/:id/abandon or POST /api/mock-interviews/sessions/:id/end
 */
const abandonInterviewSessionHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const session = await abandonInterviewSession(id, req.body || {}, req.user);

    const auditEvent = await recordInterviewCompletionAuditEvent({
      req,
      session,
      previousStatus: 'in_progress',
      eventType: 'MOCK_INTERVIEW_SESSION_ABANDONED',
      status: 'warning',
    });

    return successResponse(res, 'Mock interview session ended.', {
      session,
      ...(auditEvent?.eventId ? { auditEventId: auditEvent.eventId } : {}),
    });
  } catch (error) {
    await recordInterviewCompletionAuditEvent({
      req,
      eventType: 'MOCK_INTERVIEW_SESSION_ABANDONED',
      status: 'failure',
      errorMessage: error.message,
    });
    return handleSessionError(res, error, 'Failed to end mock interview session');
  }
};

/**
 * Loads or refreshes JD-based questions into an existing active interview session.
 * POST /api/mock-interviews/sessions/:id/load-jd-questions
 */
const loadJdQuestionsIntoSessionHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const session = await findInterviewSessionById(id);
    assertSessionAccess(session, req.user, 'update');

    if (session.status !== 'in_progress') {
      return errorResponse(
        res,
        `Cannot load questions into a session with status '${session.status}'.`,
        400
      );
    }

    const body = req.body || {};
    const resolvedContext = await resolveSessionJdContext(body, req.user, session);
    const roleProfile = await resolveRoleProfile({
      roleId: resolvedContext.roleId,
      roleTitle: resolvedContext.roleTitle,
      roleDescription: body.roleDescription,
      category: resolvedContext.category,
      skills: resolvedContext.skills,
    });

    const generated = await generateQuestionsFromJobDescription({
      jobDescription: resolvedContext.jobDescription,
      jdAnalysis: resolvedContext.jdAnalysis,
      roleId: roleProfile.roleId,
      roleTitle: roleProfile.title || resolvedContext.roleTitle,
      roleDescription: roleProfile.description,
      category: roleProfile.category,
      skills: roleProfile.skills,
      questionCount: body.questionCount || session.questions?.length || 5,
      focusType: body.focusType || session.focusType || 'balanced',
      difficulty: body.difficulty || session.difficulty || 'mixed',
      interviewMode: session.interviewMode || 'text',
      persona: session.persona || 'balanced',
      candidateName: session.candidateName,
      excludeDescriptions: Array.isArray(body.excludeDescriptions) ? body.excludeDescriptions : [],
      variantSeed: body.variantSeed || 0,
    });

    const normalizedQuestions = generated.questions.map(normalizeSessionQuestion);
    const resolvedRoleTitle =
      (resolvedContext.roleTitle && String(resolvedContext.roleTitle).trim()) ||
      generated.roleProfile?.title ||
      generated.analysis?.detectedRole ||
      session.roleTitle;

    const agent = createMockInterviewAgent({
      candidateName: session.candidateName,
      roleProfile: generated.roleProfile || roleProfile,
      roleTitle: resolvedRoleTitle,
      jobDescription: resolvedContext.jobDescription,
      jdAnalysis: generated.analysis || resolvedContext.jdAnalysis,
      questions: normalizedQuestions,
      interviewMode: session.interviewMode,
      persona: session.persona,
      focusType: generated.parameters?.focusType || session.focusType,
      difficulty: generated.parameters?.difficulty || session.difficulty,
    });

    const opening = await agent.startSession({
      firstQuestion: normalizedQuestions[0] || null,
      totalQuestions: normalizedQuestions.length,
    });

    const updatedHistory = [
      {
        role: 'ai',
        questionIndex: 0,
        action: 'opening',
        text: opening.interviewerMessage,
        greeting: opening.greeting,
        sessionBrief: opening.sessionBrief,
        timestamp: new Date().toISOString(),
      },
    ];

    const updatedSession = await replaceSessionQuestions(
      session.id,
      {
        questions: normalizedQuestions,
        roleId: (generated.roleProfile || roleProfile)?.roleId || session.roleId,
        roleTitle: resolvedRoleTitle,
        category: (generated.roleProfile || roleProfile)?.category || session.category,
        jobDescription: resolvedContext.jobDescription,
        jdAnalysis: generated.analysis || resolvedContext.jdAnalysis,
        focusType: generated.parameters?.focusType || session.focusType,
        difficulty: generated.parameters?.difficulty || session.difficulty,
        conversationHistory: updatedHistory,
      },
      req.user
    );

    return successResponse(res, 'JD-based questions loaded into interview session.', {
      session: updatedSession,
      questions: normalizedQuestions,
      analysis: generated.analysis,
      generationSource: generated.generationSource,
      opening,
    });
  } catch (error) {
    return handleSessionError(res, error, 'Failed to load JD-based questions into session');
  }
};

/**
 * Retrieves captured responses, per-question metadata records, and summary for a session.
 * GET /api/mock-interviews/sessions/:id/responses
 */
const getSessionResponsesHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const session = await findInterviewSessionById(id);
    assertSessionAccess(session, req.user, 'view');
    const savedResponses = await findResponsesBySessionId(session.id).catch(() => []);

    return successResponse(res, 'Session responses retrieved successfully.', {
      sessionId: session.id,
      sessionCode: session.sessionCode,
      status: session.status,
      currentQuestionIndex: session.currentQuestionIndex,
      responses: session.responses || {},
      responseRecords: session.responseRecords || {},
      savedResponses,
      responseSummary: session.responseSummary || null,
    });
  } catch (error) {
    return handleSessionError(res, error, 'Failed to retrieve session responses');
  }
};

/**
 * Captures and persists a candidate's text response (draft, captured, submitted, or skipped)
 * along with word counts, timestamps, and per-question timing metadata.
 * POST /api/mock-interviews/sessions/:id/responses
 * PUT / PATCH /api/mock-interviews/sessions/:id/responses/:questionIndex
 */
const captureSessionResponseHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const body = req.body || {};
    const targetQuestionIndex =
      req.params?.questionIndex !== undefined
        ? Number(req.params.questionIndex)
        : body.questionIndex;

    const result = await captureSessionResponse(
      id,
      {
        ...body,
        questionIndex: targetQuestionIndex,
      },
      req.user
    );

    const resolvedAction = body.captureAction || 'capture';
    if (resolvedAction !== 'draft') {
      await recordInterviewResponseSavedAuditEvent({
        req,
        session: result.session,
        eventType:
          resolvedAction === 'submit'
            ? 'MOCK_INTERVIEW_RESPONSE_SUBMITTED'
            : 'MOCK_INTERVIEW_RESPONSE_SAVED',
        questionIndex: targetQuestionIndex ?? result.session.currentQuestionIndex,
        captureAction: resolvedAction,
      });
    }

    return successResponse(res, 'Interview response captured successfully.', {
      session: result.session,
      capturedRecord: result.capturedRecord,
      savedResponses: result.savedResponses || [],
      responseSummary: result.responseSummary,
    });
  } catch (error) {
    return handleSessionError(res, error, 'Failed to capture interview response');
  }
};

/**
 * Saves one or more candidate interview responses to both the session and
 * normalized mock_interview_responses persistence store.
 * PUT /api/mock-interviews/sessions/:id/responses
 * POST /api/mock-interviews/sessions/:id/responses/save
 */
const saveInterviewResponsesHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const body = req.body || {};
    const result = await saveInterviewResponses(id, body, req.user);

    const auditEvent = await recordInterviewResponseSavedAuditEvent({
      req,
      session: result.session,
      questionIndex: body.questionIndex !== undefined ? Number(body.questionIndex) : null,
      captureAction: body.captureAction || 'save',
      savedCount: result.savedResponses?.length ?? null,
    });

    return successResponse(res, 'Interview responses saved successfully.', {
      session: result.session,
      savedResponses: result.savedResponses,
      responseSummary: result.responseSummary,
      ...(auditEvent?.eventId ? { auditEventId: auditEvent.eventId } : {}),
    });
  } catch (error) {
    return handleSessionError(res, error, 'Failed to save interview responses');
  }
};

/**
 * Clears/resets a candidate's captured response for a specific question index.
 * DELETE /api/mock-interviews/sessions/:id/responses/:questionIndex
 */
const clearSessionResponseHandler = async (req, res) => {
  try {
    const { id, questionIndex } = req.params;
    const result = await clearSessionQuestionResponse(id, Number(questionIndex), req.user);

    await recordInterviewResponseSavedAuditEvent({
      req,
      session: result.session,
      questionIndex: Number(questionIndex),
      captureAction: 'clear',
    });

    return successResponse(res, 'Interview response cleared successfully.', {
      session: result.session,
      clearedRecord: result.clearedRecord,
      responseSummary: result.responseSummary,
    });
  } catch (error) {
    return handleSessionError(res, error, 'Failed to clear interview response');
  }
};

/**
 * Retrieves the current interview timer state and summary for a session.
 * GET /api/mock-interviews/sessions/:id/timer
 */
const getSessionTimerHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const session = await findInterviewSessionById(id);
    assertSessionAccess(session, req.user, 'view');

    return successResponse(res, 'Interview timer retrieved successfully.', {
      sessionId: session.id,
      sessionCode: session.sessionCode,
      status: session.status,
      durationSeconds: session.durationSeconds,
      timeLimitSeconds: session.timeLimitSeconds,
      timerState: session.timerState,
      timerSummary: session.timerSummary,
    });
  } catch (error) {
    return handleSessionError(res, error, 'Failed to retrieve interview timer');
  }
};

/**
 * Synchronizes, pauses, resumes, or expires the session's interview timer.
 * POST / PATCH /api/mock-interviews/sessions/:id/timer
 */
const updateSessionTimerHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await syncSessionTimer(id, req.body || {}, req.user);

    return successResponse(res, 'Interview timer updated successfully.', {
      session: result.session,
      timerState: result.timerState,
      timerSummary: result.timerSummary,
    });
  } catch (error) {
    return handleSessionError(res, error, 'Failed to update interview timer');
  }
};

/**
 * Uploads and attaches an audio recording to a specific question response in a mock interview session.
 * POST /api/mock-interviews/sessions/:id/audio
 * POST /api/mock-interviews/sessions/:id/responses/:questionIndex/audio
 */
const uploadSessionAudioHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const targetQuestionIndex =
      req.params?.questionIndex !== undefined
        ? Number(req.params.questionIndex)
        : Number(req.body?.questionIndex);

    const existing = await findInterviewSessionById(id);
    assertSessionAccess(existing, req.user, 'update');

    if (existing.status !== 'in_progress') {
      return errorResponse(
        res,
        `Cannot upload audio for a session with status '${existing.status}'.`,
        400
      );
    }

    const totalQuestions = Array.isArray(existing.questions) ? existing.questions.length : 0;
    if (
      !Number.isInteger(targetQuestionIndex) ||
      targetQuestionIndex < 0 ||
      (totalQuestions > 0 && targetQuestionIndex >= totalQuestions)
    ) {
      return errorResponse(
        res,
        `Invalid questionIndex ${targetQuestionIndex}. Session has ${totalQuestions} questions.`,
        400
      );
    }

    if (!hasValidAudioBuffer(req.file.buffer, req.file.mimetype)) {
      return errorResponse(res, 'Uploaded file is empty or not a valid audio recording.', 400);
    }

    const rawDurationMs =
      req.body?.durationMs !== undefined ? req.body.durationMs : req.body?.audioDurationMs;

    let resolvedTranscriptText =
      req.body?.transcriptText !== undefined
        ? req.body.transcriptText
        : req.body?.answerText;

    let transcriptionResult = null;
    const shouldAutoTranscribe =
      req.body?.transcribe === true || req.body?.transcribe === 'true';

    if (shouldAutoTranscribe && !String(resolvedTranscriptText || '').trim()) {
      const targetQuestion = Array.isArray(existing.questions)
        ? existing.questions[targetQuestionIndex]
        : null;
      transcriptionResult = await transcribeInterviewAudio({
        buffer: req.file.buffer,
        mimeType: req.file.mimetype,
        language: req.body?.language || 'en',
        questionText: targetQuestion?.description || targetQuestion?.question || '',
        roleTitle: existing.roleTitle || '',
      });
      if (transcriptionResult.transcript) {
        resolvedTranscriptText = transcriptionResult.transcript;
      }
    }

    const audioMeta = await storeInterviewAudio({
      file: req.file,
      sessionId: existing.id,
      questionIndex: targetQuestionIndex,
      durationMs: rawDurationMs,
    });

    let result;
    try {
      result = await attachSessionQuestionAudio(
        existing.id,
        targetQuestionIndex,
        audioMeta,
        {
          transcriptText: resolvedTranscriptText,
          captureAction: req.body?.captureAction,
          timeSpentSeconds: req.body?.timeSpentSeconds,
          durationSeconds: req.body?.durationSeconds,
        },
        req.user
      );
    } catch (attachErr) {
      await deleteInterviewAudio(audioMeta);
      throw attachErr;
    }

    if (result.previousAudio && result.previousAudio.publicId !== audioMeta.publicId) {
      await deleteInterviewAudio(result.previousAudio);
    }

    const auditEvent = await recordInterviewResponseSavedAuditEvent({
      req,
      session: result.session,
      eventType: 'MOCK_INTERVIEW_AUDIO_UPLOADED',
      questionIndex: targetQuestionIndex,
      captureAction: 'audio_upload',
      timeSpentSeconds: req.body?.timeSpentSeconds ?? null,
    });

    return successResponse(
      res,
      'Interview audio uploaded successfully.',
      {
        audio: audioMeta,
        ...(transcriptionResult ? { transcription: transcriptionResult, transcript: transcriptionResult.transcript } : {}),
        session: result.session,
        capturedRecord: result.capturedRecord,
        responseSummary: result.responseSummary || result.session?.responseSummary || null,
        ...(auditEvent?.eventId ? { auditEventId: auditEvent.eventId } : {}),
      },
      201
    );
  } catch (error) {
    await recordInterviewResponseSavedAuditEvent({
      req,
      session: null,
      eventType: 'MOCK_INTERVIEW_AUDIO_UPLOADED',
      questionIndex: req.params?.questionIndex ?? req.body?.questionIndex ?? null,
      captureAction: 'audio_upload',
      status: 'failure',
      errorMessage: error.message,
    });
    return handleSessionError(res, error, 'Failed to upload interview audio');
  }
};

/**
 * Streams or redirects to the recorded audio for a specific session question.
 * GET /api/mock-interviews/sessions/:id/responses/:questionIndex/audio
 */
const getSessionAudioHandler = async (req, res) => {
  try {
    const { id, questionIndex } = req.params;
    const session = await findInterviewSessionById(id);
    assertSessionAccess(session, req.user, 'view');

    const record = session.responseRecords?.[String(Number(questionIndex))];
    const audioMeta = record?.audio || null;

    if (!audioMeta || !audioMeta.url) {
      return errorResponse(res, 'No audio recording found for this question.', 404);
    }

    if (audioMeta.storageProvider === 'cloudinary') {
      return res.redirect(audioMeta.url);
    }

    const filePath = resolveLocalAudioFilePath(audioMeta.publicId);
    if (!filePath || !fs.existsSync(filePath)) {
      return errorResponse(res, 'Audio recording file could not be found on disk.', 404);
    }

    const stat = await fs.promises.stat(filePath);
    const mimeType = audioMeta.mimeType || 'audio/webm';
    const range = req.headers.range;

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(parseInt(match[2], 10), stat.size - 1) : stat.size - 1;
        if (start <= end && start < stat.size) {
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': end - start + 1,
            'Content-Type': mimeType,
          });
          return fs.createReadStream(filePath, { start, end }).pipe(res);
        }
      }
    }

    res.writeHead(200, {
      'Content-Type': mimeType,
      'Content-Length': stat.size,
      'Accept-Ranges': 'bytes',
    });
    return fs.createReadStream(filePath).pipe(res);
  } catch (error) {
    return handleSessionError(res, error, 'Failed to retrieve interview audio');
  }
};

/**
 * Deletes the uploaded audio recording for a specific session question.
 * DELETE /api/mock-interviews/sessions/:id/responses/:questionIndex/audio
 */
const deleteSessionAudioHandler = async (req, res) => {
  try {
    const { id, questionIndex } = req.params;
    const result = await removeSessionQuestionAudio(id, Number(questionIndex), req.user);

    if (result.removedAudio) {
      await deleteInterviewAudio(result.removedAudio);
    }

    await recordInterviewResponseSavedAuditEvent({
      req,
      session: result.session,
      eventType: 'MOCK_INTERVIEW_AUDIO_DELETED',
      questionIndex: Number(questionIndex),
      captureAction: 'audio_delete',
    });

    return successResponse(res, 'Interview audio deleted successfully.', {
      session: result.session,
      updatedRecord: result.updatedRecord,
      responseSummary: result.session?.responseSummary || null,
    });
  } catch (error) {
    return handleSessionError(res, error, 'Failed to delete interview audio');
  }
};

/**
 * Transcribes spoken audio into text via the Speech-to-Text API (Gemini multimodal audio).
 * Optionally saves the transcript to the specified session question when `saveToResponse` is true.
 * POST /api/mock-interviews/speech-to-text
 * POST /api/mock-interviews/transcribe
 * POST /api/mock-interviews/sessions/:id/transcribe
 * POST /api/mock-interviews/sessions/:id/responses/:questionIndex/transcribe
 */
const transcribeAudioHandler = async (req, res) => {
  try {
    const sessionIdParam = req.params?.id;
    const rawQuestionIndex =
      req.params?.questionIndex !== undefined
        ? req.params.questionIndex
        : req.body?.questionIndex;
    const hasQuestionIndex =
      rawQuestionIndex !== undefined &&
      rawQuestionIndex !== null &&
      String(rawQuestionIndex).trim() !== '';
    const targetQuestionIndex = hasQuestionIndex ? Number(rawQuestionIndex) : null;

    let session = null;
    let questionText = req.body?.questionText || '';
    let roleTitle = req.body?.roleTitle || '';

    if (sessionIdParam) {
      session = await findInterviewSessionById(sessionIdParam);
      assertSessionAccess(session, req.user, 'update');

      if (session.status !== 'in_progress') {
        return errorResponse(
          res,
          `Cannot transcribe audio for a session with status '${session.status}'.`,
          400
        );
      }

      const totalQuestions = Array.isArray(session.questions) ? session.questions.length : 0;
      if (hasQuestionIndex) {
        if (
          !Number.isInteger(targetQuestionIndex) ||
          targetQuestionIndex < 0 ||
          (totalQuestions > 0 && targetQuestionIndex >= totalQuestions)
        ) {
          return errorResponse(
            res,
            `Invalid questionIndex ${targetQuestionIndex}. Session has ${totalQuestions} questions.`,
            400
          );
        }
        const targetQuestion = session.questions?.[targetQuestionIndex];
        if (!questionText && targetQuestion) {
          questionText = targetQuestion.description || targetQuestion.question || '';
        }
      }
      if (!roleTitle && session.roleTitle) {
        roleTitle = session.roleTitle;
      }
    }

    const removeFillers =
      req.body?.removeFillers === true || req.body?.removeFillers === 'true';

    let transcription;
    if (req.file && req.file.buffer) {
      transcription = await transcribeInterviewAudio({
        buffer: req.file.buffer,
        mimeType: req.file.mimetype,
        language: req.body?.language || 'en',
        questionText,
        roleTitle,
        durationMs: req.body?.durationMs ?? null,
        removeFillers,
      });
    } else if (session && hasQuestionIndex) {
      const storedAudioMeta = session.responseRecords?.[String(targetQuestionIndex)]?.audio;
      if (!storedAudioMeta) {
        return errorResponse(
          res,
          'No uploaded audio file provided and no stored audio recording found for this question.',
          404
        );
      }
      transcription = await transcribeStoredInterviewAudio({
        audioMeta: storedAudioMeta,
        language: req.body?.language || 'en',
        questionText,
        roleTitle,
      });
    } else {
      return errorResponse(res, 'An audio file (field "audio") is required.', 400);
    }

    let captureResult = null;
    const shouldSaveToResponse =
      session &&
      hasQuestionIndex &&
      (req.body?.saveToResponse === true || req.body?.saveToResponse === 'true') &&
      Boolean(transcription.transcript);

    if (shouldSaveToResponse) {
      captureResult = await captureSessionResponse(
        session.id,
        {
          questionIndex: targetQuestionIndex,
          answerText: transcription.transcript,
          captureAction: req.body?.captureAction || 'draft',
          inputMode: 'voice',
          timeSpentSeconds: req.body?.timeSpentSeconds,
          durationSeconds: req.body?.durationSeconds,
        },
        req.user
      );
    }

    return successResponse(res, 'Audio transcribed successfully.', {
      transcript: transcription.transcript,
      rawTranscript: transcription.rawTranscript ?? transcription.transcript,
      wordCount: transcription.wordCount,
      characterCount: transcription.characterCount,
      estimatedWpm: transcription.estimatedWpm ?? null,
      durationMs: transcription.durationMs ?? null,
      mimeType: transcription.mimeType,
      provider: transcription.provider,
      transcribedAt: transcription.transcribedAt,
      transcriptAnalysis: transcription.transcriptAnalysis || null,
      ...(captureResult
        ? {
            session: captureResult.session,
            capturedRecord: captureResult.capturedRecord,
            responseSummary:
              captureResult.responseSummary || captureResult.session?.responseSummary || null,
          }
        : {}),
    });
  } catch (error) {
    return handleSessionError(res, error, 'Failed to transcribe interview audio');
  }
};

/**
 * Processes a candidate transcript (cleans formatting, optionally removes fillers,
 * computes pacing/fluency metrics, keyword alignment, and clarity diagnostics).
 * POST /api/mock-interviews/transcripts/process
 * POST /api/mock-interviews/sessions/:id/responses/:questionIndex/process-transcript
 */
const processTranscriptHandler = async (req, res) => {
  try {
    const sessionIdParam = req.params?.id;
    const rawQuestionIndex =
      req.params?.questionIndex !== undefined
        ? req.params.questionIndex
        : req.body?.questionIndex;
    const hasQuestionIndex =
      rawQuestionIndex !== undefined &&
      rawQuestionIndex !== null &&
      String(rawQuestionIndex).trim() !== '';
    const targetQuestionIndex = hasQuestionIndex ? Number(rawQuestionIndex) : null;

    let session = null;
    let questionText = req.body?.questionText || '';
    let roleTitle = req.body?.roleTitle || '';
    let keywords = Array.isArray(req.body?.keywords) ? req.body.keywords : [];
    let rawText =
      req.body?.transcript !== undefined
        ? req.body.transcript
        : req.body?.text !== undefined
          ? req.body.text
          : req.body?.answerText;
    let durationMs = req.body?.durationMs ?? null;

    if (sessionIdParam) {
      session = await findInterviewSessionById(sessionIdParam);
      assertSessionAccess(session, req.user, 'update');

      const totalQuestions = Array.isArray(session.questions) ? session.questions.length : 0;
      if (hasQuestionIndex) {
        if (
          !Number.isInteger(targetQuestionIndex) ||
          targetQuestionIndex < 0 ||
          (totalQuestions > 0 && targetQuestionIndex >= totalQuestions)
        ) {
          return errorResponse(
            res,
            `Invalid questionIndex ${targetQuestionIndex}. Session has ${totalQuestions} questions.`,
            400
          );
        }
        const targetQuestion = session.questions?.[targetQuestionIndex];
        if (!questionText && targetQuestion) {
          questionText = targetQuestion.description || targetQuestion.question || '';
        }
        const existingRecord = session.responseRecords?.[String(targetQuestionIndex)];
        if (rawText === undefined || rawText === null) {
          rawText =
            existingRecord?.answerText ??
            session.responses?.[String(targetQuestionIndex)] ??
            '';
        }
        if (durationMs === null && existingRecord?.audio?.durationMs) {
          durationMs = existingRecord.audio.durationMs;
        }
      }
      if (!roleTitle && session.roleTitle) {
        roleTitle = session.roleTitle;
      }
      if (keywords.length === 0 && Array.isArray(session.jdAnalysis?.technicalSkills)) {
        keywords = session.jdAnalysis.technicalSkills;
      }
    }

    const processed = processTranscript({
      rawText: rawText || '',
      durationMs,
      questionText,
      roleTitle,
      keywords,
      removeFillers: Boolean(req.body?.removeFillers),
    });

    let captureResult = null;
    if (
      session &&
      hasQuestionIndex &&
      req.body?.saveToResponse === true &&
      processed.processedTranscript
    ) {
      captureResult = await captureSessionResponse(
        session.id,
        {
          questionIndex: targetQuestionIndex,
          answerText: processed.processedTranscript,
          captureAction: req.body?.captureAction || 'draft',
          inputMode: 'voice',
          timeSpentSeconds: req.body?.timeSpentSeconds,
          durationSeconds: req.body?.durationSeconds,
        },
        req.user
      );
    }

    return successResponse(res, 'Transcript processed successfully.', {
      transcript: processed.processedTranscript,
      rawTranscript: processed.rawTranscript,
      wordCount: processed.wordCount,
      characterCount: processed.characterCount,
      estimatedWpm: processed.estimatedWpm,
      durationMs: processed.durationMs,
      transcriptAnalysis: {
        sentenceCount: processed.sentenceCount,
        averageWordsPerSentence: processed.averageWordsPerSentence,
        paceLabel: processed.paceLabel,
        fillerCount: processed.fillerCount,
        fillerRatePercent: processed.fillerRatePercent,
        topFillers: processed.topFillers,
        matchedKeywords: processed.matchedKeywords,
        keywordMatchCount: processed.keywordMatchCount,
        clarityScore: processed.clarityScore,
        meetsMinLength: processed.meetsMinLength,
        warnings: processed.warnings,
        processedAt: processed.processedAt,
      },
      ...(captureResult
        ? {
            session: captureResult.session,
            capturedRecord: captureResult.capturedRecord,
            responseSummary:
              captureResult.responseSummary || captureResult.session?.responseSummary || null,
          }
        : {}),
    });
  } catch (error) {
    return handleSessionError(res, error, 'Failed to process interview transcript');
  }
};

/**
 * Synthesizes spoken audio from text using the Text-to-Speech API (Gemini TTS).
 * POST /api/mock-interviews/text-to-speech
 * POST /api/mock-interviews/tts
 * POST /api/mock-interviews/sessions/:id/text-to-speech
 * POST /api/mock-interviews/sessions/:id/tts
 */
const synthesizeSpeechHandler = async (req, res) => {
  try {
    const sessionIdParam = req.params?.id;
    let textToSpeak = req.body?.text;
    let persona = req.body?.persona || 'balanced';

    if (sessionIdParam) {
      const session = await findInterviewSessionById(sessionIdParam);
      assertSessionAccess(session, req.user, 'view');

      if (!req.body?.persona && session.persona) {
        persona = session.persona;
      }

      if (!String(textToSpeak || '').trim()) {
        const qIdx =
          req.body?.questionIndex !== undefined && req.body?.questionIndex !== null
            ? Number(req.body.questionIndex)
            : Number(session.currentQuestionIndex) || 0;
        const targetQuestion = Array.isArray(session.questions) ? session.questions[qIdx] : null;
        textToSpeak = targetQuestion?.question || targetQuestion?.description || '';
      }
    }

    const result = await synthesizeInterviewSpeech({
      text: textToSpeak,
      voiceName: req.body?.voiceName || '',
      persona,
      language: req.body?.language || 'en',
      useCache: req.body?.useCache !== false,
    });

    if (req.query?.format === 'audio' || req.body?.responseFormat === 'binary') {
      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Content-Length', result.sizeBytes);
      res.setHeader('X-TTS-Provider', result.provider);
      res.setHeader('X-TTS-Voice', result.voiceName);
      if (result.durationMs !== null && result.durationMs !== undefined) {
        res.setHeader('X-TTS-Duration-Ms', String(result.durationMs));
      }
      return res.status(200).send(result.audioBuffer);
    }

    return successResponse(res, 'Speech synthesized successfully.', {
      audioBase64: result.audioBase64,
      mimeType: result.mimeType,
      sizeBytes: result.sizeBytes,
      durationMs: result.durationMs ?? null,
      chunkCount: result.chunkCount ?? 1,
      voiceName: result.voiceName,
      language: result.language,
      provider: result.provider,
      cached: Boolean(result.cached),
      synthesizedAt: result.synthesizedAt,
    });
  } catch (error) {
    return handleSessionError(res, error, 'Failed to synthesize speech');
  }
};

/**
 * Deletes a mock interview session.
 * DELETE /api/mock-interviews/sessions/:id
 */
const deleteInterviewSessionHandler = async (req, res) => {
  try {
    const { id } = req.params;
    await deleteInterviewSession(id, req.user);
    return successResponse(res, 'Mock interview session deleted successfully.');
  } catch (error) {
    return handleSessionError(res, error, 'Failed to delete mock interview session');
  }
};

module.exports = {
  startInterviewSessionHandler,
  getInterviewSessionsHandler,
  getInterviewSessionByIdHandler,
  saveSessionProgressHandler,
  getSessionResponsesHandler,
  captureSessionResponseHandler,
  saveInterviewResponsesHandler,
  clearSessionResponseHandler,
  uploadSessionAudioHandler,
  getSessionAudioHandler,
  deleteSessionAudioHandler,
  transcribeAudioHandler,
  processTranscriptHandler,
  synthesizeSpeechHandler,
  getSessionTimerHandler,
  updateSessionTimerHandler,
  submitSessionTurnHandler,
  getSessionHintHandler,
  completeInterviewSessionHandler,
  abandonInterviewSessionHandler,
  loadJdQuestionsIntoSessionHandler,
  deleteInterviewSessionHandler,
};
