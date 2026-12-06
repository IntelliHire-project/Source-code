process.env.JWT_SECRET = 'integration-test-secret-mock-interview-agent-session';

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

describe('Mock Interview AI Agent & Session API Integration Tests', () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  let candidateToken;
  let otherCandidateToken;
  let adminToken;
  let guestToken;

  const sampleSessionRow = (overrides = {}) => ({
    id: 501,
    session_code: '#INT-50101',
    user_id: 101,
    role_id: 'backend',
    role_title: 'Backend Developer',
    category: 'engineering',
    candidate_name: 'Alex Candidate',
    job_description: 'Senior Backend Developer with Node.js, PostgreSQL, and Redis experience.',
    jd_analysis: {
      detectedRole: 'Senior Backend Developer',
      seniorityLevel: 'Senior',
      technicalSkills: ['Node.js', 'PostgreSQL', 'Redis', 'REST APIs'],
      softSkills: ['Cross-Functional Collaboration'],
      responsibilities: ['Design scalable REST APIs'],
      experienceRequirements: ['4+ years backend engineering experience'],
    },
    interview_mode: 'text',
    persona: 'balanced',
    focus_type: 'balanced',
    difficulty: 'mixed',
    status: 'in_progress',
    questions: [
      {
        id: 1,
        number: 1,
        title: 'Question 1',
        topic: 'Node.js & REST APIs',
        category: 'Node.js & REST APIs',
        difficulty: 'Medium',
        duration: '5 min',
        jdReference: 'Skill: Node.js',
        description: 'How do you design idempotent REST APIs in Node.js?',
        question: 'How do you design idempotent REST APIs in Node.js?',
        hint: 'Cover idempotency keys, atomic Redis locks, and status codes.',
      },
      {
        id: 2,
        number: 2,
        title: 'Question 2',
        topic: 'PostgreSQL Optimization',
        category: 'PostgreSQL Optimization',
        difficulty: 'Hard',
        duration: '8 min',
        jdReference: 'Skill: PostgreSQL',
        description: 'How do you diagnose and fix slow PostgreSQL joins under high concurrency?',
        question: 'How do you diagnose and fix slow PostgreSQL joins under high concurrency?',
        hint: 'Use EXPLAIN ANALYZE, composite indexes, and connection pooling.',
      },
    ],
    responses: {},
    conversation_history: [
      {
        role: 'ai',
        questionIndex: 0,
        action: 'opening',
        text: 'Hi Alex Candidate, welcome to your Backend Developer mock interview.',
      },
    ],
    current_question_index: 0,
    follow_up_counts: {},
    question_evaluations: [],
    evaluation: null,
    overall_score: null,
    duration_seconds: 0,
    started_at: '2026-12-06T08:00:00.000Z',
    completed_at: null,
    created_at: '2026-12-06T08:00:00.000Z',
    updated_at: '2026-12-06T08:00:00.000Z',
    ...overrides,
  });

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
  // 1. Access Control & Input Validation
  // =========================================================================
  describe('Authorization and request validation', () => {
    test('rejects unauthorized role with 403 on session endpoints', async () => {
      const res = await request(app)
        .post('/api/mock-interviews/sessions/start')
        .set('Authorization', `Bearer ${guestToken}`)
        .send({ roleTitle: 'Backend Developer' });

      expect(res.status).toBe(403);
      expect(res.body.working).toBe(false);
    });

    test('validates start session, turn, progress update, and completion payloads', async () => {
      const missingContext = await request(app)
        .post('/mock-interviews/sessions/start')
        .send({});
      expect(missingContext.status).toBe(400);
      expect(missingContext.body.message).toContain('Provide a roleId, roleTitle, jdId, jobDescription, or questions list');

      const badMode = await request(app)
        .post('/mock-interviews/sessions/start')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({ roleTitle: 'Backend Developer', interviewMode: 'hologram' });
      expect(badMode.status).toBe(400);
      expect(badMode.body.message).toContain('Invalid interviewMode');

      const badPersona = await request(app)
        .post('/mock-interviews/sessions/start')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({ roleTitle: 'Backend Developer', persona: 'aggressive' });
      expect(badPersona.status).toBe(400);
      expect(badPersona.body.message).toContain('Invalid persona');

      const emptyTurn = await request(app)
        .post('/mock-interviews/sessions/501/respond')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({ answer: '   ' });
      expect(emptyTurn.status).toBe(400);
      expect(emptyTurn.body.message).toContain('Candidate answer is required');

      const emptyProgress = await request(app)
        .patch('/mock-interviews/sessions/501')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({});
      expect(emptyProgress.status).toBe(400);
      expect(emptyProgress.body.message).toContain('At least one session progress field');

      const badCompletion = await request(app)
        .post('/mock-interviews/sessions/501/complete')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({ responses: ['not-an-object'] });
      expect(badCompletion.status).toBe(400);
      expect(badCompletion.body.message).toContain('Responses must be a key-value map object');
    });

    test('enforces ownership checks (401 unauthenticated, 403 different user, 200 admin)', async () => {
      const row = sampleSessionRow({ user_id: 101 });

      db.query.mockResolvedValueOnce({ rows: [row] });
      const unauthRes = await request(app).get('/mock-interviews/sessions/501');
      expect(unauthRes.status).toBe(401);

      db.query.mockResolvedValueOnce({ rows: [row] });
      const otherRes = await request(app)
        .get('/mock-interviews/sessions/501')
        .set('Authorization', `Bearer ${otherCandidateToken}`);
      expect(otherRes.status).toBe(403);

      db.query.mockResolvedValueOnce({ rows: [row] });
      const adminRes = await request(app)
        .get('/mock-interviews/sessions/501')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminRes.status).toBe(200);
      expect(adminRes.body.session.sessionCode).toBe('#INT-50101');
    });
  });

  // =========================================================================
  // 2. Starting Sessions & Loading JD-Based Questions (Fallback + Gemini)
  // =========================================================================
  describe('POST /api/mock-interviews/sessions/start', () => {
    test('auto-generates JD-based questions via AI Agent, opens session, and persists in DB (fallback mode)', async () => {
      // 1. findJobRoleById -> backend role
      db.query.mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            role_id: 'backend',
            title: 'Backend Developer',
            description: 'System architecture and API design.',
            category: 'engineering',
            skills: '["Node.js", "PostgreSQL", "REST APIs"]',
          },
        ],
      });
      // 2. resolveRoleProfile inside generateQuestionsFromJobDescription
      db.query.mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            role_id: 'backend',
            title: 'Backend Developer',
            description: 'System architecture and API design.',
            category: 'engineering',
            skills: '["Node.js", "PostgreSQL", "REST APIs"]',
          },
        ],
      });
      // 3. INSERT INTO mock_interview_sessions
      db.query.mockImplementationOnce(async (_sql, values) => ({
        rows: [
          sampleSessionRow({
            session_code: values[0],
            role_title: values[3],
            persona: values[9],
            questions: JSON.parse(values[12]),
            conversation_history: JSON.parse(values[14]),
          }),
        ],
      }));

      const res = await request(app)
        .post('/api/mock-interviews/sessions/start')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          roleId: 'backend',
          roleTitle: 'Backend Developer',
          jobDescription:
            'Senior Backend Developer with 5+ years of Node.js, PostgreSQL, and Redis caching experience.',
          questionCount: 4,
          persona: 'strict',
        });

      expect(res.status).toBe(201);
      expect(res.body.working).toBe(true);
      expect(res.body.generationSource).toBe('fallback');
      expect(res.body.session.questions).toHaveLength(4);
      expect(res.body.session.questions.some((q) => /Node\.js|PostgreSQL|Redis/i.test(q.description))).toBe(true);
      expect(res.body.opening.interviewerMessage).toContain('Alex Candidate');
      expect(res.body.agentProfile).toMatchObject({
        roleTitle: 'Backend Developer',
        interviewMode: 'text',
        persona: expect.objectContaining({ id: 'strict' }),
      });
    });

    test('resolves candidate latest saved JD from DB when /sessions/start is called with empty body', async () => {
      // 1. findLatestJobDescription(101)
      db.query.mockResolvedValueOnce({
        rows: [
          {
            id: 77,
            user_id: 101,
            role_id: 'qa',
            title: 'QA Automation Engineer',
            job_description: 'QA Engineer automating E2E tests with Playwright and Jest in CI/CD.',
            skills: '["Playwright", "Jest", "CI/CD"]',
            analysis: {
              detectedRole: 'QA Automation Engineer',
              seniorityLevel: 'Mid-Level',
              technicalSkills: ['Playwright', 'Jest', 'CI/CD'],
              softSkills: ['Cross-Functional Collaboration'],
              responsibilities: ['Maintain Playwright E2E regression suites'],
              experienceRequirements: ['3+ years automated QA experience'],
            },
          },
        ],
      });
      // 2. resolveRoleProfile(qa) in startHandler
      db.query.mockResolvedValueOnce({ rows: [] });
      // 3. resolveRoleProfile(qa) in generateQuestionsFromJobDescription
      db.query.mockResolvedValueOnce({ rows: [] });
      // 4. INSERT INTO mock_interview_sessions
      db.query.mockImplementationOnce(async (_sql, values) => ({
        rows: [
          sampleSessionRow({
            session_code: values[0],
            role_id: values[2],
            role_title: values[3],
            category: values[4],
            questions: JSON.parse(values[12]),
            conversation_history: JSON.parse(values[14]),
          }),
        ],
      }));

      const res = await request(app)
        .post('/api/mock-interviews/sessions/start')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({});

      expect(res.status).toBe(201);
      expect(res.body.session.roleId).toBe('qa');
      expect(res.body.session.questions).toHaveLength(5);
      expect(res.body.session.questions.map((q) => q.description).join(' ')).toMatch(
        /Playwright|Jest|CI\/CD/i
      );
    });

    test('uses Gemini AI for JD analysis, agent-configured question generation, and voice-safe opening', async () => {
      process.env.GEMINI_API_KEY = 'test-gemini-key';

      // Role lookups + INSERT
      db.query.mockResolvedValueOnce({ rows: [] });
      db.query.mockResolvedValueOnce({ rows: [] });
      db.query.mockImplementationOnce(async (_sql, values) => ({
        rows: [
          sampleSessionRow({
            session_code: values[0],
            interview_mode: values[8],
            questions: JSON.parse(values[12]),
            conversation_history: JSON.parse(values[14]),
          }),
        ],
      }));

      // 1. JD analysis Gemini call
      mockGenerateContent.mockResolvedValueOnce({
        text: JSON.stringify({
          detectedRole: 'Senior Frontend Developer',
          seniorityLevel: 'Senior',
          yearsOfExperience: '4+ years',
          summary: 'Leads React and TypeScript UI architecture.',
          technicalSkills: ['React', 'TypeScript', 'Web Performance'],
          softSkills: ['Clear Technical Communication'],
          responsibilities: ['Architect modular React interfaces'],
          experienceRequirements: ['4+ years React experience'],
          focusAreas: [{ topic: 'React Architecture', priority: 'High', reason: 'Core craft' }],
          skillGapsToWatch: ['Rendering bottlenecks'],
          preparationTips: ['Review Core Web Vitals'],
          recommendedQuestions: [],
        }),
      });

      // 2. Agent-configured question generation Gemini call
      mockGenerateContent.mockResolvedValueOnce({
        text: JSON.stringify({
          questions: [
            {
              id: 1,
              number: 1,
              title: 'Question 1',
              topic: 'React Rendering',
              difficulty: 'Medium',
              duration: '5 min',
              roleAlignment: 'Frontend Developer',
              jdReference: 'Skill: React',
              description: 'How do you eliminate unnecessary React re-renders in large dashboards?',
              hint: 'Discuss profiling, memoization, and state colocation.',
            },
          ],
        }),
      });

      // 3. Agent session opening Gemini call (with markdown to test voice-mode stripping)
      mockGenerateContent.mockResolvedValueOnce({
        text: JSON.stringify({
          greeting: '**Welcome** `Alex`!',
          sessionBrief: '*Voice mode* session ready.',
          interviewerMessage: '**Hi Alex**, let us start: *How do you optimize React rendering?*',
        }),
      });

      const res = await request(app)
        .post('/api/mock-interviews/sessions/start')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          roleId: 'frontend',
          roleTitle: 'Frontend Developer',
          jobDescription: 'Senior Frontend Developer with 4+ years React and TypeScript.',
          interviewMode: 'voice',
          questionCount: 1,
        });

      expect(res.status).toBe(201);
      expect(res.body.generationSource).toBe('gemini');
      expect(res.body.session.interviewMode).toBe('voice');
      expect(res.body.opening.source).toBe('gemini');
      expect(res.body.opening.interviewerMessage).not.toMatch(/[*`#]/);

      // Verify question generation call received agent's systemInstruction
      const questionGenCall = mockGenerateContent.mock.calls[1][0];
      expect(questionGenCall.config.systemInstruction).toContain('Interview Mode: VOICE');
    });
  });

  // =========================================================================
  // 3. Session Listing, Progress Autosave & Reloading JD Questions
  // =========================================================================
  describe('Session retrieval, autosave, and JD question reload', () => {
    test('GET /sessions lists candidate sessions and PATCH /sessions/:id autosaves progress', async () => {
      const row = sampleSessionRow();
      db.query.mockResolvedValueOnce({ rows: [row] });

      const listRes = await request(app)
        .get('/api/mock-interviews/sessions?status=in_progress')
        .set('Authorization', `Bearer ${candidateToken}`);

      expect(listRes.status).toBe(200);
      expect(listRes.body.sessions).toHaveLength(1);
      expect(listRes.body.sessions[0].sessionCode).toBe('#INT-50101');

      // PATCH autosave: findInterviewSessionById -> UPDATE mock_interview_sessions
      db.query.mockResolvedValueOnce({ rows: [row] });
      db.query.mockResolvedValueOnce({
        rows: [
          sampleSessionRow({
            responses: { '0': 'We use Redis atomic locks for idempotency.' },
            current_question_index: 1,
            duration_seconds: 95,
            persona: 'strict',
          }),
        ],
      });

      const patchRes = await request(app)
        .patch('/api/mock-interviews/sessions/501')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          responses: { '0': 'We use Redis atomic locks for idempotency.' },
          currentQuestionIndex: 1,
          durationSeconds: 95,
          persona: 'strict',
        });

      expect(patchRes.status).toBe(200);
      expect(patchRes.body.session.currentQuestionIndex).toBe(1);
      expect(patchRes.body.session.durationSeconds).toBe(95);
      expect(patchRes.body.session.persona).toBe('strict');
    });

    test('POST /sessions/:id/load-jd-questions replaces session questions with fresh JD-based questions', async () => {
      const row = sampleSessionRow({
        responses: { '0': 'Old answer' },
        current_question_index: 1,
      });

      // 1. findInterviewSessionById
      db.query.mockResolvedValueOnce({ rows: [row] });
      // 2. resolveRoleProfile in loadJdQuestionsIntoSessionHandler
      db.query.mockResolvedValueOnce({ rows: [] });
      // 3. resolveRoleProfile in generateQuestionsFromJobDescription
      db.query.mockResolvedValueOnce({ rows: [] });
      // 4. findInterviewSessionById inside replaceSessionQuestions
      db.query.mockResolvedValueOnce({ rows: [row] });
      // 5. UPDATE mock_interview_sessions
      db.query.mockImplementationOnce(async (_sql, values) => ({
        rows: [
          sampleSessionRow({
            questions: JSON.parse(values[0]),
            responses: {},
            current_question_index: 0,
            follow_up_counts: {},
            conversation_history: JSON.parse(values[8]),
          }),
        ],
      }));

      const res = await request(app)
        .post('/api/mock-interviews/sessions/501/load-jd-questions')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          questionCount: 3,
          focusType: 'technical',
          difficulty: 'hard',
          variantSeed: 2,
        });

      expect(res.status).toBe(200);
      expect(res.body.working).toBe(true);
      expect(res.body.questions).toHaveLength(3);
      expect(res.body.questions.every((q) => q.difficulty === 'Hard')).toBe(true);
      expect(res.body.session.currentQuestionIndex).toBe(0);
      expect(res.body.opening.interviewerMessage).toContain('Alex Candidate');
    });
  });

  // =========================================================================
  // 4. AI Agent Turns, Hints, Completion & Abandonment
  // =========================================================================
  describe('AI Agent turns, hints, completion, and lifecycle', () => {
    test('POST /sessions/:id/respond processes brief follow-up turn and detailed advancing turn', async () => {
      const row = sampleSessionRow();

      // Brief answer -> follow_up
      db.query.mockResolvedValueOnce({ rows: [row] }); // controller lookup
      db.query.mockResolvedValueOnce({ rows: [row] }); // appendSessionTurn lookup
      db.query.mockResolvedValueOnce({ rows: [row] }); // updateInterviewSession lookup
      db.query.mockImplementationOnce(async (_sql, values) => ({
        rows: [
          sampleSessionRow({
            responses: JSON.parse(values[0]),
            current_question_index: values[1],
            conversation_history: JSON.parse(values[6]),
            follow_up_counts: JSON.parse(values[7]),
          }),
        ],
      }));

      const followUpRes = await request(app)
        .post('/api/mock-interviews/sessions/501/respond')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          questionIndex: 0,
          answer: 'We use POST requests.',
          durationSeconds: 30,
        });

      expect(followUpRes.status).toBe(200);
      expect(followUpRes.body.agentResponse.action).toBe('follow_up');
      expect(followUpRes.body.agentResponse.shouldAdvance).toBe(false);
      expect(followUpRes.body.session.followUpCounts['0']).toBe(1);
      expect(followUpRes.body.session.currentQuestionIndex).toBe(0);

      // Detailed answer -> next_question + answerEvaluation
      const updatedRow = sampleSessionRow({ follow_up_counts: { '0': 1 } });
      db.query.mockResolvedValueOnce({ rows: [updatedRow] }); // controller lookup
      db.query.mockResolvedValueOnce({ rows: [updatedRow] }); // appendSessionTurn lookup
      db.query.mockResolvedValueOnce({ rows: [updatedRow] }); // updateInterviewSession lookup
      db.query.mockImplementationOnce(async (_sql, values) => ({
        rows: [
          sampleSessionRow({
            responses: JSON.parse(values[0]),
            current_question_index: values[1],
            conversation_history: JSON.parse(values[6]),
            follow_up_counts: JSON.parse(values[7]),
            question_evaluations: JSON.parse(values[8]),
          }),
        ],
      }));

      const advanceRes = await request(app)
        .post('/api/mock-interviews/sessions/501/respond')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({
          questionIndex: 0,
          answer:
            'In my Node.js service, we required an Idempotency-Key header stored in Redis using atomic SET NX with a 24h TTL. The trade-off versus database locks was p95 latency under 20ms and zero duplicate charges.',
          durationSeconds: 90,
        });

      expect(advanceRes.status).toBe(200);
      expect(advanceRes.body.agentResponse.action).toBe('next_question');
      expect(advanceRes.body.agentResponse.shouldAdvance).toBe(true);
      expect(advanceRes.body.answerEvaluation).toBeTruthy();
      expect(advanceRes.body.answerEvaluation.score).toBeGreaterThan(60);
      expect(advanceRes.body.session.currentQuestionIndex).toBe(1);
      expect(advanceRes.body.session.questionEvaluations).toHaveLength(1);
    });

    test('POST /sessions/:id/hint returns AI Agent coaching hint', async () => {
      db.query.mockResolvedValueOnce({ rows: [sampleSessionRow()] });

      const res = await request(app)
        .post('/api/mock-interviews/sessions/501/hint')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({ questionIndex: 0, partialAnswer: 'Thinking about headers' });

      expect(res.status).toBe(200);
      expect(res.body.working).toBe(true);
      expect(res.body.hint).toContain('idempotency keys');
      expect(res.body.keyPoints).toHaveLength(3);
      expect(res.body.exampleStructure).toBeTruthy();
    });

    test('POST /sessions/:id/complete evaluates session with Gemini AI and persists report, and rejects turns afterwards', async () => {
      process.env.GEMINI_API_KEY = 'test-gemini-key';
      const row = sampleSessionRow({
        responses: {
          '0': 'Implemented idempotency keys in Redis with atomic locks.',
          '1': 'Used EXPLAIN ANALYZE and composite indexes in PostgreSQL.',
        },
      });

      mockGenerateContent.mockResolvedValueOnce({
        text: JSON.stringify({
          overallScore: 87,
          skillsDistribution: {
            technical: 90,
            communication: 85,
            leadership: 82,
            systemDesign: 89,
          },
          coreStrengths: ['Strong Node.js and Redis idempotency design'],
          areasForImprovement: ['Quantify PostgreSQL query latency gains'],
          feedbackSummary: 'Alex demonstrated strong senior backend architecture and diagnostic rigor.',
          improvementSuggestions: [
            { title: 'Add Latency Metrics', description: 'Include p95 timings.', priority: 'High' },
          ],
          estimatedScoreGain: 7,
          questionEvaluations: [
            { questionId: 1, topic: 'Node.js & REST APIs', score: 89, strengths: ['Redis locks'], areasToImprove: ['TTL edge cases'] },
            { questionId: 2, topic: 'PostgreSQL Optimization', score: 85, strengths: ['EXPLAIN ANALYZE'], areasToImprove: ['Pool sizing'] },
          ],
        }),
      });

      // 1. controller findInterviewSessionById
      db.query.mockResolvedValueOnce({ rows: [row] });
      // 2. completeInterviewSession findInterviewSessionById
      db.query.mockResolvedValueOnce({ rows: [row] });
      // 3. UPDATE mock_interview_sessions
      db.query.mockImplementationOnce(async (_sql, values) => ({
        rows: [
          sampleSessionRow({
            status: 'completed',
            responses: JSON.parse(values[0]),
            duration_seconds: values[1],
            evaluation: JSON.parse(values[2]),
            overall_score: values[3],
            question_evaluations: JSON.parse(values[4]),
            completed_at: '2026-12-06T08:15:00.000Z',
          }),
        ],
      }));

      const completeRes = await request(app)
        .post('/api/mock-interviews/sessions/501/complete')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({ durationSeconds: 420 });

      expect(completeRes.status).toBe(200);
      expect(completeRes.body.session.status).toBe('completed');
      expect(completeRes.body.session.overallScore).toBe(87);
      expect(completeRes.body.evaluation.skillsDistribution.systemDesign).toBe(89);
      expect(completeRes.body.evaluation.questionEvaluations).toHaveLength(2);

      // Subsequent turn on completed session is rejected with 400
      db.query.mockResolvedValueOnce({
        rows: [sampleSessionRow({ status: 'completed' })],
      });
      const blockedTurnRes = await request(app)
        .post('/api/mock-interviews/sessions/501/respond')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({ answer: 'One more point' });

      expect(blockedTurnRes.status).toBe(400);
      expect(blockedTurnRes.body.message).toContain("status 'completed'");
    });

    test('POST /sessions/:id/abandon marks session abandoned and DELETE /sessions/:id removes it', async () => {
      const row = sampleSessionRow();

      // Abandon: findInterviewSessionById -> updateInterviewSession lookup -> UPDATE
      db.query.mockResolvedValueOnce({ rows: [row] });
      db.query.mockResolvedValueOnce({ rows: [row] });
      db.query.mockResolvedValueOnce({
        rows: [sampleSessionRow({ status: 'abandoned', duration_seconds: 120 })],
      });

      const abandonRes = await request(app)
        .post('/api/mock-interviews/sessions/501/abandon')
        .set('Authorization', `Bearer ${candidateToken}`)
        .send({ durationSeconds: 120 });

      expect(abandonRes.status).toBe(200);
      expect(abandonRes.body.session.status).toBe('abandoned');

      // Delete: findInterviewSessionById -> DELETE
      db.query.mockResolvedValueOnce({ rows: [row] });
      db.query.mockResolvedValueOnce({ rowCount: 1 });

      const deleteRes = await request(app)
        .delete('/api/mock-interviews/sessions/501')
        .set('Authorization', `Bearer ${candidateToken}`);

      expect(deleteRes.status).toBe(200);
      expect(deleteRes.body.working).toBe(true);
    });
  });
});
