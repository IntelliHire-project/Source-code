jest.mock('../../config/db', () => ({
  connect: jest.fn(),
  query: jest.fn(),
}));

jest.mock('../../utils/response', () => ({
  successResponse: jest.fn((res, message, data = {}, statusCode = 200) => ({
    statusCode,
    working: true,
    message,
    ...data,
  })),
  errorResponse: jest.fn((res, message, statusCode = 400) => ({
    statusCode,
    working: false,
    message,
  })),
}));

const db = require('../../config/db');
const { successResponse, errorResponse } = require('../../utils/response');

const {
  MAX_RESPONSE_LENGTH,
  MIN_RECOMMENDED_WORDS,
  sanitizeTextResponse,
  analyzeResponseText,
  resolveCaptureStatus,
  buildQuestionResponseRecord,
  normalizeSessionResponseRecords,
  mergeSessionResponseCapture,
  clearSingleQuestionResponse,
  buildResponseCaptureSummary,
} = require('../../services/mockInterviewResponseCaptureService');

const {
  DEFAULT_SESSION_TIME_LIMIT_SECONDS,
  DEFAULT_QUESTION_DURATION_SECONDS,
  parseQuestionDurationSeconds,
  computeSessionTimeLimitSeconds,
  buildQuestionTimeBudgets,
  buildInitialTimerState,
  reconcileTimerState,
  buildTimerSummary,
} = require('../../services/mockInterviewTimerService');

const {
  validateCaptureResponse,
  validateQuestionIndexParam,
  validateSessionTimer,
  validateStartSession,
} = require('../../middlewares/mockInterviewValidation');

const {
  captureSessionResponse,
  clearSessionQuestionResponse,
  syncSessionTimer,
} = require('../../models/mockInterviewSessionModel');

const {
  getSessionResponsesHandler,
  captureSessionResponseHandler,
  clearSessionResponseHandler,
  getSessionTimerHandler,
  updateSessionTimerHandler,
} = require('../../controllers/mockInterviewSessionController');

describe('Mock Interview Response Capture & Timer Unit Tests', () => {
  const sampleQuestions = [
    {
      id: 1,
      number: 1,
      title: 'Question 1',
      topic: 'REST APIs',
      category: 'Backend',
      duration: '5 min',
      description: 'How do you design idempotent REST APIs?',
    },
    {
      id: 2,
      number: 2,
      title: 'Question 2',
      topic: 'Database Indexing',
      category: 'Databases',
      duration: '8 min',
      description: 'How do you optimize slow PostgreSQL joins?',
    },
    {
      id: 3,
      number: 3,
      title: 'Question 3',
      topic: 'Behavioral',
      category: 'Leadership',
      duration: '2 min',
      description: 'Describe a challenging technical disagreement.',
    },
  ];

  const makeDbSessionRow = (overrides = {}) => ({
    id: 701,
    session_code: '#INT-70101',
    user_id: 42,
    role_id: 'backend',
    role_title: 'Backend Developer',
    category: 'engineering',
    candidate_name: 'Sam Candidate',
    job_description: 'Node.js & PostgreSQL Engineer',
    jd_analysis: null,
    interview_mode: 'text',
    persona: 'balanced',
    focus_type: 'balanced',
    difficulty: 'mixed',
    status: 'in_progress',
    questions: sampleQuestions,
    responses: {},
    response_records: {},
    conversation_history: [],
    current_question_index: 0,
    follow_up_counts: {},
    question_evaluations: [],
    evaluation: null,
    overall_score: null,
    duration_seconds: 0,
    time_limit_seconds: 900,
    timer_state: {},
    started_at: '2026-12-09T09:00:00.000Z',
    completed_at: null,
    created_at: '2026-12-09T09:00:00.000Z',
    updated_at: '2026-12-09T09:00:00.000Z',
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  // =========================================================================
  // 1. Response Capture Service Unit Tests
  // =========================================================================
  describe('mockInterviewResponseCaptureService', () => {
    test('sanitizeTextResponse normalizes CRLF, strips control chars, preserves tabs/newlines, and caps length', () => {
      const dirty = 'Line 1\r\n\tLine 2\u0000\u0007\rLine 3';
      expect(sanitizeTextResponse(dirty)).toBe('Line 1\n\tLine 2\nLine 3');
      expect(sanitizeTextResponse(null)).toBe('');

      const oversized = 'a'.repeat(MAX_RESPONSE_LENGTH + 250);
      expect(sanitizeTextResponse(oversized)).toHaveLength(MAX_RESPONSE_LENGTH);
    });

    test('analyzeResponseText calculates wordCount, characterCount, lineCount, and depth flags', () => {
      const empty = analyzeResponseText('   ');
      expect(empty).toMatchObject({
        wordCount: 0,
        characterCount: 3,
        lineCount: 0,
        isEmpty: true,
        meetsMinLength: false,
        minWordThreshold: MIN_RECOMMENDED_WORDS,
        maxCharLimit: MAX_RESPONSE_LENGTH,
      });

      const detailed = analyzeResponseText(
        'We implemented Redis SET NX locks with a 24 hour TTL to guarantee strict idempotency across distributed payment endpoints.\nLatency stayed under 15ms.'
      );
      expect(detailed.isEmpty).toBe(false);
      expect(detailed.wordCount).toBe(23);
      expect(detailed.lineCount).toBe(2);
      expect(detailed.meetsMinLength).toBe(true);
    });

    test('resolveCaptureStatus handles skip, submit, capture, draft, and unanswered transitions', () => {
      expect(resolveCaptureStatus({ captureAction: 'skip', answerText: '' })).toBe('skipped');
      expect(resolveCaptureStatus({ captureAction: 'submit', answerText: 'Final answer' })).toBe('submitted');
      expect(resolveCaptureStatus({ captureAction: 'submit', answerText: '   ' })).toBe('unanswered');
      expect(resolveCaptureStatus({ captureAction: 'capture', answerText: 'Captured answer' })).toBe('captured');
      expect(
        resolveCaptureStatus({
          existingStatus: 'submitted',
          answerText: 'Same answer',
          textChanged: false,
        })
      ).toBe('submitted');
      expect(
        resolveCaptureStatus({
          existingStatus: 'submitted',
          answerText: 'Edited answer',
          textChanged: true,
        })
      ).toBe('draft');
    });

    test('buildQuestionResponseRecord tracks revisions, monotonic timeSpentSeconds, and timestamps', () => {
      const now1 = '2026-12-09T10:00:00.000Z';
      const first = buildQuestionResponseRecord({
        questionIndex: 0,
        question: sampleQuestions[0],
        answerText: 'Initial draft using idempotency headers.',
        captureAction: 'draft',
        timeSpentSeconds: 30,
        now: now1,
      });

      expect(first).toMatchObject({
        questionIndex: 0,
        questionId: 1,
        captureStatus: 'draft',
        wordCount: 5,
        timeSpentSeconds: 30,
        revisionCount: 1,
        startedAt: now1,
        lastUpdatedAt: now1,
        submittedAt: null,
      });

      const now2 = '2026-12-09T10:01:00.000Z';
      const second = buildQuestionResponseRecord({
        questionIndex: 0,
        question: sampleQuestions[0],
        existingRecord: first,
        answerText: 'Initial draft using idempotency headers and Redis atomic locks.',
        captureAction: 'submit',
        timeSpentSeconds: 10, // lower stale value should not reduce existing 30s
        now: now2,
      });

      expect(second.captureStatus).toBe('submitted');
      expect(second.timeSpentSeconds).toBe(30);
      expect(second.revisionCount).toBe(2);
      expect(second.startedAt).toBe(now1);
      expect(second.submittedAt).toBe(now2);
    });

    test('normalizeSessionResponseRecords and mergeSessionResponseCapture reconcile flat responses and finalizeAll', () => {
      const normalized = normalizeSessionResponseRecords(
        sampleQuestions,
        { '0': 'Legacy flat answer' },
        {}
      );
      expect(normalized.responses['0']).toBe('Legacy flat answer');
      expect(normalized.responseRecords['0'].captureStatus).toBe('draft');

      const merged = mergeSessionResponseCapture({
        questions: sampleQuestions,
        existingResponses: normalized.responses,
        existingRecords: normalized.responseRecords,
        singleCapture: {
          questionIndex: 1,
          answerText: 'Use EXPLAIN ANALYZE and composite B-Tree indexes.',
          captureAction: 'capture',
          timeSpentSeconds: 55,
        },
        finalizeAll: true,
      });

      expect(merged.responseRecords['0'].captureStatus).toBe('submitted');
      expect(merged.responseRecords['1'].captureStatus).toBe('submitted');
      expect(merged.responseRecords['1'].timeSpentSeconds).toBe(55);
      expect(merged.responseRecords['2'].captureStatus).toBe('unanswered');
    });

    test('clearSingleQuestionResponse resets target question without affecting other captured answers', () => {
      const base = mergeSessionResponseCapture({
        questions: sampleQuestions,
        incomingResponses: { '0': 'Answer 0', '1': 'Answer 1' },
      });

      const cleared = clearSingleQuestionResponse({
        questions: sampleQuestions,
        existingResponses: base.responses,
        existingRecords: base.responseRecords,
        questionIndex: 0,
      });

      expect(cleared.responses['0']).toBe('');
      expect(cleared.clearedRecord.captureStatus).toBe('unanswered');
      expect(cleared.responses['1']).toBe('Answer 1');
    });

    test('buildResponseCaptureSummary computes accurate session counts and completion percentage', () => {
      const merged = mergeSessionResponseCapture({
        questions: sampleQuestions,
        incomingRecords: {
          '0': { answerText: 'Detailed answer for Q1', captureAction: 'capture', timeSpentSeconds: 40 },
          '1': { answerText: '', captureAction: 'skip', isSkipped: true, timeSpentSeconds: 10 },
        },
      });

      const summary = buildResponseCaptureSummary(
        sampleQuestions,
        merged.responseRecords,
        merged.responses
      );

      expect(summary).toMatchObject({
        totalQuestions: 3,
        answeredCount: 1,
        capturedCount: 1,
        draftCount: 0,
        submittedCount: 0,
        skippedCount: 1,
        unansweredCount: 1,
        completionPercent: 33,
        totalWords: 4,
        totalTimeSpentSeconds: 50,
        readyForSubmission: true,
      });
      expect(summary.questionStatuses).toHaveLength(3);
    });
  });

  // =========================================================================
  // 2. Interview Timer Service Unit Tests
  // =========================================================================
  describe('mockInterviewTimerService', () => {
    test('parseQuestionDurationSeconds parses minutes, seconds, hours, and numeric inputs', () => {
      expect(parseQuestionDurationSeconds('5 min')).toBe(300);
      expect(parseQuestionDurationSeconds('90s')).toBe(90);
      expect(parseQuestionDurationSeconds('1 hour')).toBe(3600);
      expect(parseQuestionDurationSeconds(240)).toBe(240);
      expect(parseQuestionDurationSeconds('')).toBe(DEFAULT_QUESTION_DURATION_SECONDS);
    });

    test('computeSessionTimeLimitSeconds sums question budgets or respects clamped explicit limit', () => {
      expect(computeSessionTimeLimitSeconds(sampleQuestions)).toBe(900); // 5m + 8m + 2m = 15m
      expect(computeSessionTimeLimitSeconds([], null)).toBe(DEFAULT_SESSION_TIME_LIMIT_SECONDS);
      expect(computeSessionTimeLimitSeconds(sampleQuestions, 1200)).toBe(1200);
      expect(computeSessionTimeLimitSeconds(sampleQuestions, 10)).toBe(60); // clamped min
      expect(computeSessionTimeLimitSeconds(sampleQuestions, 99999)).toBe(7200); // clamped max
    });

    test('buildQuestionTimeBudgets & buildInitialTimerState create valid initial state', () => {
      const budgets = buildQuestionTimeBudgets(sampleQuestions);
      expect(budgets).toEqual({ '0': 300, '1': 480, '2': 120 });

      const init = buildInitialTimerState({
        timeLimitSeconds: 900,
        questions: sampleQuestions,
        now: '2026-12-09T10:00:00.000Z',
      });
      expect(init).toMatchObject({
        status: 'running',
        timeLimitSeconds: 900,
        elapsedSeconds: 0,
        remainingSeconds: 900,
        pausedAt: null,
        totalPausedSeconds: 0,
        expiredAt: null,
      });
    });

    test('reconcileTimerState handles pause, resume with paused duration tracking, grace time, and auto-expiry', () => {
      const initial = buildInitialTimerState({
        timeLimitSeconds: 900,
        questions: sampleQuestions,
        now: '2026-12-09T10:00:00.000Z',
      });

      const paused = reconcileTimerState({
        existingTimerState: initial,
        elapsedSeconds: 120,
        action: 'pause',
        questions: sampleQuestions,
        now: '2026-12-09T10:02:00.000Z',
      });
      expect(paused.status).toBe('paused');
      expect(paused.remainingSeconds).toBe(780);
      expect(paused.pausedAt).toBe('2026-12-09T10:02:00.000Z');

      const resumed = reconcileTimerState({
        existingTimerState: paused,
        elapsedSeconds: 120,
        action: 'resume',
        questions: sampleQuestions,
        now: '2026-12-09T10:02:45.000Z',
      });
      expect(resumed.status).toBe('running');
      expect(resumed.pausedAt).toBeNull();
      expect(resumed.totalPausedSeconds).toBe(45);

      const expired = reconcileTimerState({
        existingTimerState: resumed,
        elapsedSeconds: 900,
        action: 'sync',
        questions: sampleQuestions,
        now: '2026-12-09T10:15:45.000Z',
      });
      expect(expired.status).toBe('expired');
      expect(expired.remainingSeconds).toBe(0);
      expect(expired.expiredAt).toBe('2026-12-09T10:15:45.000Z');

      const extended = reconcileTimerState({
        existingTimerState: expired,
        elapsedSeconds: 900,
        action: 'resume',
        graceSeconds: 120,
        questions: sampleQuestions,
        now: '2026-12-09T10:16:00.000Z',
      });
      expect(extended.status).toBe('running');
      expect(extended.timeLimitSeconds).toBe(1020);
      expect(extended.remainingSeconds).toBe(120);
      expect(extended.graceSecondsAdded).toBe(120);
    });

    test('buildTimerSummary computes warning, critical, paused, and expired flags', () => {
      const warning = buildTimerSummary({
        timeLimitSeconds: 900,
        durationSeconds: 750, // 150s remaining <= 180s
        questions: sampleQuestions,
      });
      expect(warning.isWarning).toBe(true);
      expect(warning.isCritical).toBe(false);
      expect(warning.isExpired).toBe(false);

      const critical = buildTimerSummary({
        timeLimitSeconds: 900,
        durationSeconds: 855, // 45s remaining <= 60s
        questions: sampleQuestions,
      });
      expect(critical.isWarning).toBe(true);
      expect(critical.isCritical).toBe(true);
      expect(critical.isExpired).toBe(false);
    });
  });

  // =========================================================================
  // 3. Response Capture & Timer Validation Middleware Unit Tests
  // =========================================================================
  describe('mockInterviewValidation (Response & Timer)', () => {
    let req;
    let res;
    let next;

    beforeEach(() => {
      req = { body: {}, params: {}, user: null };
      res = {};
      next = jest.fn();
    });

    test('validateCaptureResponse passes valid draft, skip, and batch payloads', () => {
      req.params = { questionIndex: '1' };
      req.body = {
        answerText: 'Structured text answer',
        captureAction: 'CAPTURE',
        timeSpentSeconds: 45,
        inputMode: 'TEXT',
      };

      validateCaptureResponse(req, res, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(req.body.questionIndex).toBe(1);
      expect(req.body.captureAction).toBe('capture');
      expect(req.body.inputMode).toBe('text');
    });

    test('validateCaptureResponse rejects empty submit, oversized text, and invalid captureAction', () => {
      req.body = { answerText: '   ', captureAction: 'submit' };
      validateCaptureResponse(req, res, next);
      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'Candidate response cannot be empty when submitting an answer.',
        400
      );
      expect(next).not.toHaveBeenCalled();

      jest.clearAllMocks();
      req.body = { answerText: 'x'.repeat(MAX_RESPONSE_LENGTH + 1) };
      validateCaptureResponse(req, res, next);
      expect(errorResponse).toHaveBeenCalledWith(
        res,
        expect.stringContaining('cannot exceed'),
        400
      );

      jest.clearAllMocks();
      req.body = { answerText: 'Valid', captureAction: 'invalid_action' };
      validateCaptureResponse(req, res, next);
      expect(errorResponse).toHaveBeenCalledWith(
        res,
        expect.stringContaining('Invalid captureAction'),
        400
      );
    });

    test('validateQuestionIndexParam validates non-negative integer param', () => {
      req.params = { questionIndex: '2' };
      validateQuestionIndexParam(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(req.params.questionIndex).toBe(2);

      jest.clearAllMocks();
      req.params = { questionIndex: '-1' };
      validateQuestionIndexParam(req, res, next);
      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'questionIndex parameter must be a non-negative integer.',
        400
      );
    });

    test('validateSessionTimer validates timer actions, elapsedSeconds, and graceSeconds', () => {
      req.body = {
        action: 'PAUSE',
        elapsedSeconds: 200,
        timeLimitSeconds: 900,
        graceSeconds: 120,
      };
      validateSessionTimer(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(req.body.action).toBe('pause');

      jest.clearAllMocks();
      req.body = { action: 'warp_speed' };
      validateSessionTimer(req, res, next);
      expect(errorResponse).toHaveBeenCalledWith(
        res,
        expect.stringContaining('Invalid timer action'),
        400
      );

      jest.clearAllMocks();
      req.body = { elapsedSeconds: -5 };
      validateSessionTimer(req, res, next);
      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'elapsedSeconds must be a non-negative number.',
        400
      );
    });

    test('validateStartSession rejects invalid timeLimitSeconds and durationMinutes', () => {
      req.body = { roleTitle: 'Backend Developer', timeLimitSeconds: 30 };
      validateStartSession(req, res, next);
      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'timeLimitSeconds must be between 60 and 7200 seconds.',
        400
      );

      jest.clearAllMocks();
      req.body = { roleTitle: 'Backend Developer', durationMinutes: 200 };
      validateStartSession(req, res, next);
      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'durationMinutes must be between 1 and 120 minutes.',
        400
      );
    });
  });

  // =========================================================================
  // 4. Session Model & Controller Unit Tests (Response & Timer)
  // =========================================================================
  describe('mockInterviewSessionModel & Controller (Response & Timer)', () => {
    const user = { id: 42, role: 'candidate', fullName: 'Sam Candidate' };

    test('captureSessionResponse persists captured answer, metrics, and advances question index when advanceToNext=true', async () => {
      const existingRow = makeDbSessionRow();

      db.query.mockResolvedValueOnce({ rows: [existingRow] }); // captureSessionResponse -> findInterviewSessionById
      db.query.mockResolvedValueOnce({ rows: [existingRow] }); // updateInterviewSession -> findInterviewSessionById
      db.query.mockImplementationOnce(async (_sql, values) => ({
        rows: [
          makeDbSessionRow({
            responses: JSON.parse(values[0]),
            current_question_index: values[1],
            duration_seconds: values[2],
            response_records: JSON.parse(values[9]),
            time_limit_seconds: values[10],
            timer_state: JSON.parse(values[11]),
          }),
        ],
      }));

      const result = await captureSessionResponse(
        701,
        {
          questionIndex: 0,
          answerText: 'Use Idempotency-Key headers backed by atomic Redis SET NX.',
          captureAction: 'capture',
          timeSpentSeconds: 65,
          durationSeconds: 65,
          advanceToNext: true,
        },
        user
      );

      expect(result.capturedRecord.captureStatus).toBe('captured');
      expect(result.capturedRecord.wordCount).toBe(9);
      expect(result.session.currentQuestionIndex).toBe(1);
      expect(result.responseSummary.answeredCount).toBe(1);
    });

    test('clearSessionQuestionResponse clears only the targeted question response', async () => {
      const rowWithAnswers = makeDbSessionRow({
        responses: { '0': 'Answer A', '1': 'Answer B' },
      });

      db.query.mockResolvedValueOnce({ rows: [rowWithAnswers] });
      db.query.mockResolvedValueOnce({ rows: [rowWithAnswers] });
      db.query.mockImplementationOnce(async (_sql, values) => ({
        rows: [
          makeDbSessionRow({
            responses: JSON.parse(values[0]),
            response_records: JSON.parse(values[9]),
          }),
        ],
      }));

      const result = await clearSessionQuestionResponse(701, 0, user);
      expect(result.clearedRecord.captureStatus).toBe('unanswered');
      expect(result.session.responses['0']).toBe('');
      expect(result.session.responses['1']).toBe('Answer B');
    });

    test('syncSessionTimer pauses and persists timerState on active session', async () => {
      const existingRow = makeDbSessionRow();

      db.query.mockResolvedValueOnce({ rows: [existingRow] });
      db.query.mockResolvedValueOnce({ rows: [existingRow] });
      db.query.mockImplementationOnce(async (_sql, values) => ({
        rows: [
          makeDbSessionRow({
            duration_seconds: values[2],
            time_limit_seconds: values[10],
            timer_state: JSON.parse(values[11]),
          }),
        ],
      }));

      const result = await syncSessionTimer(
        701,
        {
          action: 'pause',
          elapsedSeconds: 180,
          questionIndex: 0,
          questionTimeSpentSeconds: 180,
        },
        user
      );

      expect(result.timerState.status).toBe('paused');
      expect(result.timerSummary.remainingSeconds).toBe(720);
      expect(result.session.durationSeconds).toBe(180);
    });

    test('Controller handlers return standardized responses for GET/POST/DELETE response and timer routes', async () => {
      const row = makeDbSessionRow({
        responses: { '0': 'Captured answer' },
        duration_seconds: 100,
      });
      const res = {};

      // getSessionResponsesHandler
      db.query.mockResolvedValueOnce({ rows: [row] });
      await getSessionResponsesHandler({ params: { id: '701' }, user }, res);
      expect(successResponse).toHaveBeenLastCalledWith(
        res,
        'Session responses retrieved successfully.',
        expect.objectContaining({
          sessionId: 701,
          responses: expect.objectContaining({ '0': 'Captured answer' }),
        })
      );

      // captureSessionResponseHandler
      db.query.mockResolvedValueOnce({ rows: [row] });
      db.query.mockResolvedValueOnce({ rows: [row] });
      db.query.mockImplementationOnce(async (_sql, values) => ({
        rows: [
          makeDbSessionRow({
            responses: JSON.parse(values[0]),
            response_records: JSON.parse(values[9]),
          }),
        ],
      }));
      await captureSessionResponseHandler(
        {
          params: { id: '701', questionIndex: '0' },
          body: { answerText: 'Updated response', captureAction: 'capture' },
          user,
        },
        res
      );
      expect(successResponse).toHaveBeenLastCalledWith(
        res,
        'Interview response captured successfully.',
        expect.objectContaining({
          capturedRecord: expect.objectContaining({ captureStatus: 'captured' }),
        })
      );

      // clearSessionResponseHandler
      db.query.mockResolvedValueOnce({ rows: [row] });
      db.query.mockResolvedValueOnce({ rows: [row] });
      db.query.mockImplementationOnce(async (_sql, values) => ({
        rows: [
          makeDbSessionRow({
            responses: JSON.parse(values[0]),
            response_records: JSON.parse(values[9]),
          }),
        ],
      }));
      await clearSessionResponseHandler(
        { params: { id: '701', questionIndex: '0' }, user },
        res
      );
      expect(successResponse).toHaveBeenLastCalledWith(
        res,
        'Interview response cleared successfully.',
        expect.objectContaining({
          clearedRecord: expect.objectContaining({ captureStatus: 'unanswered' }),
        })
      );

      // getSessionTimerHandler
      db.query.mockResolvedValueOnce({ rows: [row] });
      await getSessionTimerHandler({ params: { id: '701' }, user }, res);
      expect(successResponse).toHaveBeenLastCalledWith(
        res,
        'Interview timer retrieved successfully.',
        expect.objectContaining({
          sessionId: 701,
          timeLimitSeconds: 900,
          durationSeconds: 100,
        })
      );

      // updateSessionTimerHandler
      db.query.mockResolvedValueOnce({ rows: [row] });
      db.query.mockResolvedValueOnce({ rows: [row] });
      db.query.mockImplementationOnce(async (_sql, values) => ({
        rows: [
          makeDbSessionRow({
            duration_seconds: values[2],
            time_limit_seconds: values[10],
            timer_state: JSON.parse(values[11]),
          }),
        ],
      }));
      await updateSessionTimerHandler(
        { params: { id: '701' }, body: { action: 'pause', elapsedSeconds: 120 }, user },
        res
      );
      expect(successResponse).toHaveBeenLastCalledWith(
        res,
        'Interview timer updated successfully.',
        expect.objectContaining({
          timerState: expect.objectContaining({ status: 'paused' }),
        })
      );
    });
  });
});
