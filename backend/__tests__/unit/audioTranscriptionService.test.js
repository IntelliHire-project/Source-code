const fs = require('fs');
const path = require('path');

jest.mock('../../src/services/geminiService', () => ({
  transcribeAudioWithGemini: jest.fn(),
}));

const { transcribeAudioWithGemini } = require('../../src/services/geminiService');
const {
  LOCAL_AUDIO_UPLOAD_DIR,
} = require('../../src/services/mockInterviewAudioService');
const {
  isSupportedAudioMimeType,
  resolveTranscriptionMimeType,
  validateAudioForTranscription,
  cleanTranscriptText,
  computeTranscriptMetrics,
  transcribeAudioBuffer,
  transcribeAudioFile,
  transcribeAudioUrl,
  transcribeStoredInterviewAudio,
} = require('../../src/services/audioTranscriptionService');

const createFakeWebmBuffer = (size = 32) => {
  const buf = Buffer.alloc(size, 0xaa);
  buf[0] = 0x1a;
  buf[1] = 0x45;
  buf[2] = 0xdf;
  buf[3] = 0xa3;
  return buf;
};

describe('audioTranscriptionService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('isSupportedAudioMimeType and resolveTranscriptionMimeType handle common audio formats', () => {
    expect(isSupportedAudioMimeType('audio/webm;codecs=opus')).toBe(true);
    expect(isSupportedAudioMimeType('video/webm')).toBe(true);
    expect(isSupportedAudioMimeType('audio/x-m4a')).toBe(true);
    expect(isSupportedAudioMimeType('application/pdf')).toBe(false);

    expect(resolveTranscriptionMimeType('video/webm;codecs=opus')).toBe('audio/webm');
    expect(resolveTranscriptionMimeType('audio/x-wav')).toBe('audio/wav');
    expect(resolveTranscriptionMimeType('audio/x-m4a')).toBe('audio/mp4');
    expect(resolveTranscriptionMimeType('', 'recording.mp3')).toBe('audio/mpeg');
  });

  test('validateAudioForTranscription rejects empty or invalid audio buffers', () => {
    expect(() =>
      validateAudioForTranscription({ buffer: Buffer.alloc(0), mimeType: 'audio/webm' })
    ).toThrow('Audio buffer is empty or missing.');

    expect(() =>
      validateAudioForTranscription({
        buffer: Buffer.from('not-a-valid-webm-buffer-123456'),
        mimeType: 'audio/webm',
      })
    ).toThrow('Uploaded file is empty or not a valid audio recording.');
  });

  test('cleanTranscriptText strips markdown fences and computes metrics with WPM', () => {
    const cleaned = cleanTranscriptText('```text\nI used Redis for rate limiting.\n```');
    expect(cleaned).toBe('I used Redis for rate limiting.');

    const metrics = computeTranscriptMetrics(cleaned, 3000);
    expect(metrics.wordCount).toBe(6);
    expect(metrics.isEmpty).toBe(false);
    expect(metrics.estimatedWpm).toBe(120);
  });

  test('transcribeAudioBuffer transcribes valid audio and returns structured metadata', async () => {
    transcribeAudioWithGemini.mockResolvedValue({
      transcript: 'We partitioned the Kafka topics by tenant ID.',
    });

    const result = await transcribeAudioBuffer({
      buffer: createFakeWebmBuffer(),
      mimeType: 'video/webm;codecs=opus',
      language: 'en',
      questionText: 'How did you scale event processing?',
      roleTitle: 'Backend Engineer',
      durationMs: 4000,
    });

    expect(transcribeAudioWithGemini).toHaveBeenCalledWith(
      expect.objectContaining({
        mimeType: 'audio/webm',
        language: 'en',
        questionText: 'How did you scale event processing?',
        roleTitle: 'Backend Engineer',
      })
    );
    expect(result.transcript).toBe('We partitioned the Kafka topics by tenant ID.');
    expect(result.wordCount).toBe(8);
    expect(result.estimatedWpm).toBe(120);
    expect(result.provider).toBe('gemini-stt');
    expect(result.mimeType).toBe('audio/webm');
  });

  test('transcribeAudioFile reads from disk and transcribes', async () => {
    const tempFile = path.join(LOCAL_AUDIO_UPLOAD_DIR, `test-stt-${Date.now()}.webm`);
    await fs.promises.mkdir(LOCAL_AUDIO_UPLOAD_DIR, { recursive: true });
    await fs.promises.writeFile(tempFile, createFakeWebmBuffer());

    transcribeAudioWithGemini.mockResolvedValue({
      transcript: 'Local file transcription works.',
    });

    try {
      const result = await transcribeAudioFile({ filePath: tempFile });
      expect(result.transcript).toBe('Local file transcription works.');
      expect(result.wordCount).toBe(4);
    } finally {
      await fs.promises.unlink(tempFile).catch(() => {});
    }
  });

  test('transcribeAudioFile throws 404 when file does not exist', async () => {
    await expect(
      transcribeAudioFile({ filePath: path.join(LOCAL_AUDIO_UPLOAD_DIR, 'missing-file.webm') })
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  test('transcribeAudioUrl fetches remote audio and transcribes', async () => {
    const originalFetch = global.fetch;
    const fakeBuffer = createFakeWebmBuffer();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'audio/webm' },
      arrayBuffer: async () => fakeBuffer.buffer.slice(fakeBuffer.byteOffset, fakeBuffer.byteOffset + fakeBuffer.byteLength),
    });

    transcribeAudioWithGemini.mockResolvedValue({
      transcript: 'Cloudinary audio transcribed.',
    });

    try {
      const result = await transcribeAudioUrl({
        url: 'https://res.cloudinary.com/demo/video/upload/sample.webm',
        durationMs: 3000,
      });
      expect(global.fetch).toHaveBeenCalledWith(
        'https://res.cloudinary.com/demo/video/upload/sample.webm'
      );
      expect(result.transcript).toBe('Cloudinary audio transcribed.');
      expect(result.estimatedWpm).toBe(60);
    } finally {
      global.fetch = originalFetch;
    }
  });

  test('transcribeStoredInterviewAudio handles cloudinary and missing metadata', async () => {
    await expect(transcribeStoredInterviewAudio({ audioMeta: null })).rejects.toMatchObject({
      statusCode: 404,
    });

    const originalFetch = global.fetch;
    const fakeBuffer = createFakeWebmBuffer();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'audio/webm' },
      arrayBuffer: async () => fakeBuffer.buffer.slice(fakeBuffer.byteOffset, fakeBuffer.byteOffset + fakeBuffer.byteLength),
    });
    transcribeAudioWithGemini.mockResolvedValue({
      transcript: 'Stored cloudinary answer.',
    });

    try {
      const result = await transcribeStoredInterviewAudio({
        audioMeta: {
          storageProvider: 'cloudinary',
          url: 'https://res.cloudinary.com/demo/video/upload/answer.webm',
          mimeType: 'audio/webm',
          durationMs: 3000,
        },
      });
      expect(result.transcript).toBe('Stored cloudinary answer.');
    } finally {
      global.fetch = originalFetch;
    }
  });

  test('validateAudioForTranscription rejects buffers exceeding MAX_TRANSCRIPTION_AUDIO_BYTES', () => {
    const oversized = createFakeWebmBuffer(64);
    expect(() =>
      validateAudioForTranscription({
        buffer: oversized,
        mimeType: 'audio/webm',
        maxBytes: 32,
      })
    ).toThrow('Audio file exceeds the maximum allowed transcription size');
  });

  test('transcribeAudioUrl throws 404 on HTTP 404 and 502 on HTTP 500', async () => {
    const originalFetch = global.fetch;
    try {
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 404 });
      await expect(
        transcribeAudioUrl({ url: 'https://res.cloudinary.com/demo/missing.webm' })
      ).rejects.toMatchObject({ statusCode: 404 });

      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500 });
      await expect(
        transcribeAudioUrl({ url: 'https://res.cloudinary.com/demo/error.webm' })
      ).rejects.toMatchObject({ statusCode: 502 });
    } finally {
      global.fetch = originalFetch;
    }
  });

  test('transcribeStoredInterviewAudio handles local storage provider', async () => {
    const fileName = `test-local-stt-${Date.now()}.webm`;
    const localPath = path.join(LOCAL_AUDIO_UPLOAD_DIR, fileName);
    await fs.promises.mkdir(LOCAL_AUDIO_UPLOAD_DIR, { recursive: true });
    await fs.promises.writeFile(localPath, createFakeWebmBuffer());

    transcribeAudioWithGemini.mockResolvedValue({
      transcript: 'Stored local audio transcribed.',
    });

    try {
      const result = await transcribeStoredInterviewAudio({
        audioMeta: {
          storageProvider: 'local',
          publicId: fileName,
          mimeType: 'audio/webm',
          durationMs: 2000,
        },
      });
      expect(result.transcript).toBe('Stored local audio transcribed.');
      expect(result.wordCount).toBe(4);
    } finally {
      await fs.promises.unlink(localPath).catch(() => {});
    }
  });
});
