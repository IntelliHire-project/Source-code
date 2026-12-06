const {
  createInterviewSession,
  findAllInterviewSessions,
  findInterviewSessionById,
  updateInterviewSession,
  appendSessionTurn,
  completeInterviewSession,
  abandonInterviewSession,
  deleteInterviewSession,
  assertSessionAccess,
} = require('../models/mockInterviewSessionModel');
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

/**
 * Starts a new Mock Interview session, auto-generating questions if omitted,
 * initializing the AI Agent, and recording the opening interviewer turn.
 * POST /api/mock-interviews/sessions or POST /api/mock-interviews/sessions/start
 */
const startInterviewSessionHandler = async (req, res) => {
  try {
    const body = req.body || {};
    const rawJd = body.jobDescription || body.description || body.content || '';
    const jobDescription = String(rawJd).trim();
    const candidateName =
      (body.candidateName && String(body.candidateName).trim()) ||
      (req.user && req.user.fullName) ||
      'Candidate';

    let roleProfile = await resolveRoleProfile({
      roleId: body.roleId,
      roleTitle: body.roleTitle,
      roleDescription: body.roleDescription,
      category: body.category,
      skills: body.skills,
    });

    let jdAnalysis = body.jdAnalysis && typeof body.jdAnalysis === 'object' ? body.jdAnalysis : null;
    let questions = Array.isArray(body.questions)
      ? body.questions.map(normalizeSessionQuestion).filter((q) => q.description)
      : [];

    let generationSource = questions.length > 0 ? 'provided' : 'fallback';

    if (questions.length === 0) {
      const generated = await generateQuestionsFromJobDescription({
        jobDescription,
        jdAnalysis,
        roleId: roleProfile.roleId,
        roleTitle: roleProfile.title || body.roleTitle,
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
      (body.roleTitle && String(body.roleTitle).trim()) ||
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
      },
      req.user
    );

    return successResponse(
      res,
      'Mock interview session started successfully.',
      {
        session,
        opening,
        generationSource,
        agentProfile: agent.getConfiguration(),
      },
      201
    );
  } catch (error) {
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

    const { answer, durationSeconds, evaluateAnswer } = req.body || {};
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
      },
      req.user
    );

    return successResponse(res, 'Interview turn processed successfully.', {
      session: updatedSession,
      agentResponse,
      answerEvaluation,
    });
  } catch (error) {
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
        durationSeconds,
        evaluation,
      },
      req.user
    );

    return successResponse(res, 'Mock interview session completed and evaluated.', {
      session: completedSession,
      evaluation,
    });
  } catch (error) {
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
    return successResponse(res, 'Mock interview session ended.', { session });
  } catch (error) {
    return handleSessionError(res, error, 'Failed to end mock interview session');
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
  submitSessionTurnHandler,
  getSessionHintHandler,
  completeInterviewSessionHandler,
  abandonInterviewSessionHandler,
  deleteInterviewSessionHandler,
};
