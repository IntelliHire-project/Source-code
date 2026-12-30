const { GoogleGenAI } = require('@google/genai');

jest.mock('@google/genai', () => {
  const mockGenerateContent = jest.fn();
  return {
    GoogleGenAI: jest.fn(() => ({
      models: {
        generateContent: mockGenerateContent,
      },
    })),
    __mockGenerateContent: mockGenerateContent,
  };
});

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
const { validateTranscribeAudio } = require('../../src/middlewares/mockInterviewValidation');
const { transcribeAudioHandler } = require('../../src/controllers/mockInterviewSessionController');
const {
  resolveGeminiAudioMimeType,
  transcribeInterviewAudio,
} = require('../../src/services/mockInterviewSpeechToTextService');
const { transcribeAudioWithGemini } = require('../../src/services/geminiService');

const createFakeWebmBuffer = (size = 32) => {
  const buf = Buffer.alloc(size, 0xaa);
  buf[0] = 0x1a;
  buf[1] = 0x45;
  buf[2] = 0xdf;
  buf[3] = 0xa3;
  return buf;
};

const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status: jest.fn(function status(code) {
      res.statusCode = code;
      return res;
    }),
    json: jest.fn(function json(payload) {
      res.body = payload;
      return res;
    }),
  };
  return res;
};

describe('Unit Testing – Transcription (Controller, Middleware, Speech-to-Text, Gemini)', () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.GEMINI_API_KEY = 'test-gemini-key';
  });

  afterAll(() => {
    if (originalGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    }
  });

  describe('geminiService.transcribeAudioWithGemini', () => {
    test('throws 400 when buffer is empty', async () => {
      await expect(
        transcribeAudioWithGemini({ buffer: Buffer.alloc(0), mimeType: 'audio/webm' })
      ).rejects.toMatchObject({ status: 400 });
    });

    test('sends inlineData audio and returns trimmed transcript', async () => {
      const { __mockGenerateContent } = require('@google/genai');
      __mockGenerateContent.mockResolvedValue({
        text: '  We used consistent hashing for cache sharding.  ',
      });

      const buf = createFakeWebmBuffer();
      const result = await transcribeAudioWithGemini({
        buffer: buf,
        mimeType: 'audio/webm',
        language: 'en',
        questionText: 'How did you scale your cache?',
        roleTitle: 'Senior Backend Engineer',
      });

      expect(__mockGenerateContent).toHaveBeenCalledWith(
        expect.objectContaining({
          contents: expect.arrayContaining([
            {
              inlineData: {
                mimeType: 'audio/webm',
                data: buf.toString('base64'),
              },
            },
            expect.objectContaining({ text: expect.stringContaining('Senior Backend Engineer') }),
          ]),
        })
      );
      expect(result).toEqual({
        transcript: 'We used consistent hashing for cache sharding.',
      });
    });

    test('throws 503 when GEMINI_API_KEY is missing in isolated module', async () => {
      delete process.env.GEMINI_API_KEY;
      jest.isolateModules(() => {
        const isolatedGemini = require('../../src/services/geminiService');
        expect(
          isolatedGemini.transcribeAudioWithGemini({
            buffer: createFakeWebmBuffer(),
            mimeType: 'audio/webm',
          })
        ).rejects.toMatchObject({ status: 503 });
      });
    });
  });

  describe('mockInterviewSpeechToTextService', () => {
    test('resolveGeminiAudioMimeType normalizes audio mime types', () => {
      expect(resolveGeminiAudioMimeType('video/webm;codecs=opus')).toBe('audio/webm');
      expect(resolveGeminiAudioMimeType('audio/x-wav')).toBe('audio/wav');
    });

    test('transcribeInterviewAudio delegates to audioTranscriptionService', async () => {
      const { __mockGenerateContent } = require('@google/genai');
      __mockGenerateContent.mockResolvedValue({
        text: 'Implemented idempotency keys on payment endpoints.',
      });

      const result = await transcribeInterviewAudio({
        buffer: createFakeWebmBuffer(),
        mimeType: 'audio/webm',
        language: 'en',
        durationMs: 3000,
      });

      expect(result.transcript).toBe('Implemented idempotency keys on payment endpoints.');
      expect(result.wordCount).toBe(6);
      expect(result.provider).toBe('gemini-stt');
    });
  });

  describe('validateTranscribeAudio middleware', () => {
    test('rejects when no audio file is uploaded and no session question target exists', () => {
      const req = { params: {}, body: {}, file: null };
      const res = createMockRes();
      const next = jest.fn();

      validateTranscribeAudio(req, res, next);

      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toMatch(/audio file/i);
    });

    test('allows missing req.file when session id and questionIndex are present', () => {
      const req = { params: { id: '50', questionIndex: '1' }, body: {}, file: null };
      const res = createMockRes();
      const next = jest.fn();

      validateTranscribeAudio(req, res, next);

      expect(next).toHaveBeenCalledTimes(1);
    });

    test('rejects negative questionIndex and overly long language codes', () => {
      const reqBadIndex = {
        params: {},
        body: { questionIndex: '-1' },
        file: { buffer: createFakeWebmBuffer() },
      };
      const res1 = createMockRes();
      const next1 = jest.fn();
      validateTranscribeAudio(reqBadIndex, res1, next1);
      expect(next1).not.toHaveBeenCalled();
      expect(res1.statusCode).toBe(400);

      const reqBadLang = {
        params: {},
        body: { language: 'a'.repeat(25) },
        file: { buffer: createFakeWebmBuffer() },
      };
      const res2 = createMockRes();
      const next2 = jest.fn();
      validateTranscribeAudio(reqBadLang, res2, next2);
      expect(next2).not.toHaveBeenCalled();
      expect(res2.statusCode).toBe(400);
    });
  });

  describe('transcribeAudioHandler controller', () => {
    test('transcribes standalone uploaded audio without session', async () => {
      const { __mockGenerateContent } = require('@google/genai');
      __mockGenerateContent.mockResolvedValue({
        text: 'Standalone speech-to-text response.',
      });

      const req = {
        params: {},
        body: { language: 'en' },
        file: { buffer: createFakeWebmBuffer(), mimetype: 'audio/webm' },
      };
      const res = createMockRes();

      await transcribeAudioHandler(req, res);

      expect(res.statusCode).toBe(200);
      expect(res.body.transcript).toBe('Standalone speech-to-text response.');
      expect(res.body.provider).toBe('gemini-stt');
    });

    test('transcribes session audio and saves response when saveToResponse is true', async () => {
      const { __mockGenerateContent } = require('@google/genai');
      __mockGenerateContent.mockResolvedValue({
        text: 'Used circuit breakers with exponential backoff.',
      });

      sessionModel.findInterviewSessionById.mockResolvedValue({
        id: 101,
        status: 'in_progress',
        roleTitle: 'Staff Engineer',
        questions: [{ description: 'How do you handle downstream timeouts?' }],
        responseRecords: {},
      });
      sessionModel.captureSessionResponse.mockResolvedValue({
        session: { id: 101, responseSummary: { answeredCount: 1 } },
        capturedRecord: { questionIndex: 0, inputMode: 'voice' },
        responseSummary: { answeredCount: 1 },
      });

      const req = {
        params: { id: '101', questionIndex: '0' },
        body: { saveToResponse: 'true', captureAction: 'draft' },
        file: { buffer: createFakeWebmBuffer(), mimetype: 'audio/webm' },
        user: { id: 7 },
      };
      const res = createMockRes();

      await transcribeAudioHandler(req, res);

      expect(sessionModel.assertSessionAccess).toHaveBeenCalled();
      expect(sessionModel.captureSessionResponse).toHaveBeenCalledWith(
        101,
        expect.objectContaining({
          questionIndex: 0,
          answerText: 'Used circuit breakers with exponential backoff.',
          inputMode: 'voice',
          captureAction: 'draft',
        }),
        req.user
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.capturedRecord).toEqual({ questionIndex: 0, inputMode: 'voice' });
    });

    test('returns 400 when session is not in_progress', async () => {
      sessionModel.findInterviewSessionById.mockResolvedValue({
        id: 102,
        status: 'completed',
        questions: [{ description: 'Q1' }],
      });

      const req = {
        params: { id: '102', questionIndex: '0' },
        body: {},
        file: { buffer: createFakeWebmBuffer(), mimetype: 'audio/webm' },
      };
      const res = createMockRes();

      await transcribeAudioHandler(req, res);

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toMatch(/completed/i);
    });

    test('returns 404 when no file is uploaded and no stored audio exists on question', async () => {
      sessionModel.findInterviewSessionById.mockResolvedValue({
        id: 103,
        status: 'in_progress',
        questions: [{ description: 'Q1' }],
        responseRecords: { 0: {} },
      });

      const req = {
        params: { id: '103', questionIndex: '0' },
        body: {},
        file: null,
      };
      const res = createMockRes();

      await transcribeAudioHandler(req, res);

      expect(res.statusCode).toBe(404);
      expect(res.body.message).toMatch(/no stored audio recording/i);
    });
  });
});
