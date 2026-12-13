process.env.JWT_SECRET = 'integration-test-secret-mock-interview-response-audit';

const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn().mockImplementation(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

jest.mock('../../config/db', () => ({
  connect: jest.fn(),
  query: jest.fn(),
}));

const request = require('supertest');
const app = require('../../app');
const db = require('../../config/db');
const { signToken } = require('../../services/tokenService');
const { findAuditLogs, getAuditLogStats } = require('../../models/auditLogModel');
const { MockInterviewAgent } = require('../../services/mockInterviewAgentService');

describe('Mock Interview Response Storage & Audit Logs Integration Tests', () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  let candidateToken;
  let otherCandidateToken;
  let adminToken;
  let guestToken;

  let sessionStore;
  let responseRowsStore;
  let auditLogsStore;

  const sampleQuestions = [
    {
      id: 1,
      number: 1,
      title: 'Question 1',
      topic: 'REST APIs',
      category: 'Backend',
      difficulty: 'Medium',
      duration: '5 min',
      jdReference: 'Skill: Node.js',
      description: 'How do you design idempotent REST APIs in Node.js?',
      question: 'How do you design idempotent REST APIs in Node.js?',
      hint: 'Cover idempotency keys and atomic Redis locks.',
    },
    {
      id: 2,
      number: 2,
      title: 'Question 2',
      topic: 'PostgreSQL Optimization',
      category: 'Databases',
      difficulty: 'Hard',
      duration: '8 min',
      jdReference: 'Skill: PostgreSQL',
      description: 'How do you diagnose slow PostgreSQL joins under high concurrency?',
      question: 'How do you diagnose slow PostgreSQL joins under high concurrency?',
      hint: 'Use EXPLAIN ANALYZE and composite indexes.',
    },
    {
      id: 3,
      number: 3,
      title: 'Question 3',
      topic: 'Leadership & Trade-offs',
      category: 'Behavioral',
      difficulty: 'Easy',
      duration: '2 min',
      description: 'Describe a time you resolved a technical disagreement.',
      question: 'Describe a time you resolved a technical disagreement.',
      hint: 'Use STAR structure.',
    },
  ];

  const makeSessionRow = (overrides = {}) => ({
    id: 801,
    session_code: '#INT-80101',
    user_id: 101,
    role_id: 'backend',
    role_title: 'Backend Developer',
    category: 'engineering',
    candidate_name: 'Alex Candidate',
    job_description: 'Senior Backend Developer with Node.js, PostgreSQL, and Redis.',
    jd_analysis: {
      detectedRole: 'Senior Backend Developer',
      seniorityLevel: 'Senior',
      technicalSkills: ['Node.js', 'PostgreSQL', 'Redis'],
      softSkills: ['Communication'],
      responsibilities: ['Design scalable REST APIs'],
      experienceRequirements: ['4+ years backend engineering'],
    },
    interview_mode: 'text',
    persona: 'balanced',
    focus_type: 'balanced',
    difficulty: 'mixed',
    status: 'in_progress',
    questions: sampleQuestions,
    responses: {},
    response_records: {},
    conversation_history: [
      {
        role: 'ai',
        questionIndex: 0,
        action: 'opening',
        text: 'Welcome Alex Candidate to your Backend Developer mock interview.',
      },
    ],
    current_question_index: 0,
    follow_up_counts: {},
    question_evaluations: [],
    evaluation: null,
    overall_score: null,
    duration_seconds: 0,
    time_limit_seconds: 900,
    timer_state: {},
    started_at: '2026-12-13T09:00:00.000Z',
    completed_at: null,
    created_at: '2026-12-13T09:00:00.000Z',
    updated_at: '2026-12-13T09:00:00.000Z',
    ...overrides,
  });

  /**
   * Installs an in-memory SQL router on mocked `db.query` that faithfully models
   * `mock_interview_sessions`, `mock_interview_responses`, and `audit_logs`.
   */
  const installSqlMock = (initialSession = makeSessionRow()) => {
    sessionStore = initialSession ? { ...initialSession } : null;
    responseRowsStore = [];
    auditLogsStore = [];
    let responseSeq = 1;
    let auditSeq = 1;

    db.query.mockImplementation(async (sql, values = []) => {
      const normalized = String(sql || '').replace(/\s+/g, ' ').trim();

      if (normalized.includes('FROM mock_interview_roles')) {
        return {
          rows: [
            {
              id: 1,
              role_id: 'backend',
              title: 'Backend Developer',
              description: 'System architecture and API design.',
              category: 'engineering',
              skills: ['Node.js', 'PostgreSQL', 'Redis'],
            },
          ],
        };
      }

      if (normalized.includes('INSERT INTO mock_interview_sessions')) {
        sessionStore = makeSessionRow({
          id: 801,
          session_code: values[0],
          user_id: values[1],
          role_id: values[2],
          role_title: values[3],
          category: values[4],
          candidate_name: values[5],
          job_description: values[6],
          jd_analysis: values[7] ? JSON.parse(values[7]) : null,
          interview_mode: values[8],
          persona: values[9],
          focus_type: values[10],
          difficulty: values[11],
          questions: JSON.parse(values[12]),
          responses: JSON.parse(values[13]),
          conversation_history: JSON.parse(values[14]),
          current_question_index: values[15],
          follow_up_counts: JSON.parse(values[16]),
          response_records: JSON.parse(values[17]),
          time_limit_seconds: values[18],
          timer_state: JSON.parse(values[19]),
        });
        return { rows: [{ ...sessionStore }] };
      }

      if (normalized.includes('SELECT * FROM mock_interview_sessions')) {
        if (!sessionStore) return { rows: [] };
        const lookup = String(values[0] || '').toLowerCase();
        const matches =
          String(sessionStore.id) === lookup ||
          String(sessionStore.session_code || '').toLowerCase() === lookup;
        return { rows: matches ? [{ ...sessionStore }] : [] };
      }

      if (
        normalized.includes('UPDATE mock_interview_sessions') &&
        normalized.includes("status = 'completed'")
      ) {
        sessionStore = {
          ...sessionStore,
          status: 'completed',
          responses: JSON.parse(values[0]),
          duration_seconds: values[1],
          evaluation: values[2] ? JSON.parse(values[2]) : null,
          overall_score: values[3],
          question_evaluations: JSON.parse(values[4]),
          response_records: JSON.parse(values[5]),
          timer_state: JSON.parse(values[6]),
          completed_at: '2026-12-13T09:15:00.000Z',
          updated_at: '2026-12-13T09:15:00.000Z',
        };
        return { rows: [{ ...sessionStore }] };
      }

      if (normalized.includes('UPDATE mock_interview_sessions')) {
        sessionStore = {
          ...sessionStore,
          responses: JSON.parse(values[0]),
          current_question_index: values[1],
          duration_seconds: values[2],
          interview_mode: values[3],
          persona: values[4],
          status: values[5],
          conversation_history: JSON.parse(values[6]),
          follow_up_counts: JSON.parse(values[7]),
          question_evaluations: JSON.parse(values[8]),
          response_records: JSON.parse(values[9]),
          time_limit_seconds: values[10],
          timer_state: JSON.parse(values[11]),
          updated_at: '2026-12-13T09:05:00.000Z',
        };
        return { rows: [{ ...sessionStore }] };
      }

      if (normalized.includes('INSERT INTO mock_interview_responses')) {
        const stride = 18;
        const upserted = [];
        for (let offset = 0; offset < values.length; offset += stride) {
          const rowObj = {
            id: responseSeq++,
            session_id: values[offset],
            user_id: values[offset + 1],
            question_index: values[offset + 2],
            question_id: values[offset + 3],
            question_title: values[offset + 4],
            topic: values[offset + 5],
            answer_text: values[offset + 6],
            capture_status: values[offset + 7],
            input_mode: values[offset + 8],
            word_count: values[offset + 9],
            character_count: values[offset + 10],
            line_count: values[offset + 11],
            time_spent_seconds: values[offset + 12],
            revision_count: values[offset + 13],
            is_skipped: values[offset + 14],
            started_at: values[offset + 15],
            submitted_at: values[offset + 16],
            last_updated_at: values[offset + 17],
            created_at: '2026-12-13T09:02:00.000Z',
            updated_at: '2026-12-13T09:05:00.000Z',
          };

          const existingIdx = responseRowsStore.findIndex(
            (r) =>
              Number(r.session_id) === Number(rowObj.session_id) &&
              Number(r.question_index) === Number(rowObj.question_index)
          );
          if (existingIdx >= 0) {
            const prev = responseRowsStore[existingIdx];
            const merged = {
              ...rowObj,
              id: prev.id,
              time_spent_seconds: Math.max(prev.time_spent_seconds, rowObj.time_spent_seconds),
              revision_count: Math.max(prev.revision_count, rowObj.revision_count),
              started_at: prev.started_at || rowObj.started_at,
            };
            responseRowsStore[existingIdx] = merged;
            upserted.push(merged);
          } else {
            responseRowsStore.push(rowObj);
            upserted.push(rowObj);
          }
        }
        return { rows: upserted };
      }

      if (normalized.includes('SELECT * FROM mock_interview_responses')) {
        const sid = Number(values[0]);
        const rows = responseRowsStore
          .filter((r) => Number(r.session_id) === sid)
          .sort((a, b) => a.question_index - b.question_index);
        return { rows };
      }

      if (normalized.includes('DELETE FROM mock_interview_responses')) {
        const sid = Number(values[0]);
        responseRowsStore = responseRowsStore.filter((r) => Number(r.session_id) !== sid);
        return { rowCount: 1 };
      }

      if (normalized.includes('INSERT INTO audit_logs')) {
        const auditRow = {
          id: auditSeq++,
          event_id: values[0],
          event_type: values[1],
          action_type: values[2],
          module: values[3],
          severity: values[4],
          status: values[5],
          actor_user_id: values[6],
          actor_name: values[7],
          actor_email: values[8],
          actor_role: values[9],
          target_type: values[10],
          target_id: values[11],
          target_label: values[12],
          ip_address: values[13],
          user_agent: values[14],
          request_method: values[15],
          request_path: values[16],
          correlation_id: values[17],
          description: values[18],
          changes: JSON.parse(values[19]),
          metadata: JSON.parse(values[20]),
          occurred_at: values[21],
          created_at: '2026-12-13T09:05:00.000Z',
        };
        auditLogsStore.push(auditRow);
        return { rows: [auditRow] };
      }

      if (normalized.includes('SELECT COUNT(*)::int AS total FROM audit_logs')) {
        return { rows: [{ total: auditLogsStore.length }] };
      }

      if (normalized.includes('SELECT * FROM audit_logs')) {
        return { rows: [...auditLogsStore].reverse() };
      }

      if (normalized.includes('FROM audit_logs') && normalized.includes('total_events')) {
        return {
          rows: [
            {
              total_events: auditLogsStore.length,
              active_modules: new Set(auditLogsStore.map((a) => a.module)).size,
              total_failures: auditLogsStore.filter((a) => a.status === 'failure').length,
              critical_events: auditLogsStore.filter((a) =>
                ['high', 'critical'].includes(a.severity)
              ).length,
            },
          ],
        };
      }

      return { rows: [] };
    });
  };

  beforeAll(() => {
    candidateToken = signToken({
      id: 101,
      email: 'candidate@test.com',
      fullName: 'Alex Candidate',
      role: 'candidate',
    });

    otherCandidateToken = signToken({
      id: 202,
      email: 'other@test.com',
      fullName: 'Jordan Other',
      role: 'candidate',
    });

    adminToken = signToken({
      id: 999,
      email: 'admin@test.com',
      fullName: 'System Admin',
      role: 'admin',
    });

    guestToken = signToken({
      id: 303,
      email: 'guest@test.com',
      fullName: 'External Guest',
      role: 'external_guest',
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockGenerateContent.mockReset();
    delete process.env.GEMINI_API_KEY;
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    if (originalGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    }
  });

  // =========================================================================
  // 1. Interview Start Event Recording
  // =========================================================================
  describe('Interview Start & Audit Event Recording', () => {
    test('POST /api/mock-interviews/sessions/start persists session and records MOCK_INTERVIEW_SESSION_STARTED audit log', async () => {
      installSqlMock(null);

      const res = await request(app)
        .post('/api/mock-interviews/sessions/start')
        .set('Authorization', `Bearer ${candidateToken}`)
        .set('x-correlation-id', 'corr-start-001')
        .send({
          roleId: 'backend',
          roleTitle: 'Backend Developer',
          interviewMode: 'text',
          persona: 'balanced',
          questions: sampleQuestions,
        });

      expect(res.status).toBe(201);
      expect(res.body.working).toBe(true);
      expect(res.body.auditEventId).toMatch(/^AUD-/);
      expect(res.body.session.timeLimitSeconds).toBe(900);

      expect(auditLogsStore).toHaveLength(1);
      const startEvent = auditLogsStore[0];
      expect(startEvent).toMatchObject({
        event_type: 'MOCK_INTERVIEW_SESSION_STARTED',
        action_type: 'Mock Interview Started',
        module: 'MOCK_INTERVIEW_SERVICE',
        status: 'success',
        severity: 'info',
        actor_user_id: 101,
        actor_name: 'Alex Candidate',
        actor_role: 'candidate',
        target_type: 'mock_interview_session',
        target_id: '801',
        correlation_id: 'corr-start-001',
      });
      expect(startEvent.metadata).toMatchObject({
        roleId: 'backend',
        roleTitle: 'Backend Developer',
        interviewMode: 'text',
        questionCount: 3,
        timeLimitSeconds: 900,
      });
      expect(startEvent.changes.after).toMatchObject({
        status: 'in_progress',
        interviewMode: 'text',
        questionCount: 3,
      });
    });

    test('records failure audit event when starting an interview throws unexpectedly', async () => {
      installSqlMock(null);
      jest
        .spyOn(MockInterviewAgent.prototype, 'startSession')
        .mockRejectedValueOnce(new Error('Simulated agent start failure'));

      const res = await request(app)
        .post('/api/mock-interviews/sessions/start')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          roleId: 'backend',
          roleTitle: 'Backend Developer',
          questions: sampleQuestions,
        });

      expect(res.status).toBe(500);
      const failureEvent = auditLogsStore.find(
        (e) => e.status === 'failure' && e.event_type === 'MOCK_INTERVIEW_SESSION_STARTED'
      );
      expect(failureEvent).toBeTruthy();
      expect(failureEvent.severity).toBe('medium');
      expect(failureEvent.metadata.errorMessage).toBe('Simulated agent start failure');
    });
  });

  // =========================================================================
  // 2. Response Storage & Lifecycle Endpoints
  // =========================================================================
  describe('Response Storage (Capture, Batch Save, Retrieve, Clear) & Audit Logging', () => {
    test('POST /sessions/:id/responses captures response, upserts mock_interview_responses, advances index, and logs audit event', async () => {
      installSqlMock(makeSessionRow());

      const res = await request(app)
        .post('/api/mock-interviews/sessions/801/responses')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          questionIndex: 0,
          answerText:
            'We require an Idempotency-Key header stored in Redis with SET NX and a 24-hour TTL to prevent duplicate writes.',
          captureAction: 'capture',
          inputMode: 'text',
          timeSpentSeconds: 75,
          durationSeconds: 75,
          advanceToNext: true,
        });

      expect(res.status).toBe(200);
      expect(res.body.working).toBe(true);
      expect(res.body.capturedRecord).toMatchObject({
        questionIndex: 0,
        captureStatus: 'captured',
        inputMode: 'text',
        wordCount: 19,
        timeSpentSeconds: 75,
      });
      expect(res.body.session.currentQuestionIndex).toBe(1);
      expect(res.body.savedResponses.length).toBeGreaterThanOrEqual(1);

      const q0Row = responseRowsStore.find((r) => r.question_index === 0);
      expect(q0Row).toMatchObject({
        session_id: 801,
        user_id: 101,
        capture_status: 'captured',
        word_count: 19,
        time_spent_seconds: 75,
      });

      const auditEntry = auditLogsStore.find(
        (e) => e.event_type === 'MOCK_INTERVIEW_RESPONSE_SAVED'
      );
      expect(auditEntry).toBeTruthy();
      expect(auditEntry.metadata).toMatchObject({
        sessionId: 801,
        questionIndex: 0,
        captureAction: 'capture',
        wordCount: 19,
        timeSpentSeconds: 75,
      });
    });

    test('PUT /sessions/:id/responses and POST /sessions/:id/responses/save persist batch responses and return auditEventId', async () => {
      installSqlMock(makeSessionRow());

      const putRes = await request(app)
        .put('/api/mock-interviews/sessions/801/responses')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          responses: {
            0: 'Use Idempotency-Key with Redis SET NX.',
            1: 'Run EXPLAIN ANALYZE and add composite B-Tree indexes.',
          },
          responseRecords: {
            0: { captureAction: 'capture', timeSpentSeconds: 50 },
            1: { captureAction: 'capture', timeSpentSeconds: 90 },
          },
          currentQuestionIndex: 1,
          durationSeconds: 140,
        });

      expect(putRes.status).toBe(200);
      expect(putRes.body.working).toBe(true);
      expect(putRes.body.auditEventId).toMatch(/^AUD-/);
      expect(putRes.body.responseSummary).toMatchObject({
        totalQuestions: 3,
        answeredCount: 2,
        capturedCount: 2,
      });
      expect(responseRowsStore).toHaveLength(3);
      expect(responseRowsStore.find((r) => r.question_index === 1).capture_status).toBe('captured');

      const saveAliasRes = await request(app)
        .post('/api/mock-interviews/sessions/801/responses/save')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          questionIndex: 2,
          answerText: 'Aligned the team around objective load-test benchmarks.',
          captureAction: 'submit',
          timeSpentSeconds: 45,
          durationSeconds: 185,
        });

      expect(saveAliasRes.status).toBe(200);
      expect(saveAliasRes.body.responseSummary.answeredCount).toBe(3);
      expect(responseRowsStore.find((r) => r.question_index === 2).capture_status).toBe('submitted');

      // Retrieve saved responses via GET /sessions/:id/responses
      const getRes = await request(app)
        .get('/api/mock-interviews/sessions/801/responses')
        .set('Authorization', `Bearer ${candidateToken}`);

      expect(getRes.status).toBe(200);
      expect(getRes.body.savedResponses).toHaveLength(3);
      expect(getRes.body.responses['0']).toContain('Idempotency-Key');
      expect(getRes.body.responses['2']).toContain('benchmarks');
    });

    test('DELETE /sessions/:id/responses/:questionIndex clears targeted response and logs clear audit event', async () => {
      installSqlMock(
        makeSessionRow({
          responses: { 0: 'Answer 0', 1: 'Answer 1' },
        })
      );

      const delRes = await request(app)
        .delete('/api/mock-interviews/sessions/801/responses/0')
        .set('Authorization', `Bearer ${candidateToken}`);

      expect(delRes.status).toBe(200);
      expect(delRes.body.clearedRecord.captureStatus).toBe('unanswered');
      expect(delRes.body.session.responses['0']).toBe('');
      expect(delRes.body.session.responses['1']).toBe('Answer 1');

      const clearAudit = auditLogsStore.find(
        (e) => e.event_type === 'MOCK_INTERVIEW_RESPONSE_SAVED' && e.metadata?.captureAction === 'clear'
      );
      expect(clearAudit).toBeTruthy();
      expect(clearAudit.metadata.questionIndex).toBe(0);
    });

    test('enforces ownership, role access, and validation guards on response storage endpoints', async () => {
      installSqlMock(makeSessionRow({ user_id: 101 }));

      const forbiddenRole = await request(app)
        .post('/api/mock-interviews/sessions/801/responses')
        .set('Authorization', `Bearer ${guestToken}`)
        .send({ questionIndex: 0, answerText: 'Hello' });
      expect(forbiddenRole.status).toBe(403);

      const otherUser = await request(app)
        .put('/api/mock-interviews/sessions/801/responses')
        .set('Authorization', `Bearer ${otherCandidateToken}`)
        .send({ responses: { 0: 'Tampered' } });
      expect(otherUser.status).toBe(403);

      const unauthenticated = await request(app)
        .get('/api/mock-interviews/sessions/801/responses');
      expect(unauthenticated.status).toBe(401);

      const emptySubmit = await request(app)
        .post('/api/mock-interviews/sessions/801/responses')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({ questionIndex: 0, answerText: '   ', captureAction: 'submit' });
      expect(emptySubmit.status).toBe(400);
      expect(emptySubmit.body.message).toContain('cannot be empty');

      const adminAllowed = await request(app)
        .get('/api/mock-interviews/sessions/801/responses')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminAllowed.status).toBe(200);
    });
  });

  // =========================================================================
  // 3. AI Turn, Timer Sync, Completion & Abandonment Audit Events
  // =========================================================================
  describe('Turn Submission, Timer Sync, Completion & Abandonment Audit Events', () => {
    test('POST /sessions/:id/respond persists turn response and records MOCK_INTERVIEW_RESPONSE_SUBMITTED audit event', async () => {
      installSqlMock(makeSessionRow());

      const res = await request(app)
        .post('/api/mock-interviews/sessions/801/respond')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          questionIndex: 0,
          answer:
            'In my Node.js service, we required an Idempotency-Key header stored in Redis using atomic SET NX with a 24h TTL. The trade-off versus database locks kept p95 latency under 20ms with zero duplicate writes.',
          durationSeconds: 95,
          timeSpentSeconds: 95,
        });

      expect(res.status).toBe(200);
      expect(res.body.auditEventId).toMatch(/^AUD-/);
      expect(res.body.agentResponse.shouldAdvance).toBe(true);

      const turnAudit = auditLogsStore.find(
        (e) => e.event_type === 'MOCK_INTERVIEW_RESPONSE_SUBMITTED'
      );
      expect(turnAudit).toBeTruthy();
      expect(turnAudit).toMatchObject({
        action_type: 'Mock Interview Response Submitted',
        module: 'MOCK_INTERVIEW_SERVICE',
        status: 'success',
      });
      expect(turnAudit.metadata).toMatchObject({
        sessionId: 801,
        questionIndex: 0,
        captureAction: 'turn_submit',
        agentAction: 'next_question',
      });
      expect(turnAudit.metadata.answerScore).toBeGreaterThan(0);
    });

    test('POST /sessions/:id/complete finalizes response storage and records completion + response audit events', async () => {
      installSqlMock(
        makeSessionRow({
          responses: {
            0: 'Idempotency-Key in Redis with SET NX.',
          },
        })
      );

      const res = await request(app)
        .post('/api/mock-interviews/sessions/801/complete')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          responses: {
            1: 'EXPLAIN ANALYZE and composite B-Tree indexes reduced p95 latency by 60%.',
          },
          durationSeconds: 320,
        });

      expect(res.status).toBe(200);
      expect(res.body.session.status).toBe('completed');
      expect(res.body.auditEventId).toMatch(/^AUD-/);

      expect(responseRowsStore.find((r) => r.question_index === 0).capture_status).toBe('submitted');
      expect(responseRowsStore.find((r) => r.question_index === 1).capture_status).toBe('submitted');

      const finalResponseAudit = auditLogsStore.find(
        (e) =>
          e.event_type === 'MOCK_INTERVIEW_RESPONSE_SUBMITTED' &&
          e.metadata?.captureAction === 'final_submit'
      );
      expect(finalResponseAudit).toBeTruthy();

      const completedAudit = auditLogsStore.find(
        (e) => e.event_type === 'MOCK_INTERVIEW_SESSION_COMPLETED'
      );
      expect(completedAudit).toBeTruthy();
      expect(completedAudit).toMatchObject({
        action_type: 'Mock Interview Completed',
        module: 'MOCK_INTERVIEW_SERVICE',
        status: 'success',
        severity: 'info',
        target_type: 'mock_interview_session',
        target_id: '801',
      });
      expect(completedAudit.changes.before).toEqual({ status: 'in_progress' });
      expect(completedAudit.changes.after.status).toBe('completed');
      expect(completedAudit.metadata).toMatchObject({
        sessionId: 801,
        durationSeconds: 320,
        answeredCount: 2,
        totalQuestions: 3,
      });
    });

    test('POST /sessions/:id/abandon ends session early and records MOCK_INTERVIEW_SESSION_ABANDONED audit event', async () => {
      installSqlMock(makeSessionRow());

      const res = await request(app)
        .post('/api/mock-interviews/sessions/801/abandon')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          responses: { 0: 'Partial draft before leaving' },
          durationSeconds: 110,
          currentQuestionIndex: 0,
        });

      expect(res.status).toBe(200);
      expect(res.body.session.status).toBe('abandoned');
      expect(res.body.auditEventId).toMatch(/^AUD-/);

      const abandonedAudit = auditLogsStore.find(
        (e) => e.event_type === 'MOCK_INTERVIEW_SESSION_ABANDONED'
      );
      expect(abandonedAudit).toBeTruthy();
      expect(abandonedAudit).toMatchObject({
        action_type: 'Mock Interview Ended Early',
        status: 'warning',
        severity: 'low',
        target_id: '801',
      });
      expect(abandonedAudit.metadata).toMatchObject({
        sessionId: 801,
        durationSeconds: 110,
        currentQuestionIndex: 0,
      });
    });

    test('POST /sessions/:id/timer persists pause, resume with graceSeconds, and GET /timer returns updated summary', async () => {
      installSqlMock(makeSessionRow());

      const pauseRes = await request(app)
        .post('/api/mock-interviews/sessions/801/timer')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          action: 'pause',
          elapsedSeconds: 240,
          questionIndex: 0,
          questionTimeSpentSeconds: 240,
        });

      expect(pauseRes.status).toBe(200);
      expect(pauseRes.body.timerState.status).toBe('paused');
      expect(pauseRes.body.timerSummary.remainingSeconds).toBe(660);

      const getRes = await request(app)
        .get('/api/mock-interviews/sessions/801/timer')
        .set('Authorization', `Bearer ${candidateToken}`);

      expect(getRes.status).toBe(200);
      expect(getRes.body.timerState.status).toBe('paused');
      expect(getRes.body.durationSeconds).toBe(240);

      const resumeRes = await request(app)
        .patch('/api/mock-interviews/sessions/801/timer')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          action: 'resume',
          elapsedSeconds: 900,
          graceSeconds: 120,
        });

      expect(resumeRes.status).toBe(200);
      expect(resumeRes.body.timerState.status).toBe('running');
      expect(resumeRes.body.timerState.timeLimitSeconds).toBe(1020);
      expect(resumeRes.body.timerSummary.remainingSeconds).toBe(120);
    });
  });

  // =========================================================================
  // 4. Audit Log Retrieval & Stats Verification
  // =========================================================================
  describe('Audit Log Query & Aggregation across Recorded Events', () => {
    test('findAuditLogs and getAuditLogStats reflect recorded start, response, and completion events', async () => {
      installSqlMock(null);

      await request(app)
        .post('/api/mock-interviews/sessions/start')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          roleId: 'backend',
          roleTitle: 'Backend Developer',
          questions: sampleQuestions,
        });

      await request(app)
        .put('/api/mock-interviews/sessions/801/responses')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          responses: { 0: 'Idempotency keys with Redis.' },
          responseRecords: { 0: { captureAction: 'capture', timeSpentSeconds: 40 } },
          durationSeconds: 40,
        });

      await request(app)
        .post('/api/mock-interviews/sessions/801/complete')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({ durationSeconds: 120 });

      const queried = await findAuditLogs({
        module: 'MOCK_INTERVIEW_SERVICE',
        actorUserId: 101,
      });
      expect(queried.total).toBe(3);
      expect(queried.logs.map((l) => l.eventType)).toEqual([
        'MOCK_INTERVIEW_SESSION_COMPLETED',
        'MOCK_INTERVIEW_RESPONSE_SAVED',
        'MOCK_INTERVIEW_SESSION_STARTED',
      ]);

      const stats = await getAuditLogStats();
      expect(stats).toEqual({
        totalEvents: 3,
        activeModules: 1,
        totalFailures: 0,
        criticalEvents: 0,
      });
    });
  });
});
