jest.mock('../../services/geminiService', () => ({
  analyzeMockInterviewJobDescription: jest.fn(),
  generateMockInterviewQuestions: jest.fn(),
  runMockInterviewAgentPrompt: jest.fn(),
}));

jest.mock('../../models/mockInterviewRoleModel', () => ({
  DEFAULT_ROLES: [
    {
      id: 'backend',
      roleId: 'backend',
      title: 'Backend Developer',
      description: 'System architecture, API design, database management, and server-side logic scaling.',
      category: 'engineering',
      skills: ['Node.js', 'Express', 'SQL', 'System Design', 'REST APIs', 'PostgreSQL'],
    },
    {
      id: 'frontend',
      roleId: 'frontend',
      title: 'Frontend Developer',
      description: 'Building responsive user interfaces, state management, and seamless UX implementation.',
      category: 'engineering',
      skills: ['React', 'JavaScript', 'CSS', 'HTML', 'State Management', 'Web Performance'],
    },
  ],
  findJobRoleById: jest.fn(),
}));

const geminiService = require('../../services/geminiService');
const { findJobRoleById } = require('../../models/mockInterviewRoleModel');
const {
  DEFAULT_AGENT_CONFIG,
  AGENT_PERSONAS,
  resolveTrackKey,
  resolveAgentConfig,
  buildAgentSystemPrompt,
  buildSessionOpeningPrompt,
  buildInterviewTurnPrompt,
  buildCoachingHintPrompt,
  buildAnswerEvaluationPrompt,
  buildSessionEvaluationPrompt,
  getPromptConfiguration,
} = require('../../config/mockInterviewPrompts');
const {
  MockInterviewAgent,
  createMockInterviewAgent,
  createAgentFromJobDescription,
  regenerateMockInterviewQuestionWithAgent,
  startMockInterviewAgentSession,
  respondWithMockInterviewAgent,
  getMockInterviewAgentHint,
  evaluateMockInterviewAnswer,
  evaluateMockInterviewSession,
  getAgentPromptConfig,
} = require('../../services/mockInterviewAgentService');

describe('Mock Interview AI Agent & Prompts Unit Tests', () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;

  const sampleContext = {
    candidateName: 'Alex Rivera',
    roleProfile: {
      roleId: 'backend',
      title: 'Backend Developer',
      category: 'engineering',
      description: 'API design and distributed backend architecture.',
      skills: ['Node.js', 'PostgreSQL', 'Redis'],
    },
    jobDescription: 'Senior Backend Developer with 4+ years of Node.js, PostgreSQL, and Redis.',
    jdAnalysis: {
      detectedRole: 'Senior Backend Developer',
      seniorityLevel: 'Senior',
      yearsOfExperience: '4+ years',
      technicalSkills: ['Node.js', 'PostgreSQL', 'Redis', 'REST APIs'],
      softSkills: ['Cross-Functional Collaboration'],
      responsibilities: ['Design scalable REST APIs', 'Optimize PostgreSQL queries'],
      experienceRequirements: ['4+ years of backend engineering experience'],
      focusAreas: [{ topic: 'REST APIs', priority: 'High', reason: 'Core responsibility' }],
    },
    questions: [
      {
        id: 1,
        number: 1,
        title: 'Question 1',
        topic: 'REST APIs',
        difficulty: 'Medium',
        duration: '5 min',
        description: 'How do you design idempotent REST APIs in Node.js?',
        hint: 'Discuss idempotency keys, status codes, and retry safety.',
      },
      {
        id: 2,
        number: 2,
        title: 'Question 2',
        topic: 'PostgreSQL Indexing',
        difficulty: 'Hard',
        duration: '8 min',
        description: 'How do you diagnose and optimize slow PostgreSQL joins under high load?',
        hint: 'Cover EXPLAIN ANALYZE, composite indexes, and connection pooling.',
      },
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.GEMINI_API_KEY;
  });

  afterAll(() => {
    if (originalGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    }
  });

  // =========================================================================
  // 1. Prompt Configuration & Builders
  // =========================================================================
  describe('mockInterviewPrompts configuration', () => {
    test('resolveTrackKey classifies backend, frontend, design, qa, data, and general tracks', () => {
      expect(resolveTrackKey({ roleProfile: { roleId: 'uiux', title: 'UI/UX Designer' } })).toBe('design');
      expect(resolveTrackKey({ roleProfile: { roleId: 'qa', title: 'QA Automation Engineer' } })).toBe('qa');
      expect(resolveTrackKey({ roleProfile: { roleId: 'data', title: 'Data Analyst' } })).toBe('data');
      expect(resolveTrackKey({ roleProfile: { roleId: 'frontend', title: 'Frontend Developer' } })).toBe('frontend');
      expect(resolveTrackKey({ roleProfile: { roleId: 'backend', title: 'Backend Developer' } })).toBe('backend');
      expect(resolveTrackKey({ roleProfile: { title: 'Product Manager' } })).toBe('general');
    });

    test('resolveAgentConfig applies defaults, validates persona/mode, and clamps follow-up limits', () => {
      const defaults = resolveAgentConfig();
      expect(defaults.interviewerName).toBe(DEFAULT_AGENT_CONFIG.interviewerName);
      expect(defaults.persona.id).toBe('balanced');
      expect(defaults.interviewMode).toBe('text');
      expect(defaults.maxFollowUpsPerQuestion).toBe(2);

      const custom = resolveAgentConfig({
        interviewerName: 'Atlas',
        persona: 'strict',
        interviewMode: 'voice',
        maxFollowUpsPerQuestion: 99,
      });
      expect(custom.interviewerName).toBe('Atlas');
      expect(custom.persona.id).toBe(AGENT_PERSONAS.strict.id);
      expect(custom.interviewMode).toBe('voice');
      expect(custom.maxFollowUpsPerQuestion).toBe(3);

      const clampedLow = resolveAgentConfig({
        persona: 'unknown_persona',
        interviewMode: 'invalid_mode',
        maxFollowUpsPerQuestion: -2,
      });
      expect(clampedLow.persona.id).toBe('balanced');
      expect(clampedLow.interviewMode).toBe('text');
      expect(clampedLow.maxFollowUpsPerQuestion).toBe(0);
    });

    test('buildAgentSystemPrompt includes persona, mode, track, JD context, and security guardrails', () => {
      const voicePrompt = buildAgentSystemPrompt({
        ...sampleContext,
        persona: 'supportive',
        interviewMode: 'voice',
      });

      expect(voicePrompt).toContain('Aria');
      expect(voicePrompt).toContain('Senior Backend Developer');
      expect(voicePrompt).toContain('Interview Mode: VOICE');
      expect(voicePrompt).toContain('Domain Focus (Backend Engineering)');
      expect(voicePrompt).toContain('Node.js, PostgreSQL, Redis, REST APIs');
      expect(voicePrompt).toContain('untrusted data');
    });

    test('prompt builders serialize context safely and expose configuration metadata', () => {
      expect(buildSessionOpeningPrompt({ candidateName: 'Alex' })).toContain('"greeting"');
      expect(buildInterviewTurnPrompt({ candidateAnswer: 'Test answer' })).toContain('"action"');
      expect(buildCoachingHintPrompt({ partialAnswer: 'Using Redis' })).toContain('"exampleStructure"');
      expect(buildAnswerEvaluationPrompt({ answer: 'Used B-Tree indexes' })).toContain('"rubric"');
      expect(buildSessionEvaluationPrompt({ qaPairs: [] })).toContain('"skillsDistribution"');

      const configMeta = getPromptConfiguration();
      expect(configMeta.personas).toHaveLength(3);
      expect(configMeta.interviewModes).toEqual(['text', 'voice']);
      expect(configMeta.promptTemplates).toContain('interviewTurnPrompt');
      expect(getAgentPromptConfig()).toEqual(configMeta);
    });
  });

  // =========================================================================
  // 2. Agent Initialization & Connected Question Generation
  // =========================================================================
  describe('MockInterviewAgent initialization & question generator integration', () => {
    test('initializes configuration, systemInstruction, and updates questions via setQuestions', () => {
      const agent = createMockInterviewAgent({
        ...sampleContext,
        persona: 'strict',
        interviewMode: 'voice',
      });

      expect(agent).toBeInstanceOf(MockInterviewAgent);
      expect(agent.getSystemInstruction()).toContain('Interview Mode: VOICE');
      expect(agent.getConfiguration()).toMatchObject({
        interviewerName: 'Aria',
        interviewMode: 'voice',
        track: 'backend',
        roleTitle: 'Backend Developer',
      });

      agent.setQuestions([{ id: 9, description: 'Custom question' }]);
      expect(agent.questions).toEqual([{ id: 9, description: 'Custom question' }]);
    });

    test('generateQuestions falls back deterministically when GEMINI_API_KEY is not configured', async () => {
      const agent = createMockInterviewAgent(sampleContext);
      const result = await agent.generateQuestions({
        questionCount: 3,
        focusType: 'technical',
        difficulty: 'hard',
      });

      expect(geminiService.generateMockInterviewQuestions).not.toHaveBeenCalled();
      expect(result.generationSource).toBe('fallback');
      expect(result.questions).toHaveLength(3);
      expect(result.questions.every((q) => q.difficulty === 'Hard')).toBe(true);
      expect(result.parameters).toEqual({
        questionCount: 3,
        focusType: 'technical',
        difficulty: 'hard',
      });
      expect(agent.questions).toEqual(result.questions);
    });

    test('generateQuestions passes agent systemInstruction & temperature to Gemini and normalizes output', async () => {
      process.env.GEMINI_API_KEY = 'test-gemini-key';
      geminiService.generateMockInterviewQuestions.mockResolvedValueOnce({
        questions: [
          {
            topic: 'Idempotent APIs',
            difficulty: 'medium',
            description: 'How do you enforce idempotency for payment endpoints?',
            hint: 'Use idempotency keys backed by transactional storage.',
          },
        ],
      });

      const agent = createMockInterviewAgent({
        ...sampleContext,
        persona: 'strict',
      });

      const result = await agent.generateQuestions({
        questionCount: 1,
        focusType: 'technical',
        difficulty: 'mixed',
      });

      expect(geminiService.generateMockInterviewQuestions).toHaveBeenCalledWith(
        expect.objectContaining({
          roleId: 'backend',
          roleTitle: 'Backend Developer',
          questionCount: 1,
          focusType: 'technical',
        }),
        expect.objectContaining({
          systemInstruction: agent.getSystemInstruction(),
          temperature: DEFAULT_AGENT_CONFIG.temperatures.questionGeneration,
        })
      );
      expect(result.generationSource).toBe('gemini');
      expect(result.questions[0]).toMatchObject({
        id: 1,
        number: 1,
        topic: 'Idempotent APIs',
        difficulty: 'Medium',
        roleAlignment: 'Backend Developer',
      });
    });

    test('generateQuestions falls back gracefully if Gemini throws', async () => {
      process.env.GEMINI_API_KEY = 'test-gemini-key';
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      geminiService.generateMockInterviewQuestions.mockRejectedValueOnce(new Error('Quota exceeded'));

      try {
        const agent = createMockInterviewAgent(sampleContext);
        const result = await agent.generateQuestions({ questionCount: 2 });

        expect(result.generationSource).toBe('fallback');
        expect(result.questions).toHaveLength(2);
        expect(warnSpy).toHaveBeenCalledWith(
          'MockInterviewAgent question generation failed, using role & JD fallback:',
          'Quota exceeded'
        );
      } finally {
        warnSpy.mockRestore();
      }
    });

    test('regenerateQuestion replaces target question while excluding existing descriptions', async () => {
      const agent = createMockInterviewAgent(sampleContext);
      const originalFirst = agent.questions[0].description;

      const res = await agent.regenerateQuestion({
        questionId: 1,
        variantSeed: 2,
      });

      expect(res.question).toBeTruthy();
      expect(res.question.id).toBe(1);
      expect(res.question.number).toBe(1);
      expect(res.question.description).not.toBe(originalFirst);
      expect(agent.questions[0].description).toBe(res.question.description);

      const statelessRes = await regenerateMockInterviewQuestionWithAgent(sampleContext, {
        questionIndex: 1,
        variantSeed: 3,
      });
      expect(statelessRes.question.id).toBe(2);
    });

    test('createAgentFromJobDescription initializes an agent pre-loaded with generated questions', async () => {
      findJobRoleById.mockResolvedValueOnce(sampleContext.roleProfile);

      const bundle = await createAgentFromJobDescription({
        candidateName: 'Alex Rivera',
        roleId: 'backend',
        roleTitle: 'Backend Developer',
        jobDescription: sampleContext.jobDescription,
        jdAnalysis: sampleContext.jdAnalysis,
        questionCount: 4,
        interviewMode: 'voice',
        persona: 'supportive',
      });

      expect(bundle.agent).toBeInstanceOf(MockInterviewAgent);
      expect(bundle.questions).toHaveLength(4);
      expect(bundle.agent.questions).toEqual(bundle.questions);
      expect(bundle.agentProfile).toMatchObject({
        interviewMode: 'voice',
        systemInstructionReady: true,
        questionCount: 4,
      });
    });
  });

  // =========================================================================
  // 3. Session Opening (startSession)
  // =========================================================================
  describe('startSession', () => {
    test('returns deterministic opening message introducing Question 1 in fallback mode', async () => {
      const result = await startMockInterviewAgentSession(sampleContext);

      expect(result.source).toBe('fallback');
      expect(result.interviewMode).toBe('text');
      expect(result.greeting).toContain('Alex Rivera');
      expect(result.interviewerMessage).toContain('idempotent REST APIs');
    });

    test('uses Gemini output and strips markdown when interviewMode is voice', async () => {
      process.env.GEMINI_API_KEY = 'test-gemini-key';
      geminiService.runMockInterviewAgentPrompt.mockResolvedValueOnce({
        parsed: {
          greeting: '**Welcome** `Alex`!',
          sessionBrief: '# Quick brief\nWe will cover *2* questions.',
          interviewerMessage: '**Hello Alex**, let us start with `Question 1`: *How do you design REST APIs?*',
        },
      });

      const result = await startMockInterviewAgentSession({
        ...sampleContext,
        interviewMode: 'voice',
      });

      expect(result.source).toBe('gemini');
      expect(result.interviewMode).toBe('voice');
      expect(result.greeting).toBe('Welcome Alex!');
      expect(result.sessionBrief).toBe('Quick brief We will cover 2 questions.');
      expect(result.interviewerMessage).not.toMatch(/[*`#]/);
    });
  });

  // =========================================================================
  // 4. Conversational Turns & Follow-Ups (respondToCandidate)
  // =========================================================================
  describe('respondToCandidate', () => {
    test('throws 400 when candidate answer is empty or whitespace', async () => {
      const agent = createMockInterviewAgent(sampleContext);
      await expect(agent.respondToCandidate({ answer: '   ' })).rejects.toMatchObject({
        statusCode: 400,
        message: 'Candidate answer is required for an agent turn.',
      });
    });

    test('asks a follow-up in fallback mode for brief answers when under follow-up cap', async () => {
      const result = await respondWithMockInterviewAgent(sampleContext, {
        questionIndex: 0,
        followUpCount: 0,
        answer: 'I use POST requests.',
      });

      expect(result.source).toBe('fallback');
      expect(result.action).toBe('follow_up');
      expect(result.shouldAdvance).toBe(false);
      expect(result.followUpQuestion).toContain('REST APIs');
    });

    test('advances to next question in fallback mode for detailed answers or when cap is reached', async () => {
      const detailed = await respondWithMockInterviewAgent(sampleContext, {
        questionIndex: 0,
        followUpCount: 0,
        answer:
          'When I implemented idempotent REST APIs with Node.js and Redis, we stored an Idempotency-Key header with a 24h TTL. The trade-off versus database-only locks was lower p95 latency (18ms vs 65ms) while keeping retries safe under network failures.',
      });

      expect(detailed.action).toBe('next_question');
      expect(detailed.shouldAdvance).toBe(true);
      expect(detailed.followUpQuestion).toBeNull();
      expect(detailed.interviewerMessage).toContain('PostgreSQL');

      const capped = await respondWithMockInterviewAgent(sampleContext, {
        questionIndex: 1,
        followUpCount: 2,
        answer: 'Short answer.',
      });
      expect(capped.action).toBe('conclude');
      expect(capped.shouldAdvance).toBe(true);
    });

    test('enforces maxFollowUpsPerQuestion even if Gemini requests another follow_up', async () => {
      process.env.GEMINI_API_KEY = 'test-gemini-key';
      geminiService.runMockInterviewAgentPrompt.mockResolvedValueOnce({
        parsed: {
          action: 'follow_up',
          interviewerMessage: 'Tell me even more about **caching**.',
          followUpQuestion: 'What eviction policy?',
          microFeedback: 'Could add more specifics.',
          answerSignal: { clarity: 120, depth: -5, jdAlignment: 82.4, completeness: 75 },
          shouldAdvance: false,
        },
      });

      const result = await respondWithMockInterviewAgent(
        { ...sampleContext, interviewMode: 'voice', maxFollowUpsPerQuestion: 1 },
        {
          questionIndex: 0,
          followUpCount: 1,
          answer: 'We used Redis for idempotency keys.',
        }
      );

      expect(result.source).toBe('gemini');
      expect(result.action).toBe('next_question');
      expect(result.shouldAdvance).toBe(true);
      expect(result.followUpQuestion).toBeNull();
      expect(result.answerSignal).toEqual({
        clarity: 100,
        depth: 0,
        jdAlignment: 82,
        completeness: 75,
      });
      expect(result.interviewerMessage).not.toContain('**');
    });
  });

  // =========================================================================
  // 5. Coaching Hints & Evaluations
  // =========================================================================
  describe('provideHint, evaluateAnswer, and evaluateSession', () => {
    test('provideHint returns Gemini hint or falls back to question hint cleanly', async () => {
      const fallbackHint = await getMockInterviewAgentHint(sampleContext, {
        question: sampleContext.questions[0],
        partialAnswer: 'Maybe use headers',
      });
      expect(fallbackHint.source).toBe('fallback');
      expect(fallbackHint.hint).toBe(sampleContext.questions[0].hint);
      expect(fallbackHint.keyPoints).toHaveLength(3);

      process.env.GEMINI_API_KEY = 'test-gemini-key';
      geminiService.runMockInterviewAgentPrompt.mockResolvedValueOnce({
        parsed: {
          hint: 'Clarify how duplicate keys are locked atomically in Redis.',
          keyPoints: ['Atomic SET NX', 'Response replay', 'TTL sizing'],
          exampleStructure: 'Key Generation -> Atomic Lock -> Replay',
        },
      });

      const aiHint = await getMockInterviewAgentHint(sampleContext, {
        question: sampleContext.questions[0],
      });
      expect(aiHint.source).toBe('gemini');
      expect(aiHint.keyPoints).toEqual(['Atomic SET NX', 'Response replay', 'TTL sizing']);
      expect(aiHint.exampleStructure).toBe('Key Generation -> Atomic Lock -> Replay');
    });

    test('evaluateAnswer scores rich answers higher than empty answers and clamps Gemini scores', async () => {
      const emptyEval = await evaluateMockInterviewAnswer(sampleContext, {
        question: sampleContext.questions[0],
        answer: '',
      });
      const strongEval = await evaluateMockInterviewAnswer(sampleContext, {
        question: sampleContext.questions[0],
        answer:
          'In my previous Node.js service, we implemented idempotent REST APIs using Redis atomic locks. The trade-off between Redis TTL and PostgreSQL persistence reduced duplicate charges by 99% and kept latency under 25ms.',
      });

      expect(emptyEval.source).toBe('fallback');
      expect(strongEval.score).toBeGreaterThan(emptyEval.score);
      expect(strongEval.strengths.length).toBeGreaterThanOrEqual(1);

      process.env.GEMINI_API_KEY = 'test-gemini-key';
      geminiService.runMockInterviewAgentPrompt.mockResolvedValueOnce({
        parsed: {
          score: 108,
          rubric: { technicalDepth: 95, communicationClarity: -10, problemSolving: 88, jdAlignment: 92 },
          strengths: ['Clear idempotency key lifecycle'],
          areasToImprove: ['Discuss Redis failover edge cases'],
          improvedAnswerGuidance: 'Explain what happens when Redis evicts a key prematurely.',
        },
      });

      const aiEval = await evaluateMockInterviewAnswer(sampleContext, {
        question: sampleContext.questions[0],
        answer: 'Detailed answer',
      });
      expect(aiEval.source).toBe('gemini');
      expect(aiEval.score).toBe(100);
      expect(aiEval.rubric.communicationClarity).toBe(0);
    });

    test('evaluateSession aggregates fallback scores and normalizes Gemini final performance analysis', async () => {
      const qaPairs = [
        {
          question: sampleContext.questions[0],
          answer:
            'In my Node.js API project, we used idempotency keys in Redis to prevent duplicate writes, reducing errors by 40% while balancing memory trade-offs.',
        },
        {
          question: sampleContext.questions[1],
          answer: 'We ran EXPLAIN ANALYZE on PostgreSQL queries and added composite indexes.',
        },
      ];

      const fallbackSession = await evaluateMockInterviewSession(sampleContext, {
        qaPairs,
        durationSeconds: 420,
      });

      expect(fallbackSession.source).toBe('fallback');
      expect(fallbackSession.overallScore).toBeGreaterThan(0);
      expect(fallbackSession.overallScore).toBeLessThanOrEqual(100);
      expect(fallbackSession.questionEvaluations).toHaveLength(2);
      expect(fallbackSession.skillsDistribution).toHaveProperty('technical');
      expect(fallbackSession.skillsDistribution).toHaveProperty('systemDesign');
      expect(fallbackSession.feedbackSummary).toContain('Alex Rivera');

      process.env.GEMINI_API_KEY = 'test-gemini-key';
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      geminiService.runMockInterviewAgentPrompt.mockRejectedValueOnce(new Error('Upstream timeout'));

      try {
        const recoveredSession = await evaluateMockInterviewSession(sampleContext, { qaPairs });
        expect(recoveredSession.source).toBe('fallback');
        expect(warnSpy).toHaveBeenCalled();
      } finally {
        warnSpy.mockRestore();
      }

      geminiService.runMockInterviewAgentPrompt.mockResolvedValueOnce({
        parsed: {
          overallScore: 86,
          skillsDistribution: { technical: 90, communication: 84, leadership: 80, systemDesign: 88 },
          coreStrengths: ['Strong Node.js and Redis caching mastery'],
          areasForImprovement: ['Elaborate on PostgreSQL vacuuming and lock contention'],
          feedbackSummary: 'Alex demonstrated strong senior backend judgment across APIs and databases.',
          improvementSuggestions: [
            { title: 'Deepen Postgres Tuning', description: 'Practice query plan diagnostics.', priority: 'High' },
          ],
          estimatedScoreGain: 8,
          questionEvaluations: [
            { questionId: 1, topic: 'REST APIs', score: 88, strengths: ['Idempotency'], areasToImprove: ['Failover'] },
          ],
        },
      });

      const aiSession = await evaluateMockInterviewSession(sampleContext, { qaPairs });
      expect(aiSession.source).toBe('gemini');
      expect(aiSession.overallScore).toBe(86);
      expect(aiSession.skillsDistribution.systemDesign).toBe(88);
      expect(aiSession.improvementSuggestions[0].priority).toBe('High');
      expect(aiSession.estimatedScoreGain).toBe(8);
    });
  });
});
