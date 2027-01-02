jest.mock('../../src/services/geminiService', () => ({
  synthesizeSpeechWithGemini: jest.fn(),
}));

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

const { synthesizeSpeechWithGemini } = require('../../src/services/geminiService');
const sessionModel = require('../../src/models/mockInterviewSessionModel');
const { validateTextToSpeech } = require('../../src/middlewares/mockInterviewValidation');
const { synthesizeSpeechHandler } = require('../../src/controllers/mockInterviewSessionController');
const {
  prepareTextForSpeech,
  splitTextIntoSpeechChunks,
  resolveSpeechVoice,
  parsePcmSampleRate,
  wrapPcmAsWav,
  ensurePlayableAudioBuffer,
  concatenateWavBuffers,
  estimateAudioDurationMs,
  clearSpeechCache,
  generateSpeech,
} = require('../../src/services/speechGenerationService');
const {
  synthesizeInterviewSpeech,
} = require('../../src/services/mockInterviewTextToSpeechService');

const createMockRes = () => {
  const headers = {};
  const res = {
    statusCode: 200,
    body: null,
    headers,
    setHeader: jest.fn((key, val) => {
      headers[key] = val;
    }),
    status: jest.fn(function status(code) {
      this.statusCode = code;
      return this;
    }),
    json: jest.fn(function json(payload) {
      this.body = payload;
      return this;
    }),
    send: jest.fn(function send(payload) {
      this.body = payload;
      return this;
    }),
  };
  return res;
};

describe('speechGenerationService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearSpeechCache();
  });

  test('prepareTextForSpeech strips markdown, code blocks, URLs, and normalizes ampersands', () => {
    const raw =
      '## Question\nExplain **REST & GraphQL** using `fetch`.\n```js\nfetch("/api")\n```\nSee https://example.com';
    expect(prepareTextForSpeech(raw)).toBe('Question Explain REST and GraphQL using fetch. See');
  });

  test('splitTextIntoSpeechChunks splits long text along sentence boundaries', () => {
    const text = 'First sentence here. Second sentence here. Third sentence here.';
    const chunks = splitTextIntoSpeechChunks(text, 42);
    expect(chunks.length).toBe(2);
    expect(chunks[0]).toBe('First sentence here. Second sentence here.');
    expect(chunks[1]).toBe('Third sentence here.');
  });

  test('resolveSpeechVoice maps personas and respects explicit supported voice names', () => {
    expect(resolveSpeechVoice({ persona: 'supportive' })).toBe('Aoede');
    expect(resolveSpeechVoice({ persona: 'balanced' })).toBe('Kore');
    expect(resolveSpeechVoice({ persona: 'strict' })).toBe('Charon');
    expect(resolveSpeechVoice({ voiceName: 'Puck', persona: 'strict' })).toBe('Puck');
    expect(resolveSpeechVoice({ voiceName: 'UnknownVoice', persona: 'supportive' })).toBe('Aoede');
  });

  test('wrapPcmAsWav and estimateAudioDurationMs create a valid RIFF/WAV buffer', () => {
    expect(parsePcmSampleRate('audio/L16;rate=24000')).toBe(24000);
    // 24000 samples/sec * 2 bytes/sample = 48000 bytes => 1000ms
    const pcm = Buffer.alloc(48000, 0x01);
    const wav = wrapPcmAsWav(pcm, 24000, 1, 16);

    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE');
    expect(wav.length).toBe(48044);
    expect(estimateAudioDurationMs(wav, 'audio/wav', 24000)).toBe(1000);
  });

  test('ensurePlayableAudioBuffer wraps PCM and preserves pre-encoded WAV', () => {
    const pcm = Buffer.alloc(100, 0x02);
    const wrapped = ensurePlayableAudioBuffer(pcm, 'audio/L16;rate=16000');
    expect(wrapped.mimeType).toBe('audio/wav');
    expect(wrapped.audioBuffer.length).toBe(144);

    const wav = wrapPcmAsWav(Buffer.alloc(200, 0x03), 24000);
    const passthrough = ensurePlayableAudioBuffer(wav, 'audio/wav');
    expect(passthrough.mimeType).toBe('audio/wav');
    expect(passthrough.audioBuffer.length).toBe(244);
  });

  test('concatenateWavBuffers combines multiple WAV segments into one RIFF/WAV buffer', () => {
    const wav1 = wrapPcmAsWav(Buffer.alloc(100, 0x11), 24000);
    const wav2 = wrapPcmAsWav(Buffer.alloc(150, 0x22), 24000);
    const combined = concatenateWavBuffers([wav1, wav2], 24000);

    expect(combined.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(combined.length).toBe(44 + 100 + 150);
  });

  test('generateSpeech synthesizes audio, caches repeated requests, and supports multi-chunk text', async () => {
    synthesizeSpeechWithGemini.mockResolvedValue({
      audioBuffer: Buffer.alloc(24000, 0x05),
      mimeType: 'audio/L16;rate=24000',
      voiceName: 'Kore',
    });

    const first = await generateSpeech({
      text: 'Walk me through your rate limiter design.',
      persona: 'balanced',
    });

    expect(first.provider).toBe('gemini-tts');
    expect(first.mimeType).toBe('audio/wav');
    expect(first.voiceName).toBe('Kore');
    expect(first.durationMs).toBe(500);
    expect(first.cached).toBe(false);
    expect(first.audioBase64).toBe(first.audioBuffer.toString('base64'));
    expect(synthesizeSpeechWithGemini).toHaveBeenCalledTimes(1);

    const second = await generateSpeech({
      text: 'Walk me through your rate limiter design.',
      persona: 'balanced',
    });

    expect(second.cached).toBe(true);
    expect(synthesizeSpeechWithGemini).toHaveBeenCalledTimes(1);
  });

  test('generateSpeech rejects empty text and mockInterviewTextToSpeechService delegates cleanly', async () => {
    await expect(generateSpeech({ text: '   ' })).rejects.toThrow(
      'Text is required for speech generation.'
    );

    synthesizeSpeechWithGemini.mockResolvedValue({
      audioBuffer: Buffer.alloc(4800, 0x04),
      mimeType: 'audio/L16;rate=24000',
      voiceName: 'Aoede',
    });

    const res = await synthesizeInterviewSpeech({
      text: 'Great job explaining caching!',
      persona: 'supportive',
      useCache: false,
    });
    expect(res.voiceName).toBe('Aoede');
    expect(res.mimeType).toBe('audio/wav');
  });
});

describe('validateTextToSpeech & synthesizeSpeechHandler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearSpeechCache();
  });

  test('validateTextToSpeech rejects missing standalone text or oversized text', () => {
    const res1 = createMockRes();
    const next1 = jest.fn();
    validateTextToSpeech({ body: {}, params: {} }, res1, next1);
    expect(res1.statusCode).toBe(400);
    expect(next1).not.toHaveBeenCalled();

    const res2 = createMockRes();
    const next2 = jest.fn();
    validateTextToSpeech({ body: { text: 'a'.repeat(3001) }, params: {} }, res2, next2);
    expect(res2.statusCode).toBe(400);
    expect(next2).not.toHaveBeenCalled();
  });

  test('synthesizeSpeechHandler returns JSON audioBase64 or binary WAV when format=audio', async () => {
    synthesizeSpeechWithGemini.mockResolvedValue({
      audioBuffer: Buffer.alloc(9600, 0x07),
      mimeType: 'audio/L16;rate=24000',
      voiceName: 'Charon',
    });

    const jsonReq = {
      params: {},
      query: {},
      body: { text: 'Explain CAP theorem.', persona: 'strict', useCache: false },
    };
    const jsonRes = createMockRes();
    await synthesizeSpeechHandler(jsonReq, jsonRes);

    expect(jsonRes.statusCode).toBe(200);
    expect(jsonRes.body.working).toBe(true);
    expect(jsonRes.body.voiceName).toBe('Charon');
    expect(jsonRes.body.durationMs).toBe(200);
    expect(jsonRes.body.audioBase64).toBeTruthy();

    const binReq = {
      params: {},
      query: { format: 'audio' },
      body: { text: 'Explain CAP theorem.', persona: 'strict', useCache: false },
    };
    const binRes = createMockRes();
    await synthesizeSpeechHandler(binReq, binRes);

    expect(binRes.statusCode).toBe(200);
    expect(binRes.headers['Content-Type']).toBe('audio/wav');
    expect(binRes.headers['X-TTS-Voice']).toBe('Charon');
    expect(Buffer.isBuffer(binRes.body)).toBe(true);
  });

  test('synthesizeSpeechHandler resolves session question and persona when text is omitted', async () => {
    sessionModel.findInterviewSessionById.mockResolvedValue({
      id: 77,
      persona: 'supportive',
      currentQuestionIndex: 1,
      questions: [
        { question: 'Q0 text' },
        { question: 'Tell me about database indexing.' },
      ],
    });
    synthesizeSpeechWithGemini.mockResolvedValue({
      audioBuffer: Buffer.alloc(4800, 0x09),
      mimeType: 'audio/L16;rate=24000',
      voiceName: 'Aoede',
    });

    const req = {
      params: { id: '77' },
      query: {},
      body: {},
      user: { id: 5, role: 'candidate' },
    };
    const res = createMockRes();
    await synthesizeSpeechHandler(req, res);

    expect(sessionModel.assertSessionAccess).toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
    expect(res.body.voiceName).toBe('Aoede');
    expect(synthesizeSpeechWithGemini).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'Tell me about database indexing.',
        voiceName: 'Aoede',
      })
    );
  });
});
