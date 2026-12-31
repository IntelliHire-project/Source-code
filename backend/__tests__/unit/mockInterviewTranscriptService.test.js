jest.mock('../../src/models/mockInterviewSessionModel', () => ({
  createInterviewSession: jest.fn(),
  findAllInterviewSessions: jest.fn(),
  findInterviewSessionById: jest.fn(),
  updateInterviewSession: jest.fn(),
  replaceSessionQuestions: jest.fn(),
  appendSessionTurn: jest.fn(),
  captureSessionResponse: jest.fn(),
  saveInterviewResponses: jest.fn(),
  clearSessionQuestionResponse: jest.fn(),
  attachSessionQuestionAudio: jest.fn(),
  removeSessionQuestionAudio: jest.fn(),
  syncSessionTimer: jest.fn(),
  completeInterviewSession: jest.fn(),
  abandonInterviewSession: jest.fn(),
  deleteInterviewSession: jest.fn(),
  assertSessionAccess: jest.fn(),
}));

jest.mock('../../src/models/auditLogModel', () => ({
  recordAuditEvent: jest.fn().mockResolvedValue({ eventId: 'audit-1' }),
}));

const sessionModel = require('../../src/models/mockInterviewSessionModel');
const { validateProcessTranscript } = require('../../src/middlewares/mockInterviewValidation');
const { processTranscriptHandler } = require('../../src/controllers/mockInterviewSessionController');
const {
  normalizeTranscriptText,
  analyzeFillerWords,
  segmentTranscriptSentences,
  classifySpeakingPace,
  extractMatchedKeywords,
  processTranscript,
} = require('../../src/services/mockInterviewTranscriptService');

const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status: jest.fn(function status(code) {
      this.statusCode = code;
      return this;
    }),
    json: jest.fn(function json(payload) {
      this.body = payload;
      return this;
    }),
  };
  return res;
};

describe('mockInterviewTranscriptService', () => {
  test('normalizeTranscriptText strips speaker labels, timestamps, fences, and normalizes punctuation', () => {
    const raw = '```text\n[00:05] Candidate: um, we scaled the redis cache , and latency dropped.it worked well.\n```';
    const cleaned = normalizeTranscriptText(raw, { removeFillers: true });
    expect(cleaned).toBe('We scaled the redis cache, and latency dropped. It worked well.');
  });

  test('analyzeFillerWords counts common spoken fillers and computes rate', () => {
    const stats = analyzeFillerWords('Um, I basically used Redis, you know, like for caching.');
    expect(stats.fillerCount).toBe(4);
    expect(stats.fillerRatePercent).toBeGreaterThan(0);
    expect(stats.topFillers.length).toBeGreaterThan(0);
  });

  test('segmentTranscriptSentences splits sentences and computes average words per sentence', () => {
    const seg = segmentTranscriptSentences('First we profiled the DB. Then we added an index.');
    expect(seg.sentenceCount).toBe(2);
    expect(seg.sentences).toEqual([
      'First we profiled the DB.',
      'Then we added an index.',
    ]);
    expect(seg.averageWordsPerSentence).toBe(5);
  });

  test('classifySpeakingPace classifies slow, conversational, fast, and unknown WPM', () => {
    expect(classifySpeakingPace(null)).toBe('unknown');
    expect(classifySpeakingPace(85)).toBe('slow');
    expect(classifySpeakingPace(130)).toBe('conversational');
    expect(classifySpeakingPace(185)).toBe('fast');
  });

  test('extractMatchedKeywords finds question and role keywords in transcript', () => {
    const result = extractMatchedKeywords(
      'We used Redis and a token bucket rate limiter for our microservices.',
      {
        questionText: 'Design a rate limiter using Redis.',
        roleTitle: 'Backend Engineer',
        keywords: ['microservices', 'kafka'],
      }
    );
    expect(result.matchedKeywords).toEqual(expect.arrayContaining(['redis', 'rate', 'limiter', 'microservices']));
    expect(result.keywordMatchCount).toBeGreaterThanOrEqual(4);
  });

  test('processTranscript produces full diagnostics, clarityScore, and coaching warnings', () => {
    const processed = processTranscript({
      rawText: 'Um, uh, I like basically used Redis.',
      durationMs: 2000,
      questionText: 'Design a rate limiter with Redis',
      roleTitle: 'Backend Engineer',
      removeFillers: false,
    });

    expect(processed.processedTranscript).toBe('Um, uh, I like basically used Redis.');
    expect(processed.wordCount).toBe(7);
    expect(processed.fillerCount).toBe(4);
    expect(processed.estimatedWpm).toBe(210);
    expect(processed.paceLabel).toBe('fast');
    expect(processed.clarityScore).toBeGreaterThan(0);
    expect(processed.warnings.length).toBeGreaterThanOrEqual(2);
  });
});

describe('validateProcessTranscript & processTranscriptHandler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('validateProcessTranscript rejects missing standalone transcript and invalid durationMs', () => {
    const res1 = createMockRes();
    const next1 = jest.fn();
    validateProcessTranscript({ body: {}, params: {} }, res1, next1);
    expect(res1.statusCode).toBe(400);
    expect(next1).not.toHaveBeenCalled();

    const res2 = createMockRes();
    const next2 = jest.fn();
    validateProcessTranscript(
      { body: { transcript: 'hello', durationMs: -10 }, params: {} },
      res2,
      next2
    );
    expect(res2.statusCode).toBe(400);
    expect(next2).not.toHaveBeenCalled();
  });

  test('processTranscriptHandler processes standalone transcript', async () => {
    const req = {
      params: {},
      body: {
        transcript: 'Candidate: um, we designed a distributed rate limiter using Redis and Lua scripts.',
        durationMs: 6000,
        removeFillers: true,
        questionText: 'Design a distributed rate limiter.',
      },
    };
    const res = createMockRes();

    await processTranscriptHandler(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.working).toBe(true);
    expect(res.body.transcript).toBe(
      'We designed a distributed rate limiter using Redis and Lua scripts.'
    );
    expect(res.body.transcriptAnalysis).toBeDefined();
    expect(res.body.transcriptAnalysis.paceLabel).toBe('conversational');
  });

  test('processTranscriptHandler loads session response and saves processed transcript when saveToResponse is true', async () => {
    sessionModel.findInterviewSessionById.mockResolvedValue({
      id: 42,
      roleTitle: 'Backend Engineer',
      questions: [{ description: 'Explain caching strategies.' }],
      responses: { 0: 'Um, we used write-through caching with Redis.' },
      responseRecords: {
        0: {
          answerText: 'Um, we used write-through caching with Redis.',
          audio: { durationMs: 4000 },
        },
      },
      jdAnalysis: { technicalSkills: ['Redis', 'Caching'] },
    });
    sessionModel.captureSessionResponse.mockResolvedValue({
      session: { id: 42 },
      capturedRecord: { answerText: 'We used write-through caching with Redis.' },
    });

    const req = {
      params: { id: '42', questionIndex: '0' },
      body: { removeFillers: true, saveToResponse: true },
      user: { id: 7, role: 'candidate' },
    };
    const res = createMockRes();

    await processTranscriptHandler(req, res);

    expect(sessionModel.captureSessionResponse).toHaveBeenCalledWith(
      42,
      expect.objectContaining({
        questionIndex: 0,
        answerText: 'We used write-through caching with Redis.',
        inputMode: 'voice',
      }),
      req.user
    );
    expect(res.statusCode).toBe(200);
    expect(res.body.transcript).toBe('We used write-through caching with Redis.');
    expect(res.body.capturedRecord).toBeDefined();
  });
});
