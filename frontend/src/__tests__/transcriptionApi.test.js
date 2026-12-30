import apiInstance from '../api/apiInstance';
import {
  transcribeMockInterviewAudio,
  processMockInterviewTranscript,
} from '../api/mockInterviewApi';

jest.mock('../api/apiInstance', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
}));

describe('transcribeMockInterviewAudio API unit tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('posts to standalone /mock-interviews/speech-to-text when sessionId is omitted', async () => {
    apiInstance.post.mockResolvedValue({
      data: {
        status: 'success',
        data: { transcript: 'Hello world', wordCount: 2 },
      },
    });

    const audioBlob = new Blob(['audio-bytes'], { type: 'audio/webm;codecs=opus' });
    const result = await transcribeMockInterviewAudio({
      audioBlob,
      questionIndex: 2,
      language: 'en',
      questionText: 'Tell me about yourself.',
      roleTitle: 'Frontend Engineer',
    });

    expect(apiInstance.post).toHaveBeenCalledTimes(1);
    const [url, formData] = apiInstance.post.mock.calls[0];
    expect(url).toBe('/mock-interviews/speech-to-text');
    expect(formData).toBeInstanceOf(FormData);
    expect(formData.get('questionIndex')).toBe('2');
    expect(formData.get('language')).toBe('en');
    expect(formData.get('questionText')).toBe('Tell me about yourself.');
    expect(formData.get('roleTitle')).toBe('Frontend Engineer');
    expect(formData.get('audio').name).toBe('mock-interview-q2.webm');
    expect(result.data.transcript).toBe('Hello world');
  });

  test('posts to session-scoped transcribe endpoint with saveToResponse when sessionId is provided', async () => {
    apiInstance.post.mockResolvedValue({
      data: {
        status: 'success',
        data: { transcript: 'Session transcript' },
      },
    });

    const audioBlob = new Blob(['wav-bytes'], { type: 'audio/wav' });
    await transcribeMockInterviewAudio({
      audioBlob,
      sessionId: 'INT-555',
      questionIndex: 1,
      durationMs: 4500,
      removeFillers: true,
      saveToResponse: true,
    });

    const [url, formData] = apiInstance.post.mock.calls[0];
    expect(url).toBe('/mock-interviews/sessions/INT-555/responses/1/transcribe');
    expect(formData.get('durationMs')).toBe('4500');
    expect(formData.get('removeFillers')).toBe('true');
    expect(formData.get('saveToResponse')).toBe('true');
    expect(formData.get('audio').name).toBe('mock-interview-q1.wav');
  });
});

describe('processMockInterviewTranscript API unit tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('posts to standalone /mock-interviews/transcripts/process when sessionId is omitted', async () => {
    apiInstance.post.mockResolvedValue({
      data: {
        working: true,
        transcript: 'Cleaned transcript.',
      },
    });

    const result = await processMockInterviewTranscript({
      transcript: 'Um, cleaned transcript.',
      removeFillers: true,
      durationMs: 2500,
    });

    expect(apiInstance.post).toHaveBeenCalledWith('/mock-interviews/transcripts/process', {
      transcript: 'Um, cleaned transcript.',
      questionIndex: 0,
      durationMs: 2500,
      removeFillers: true,
      saveToResponse: false,
      questionText: undefined,
      roleTitle: undefined,
    });
    expect(result.transcript).toBe('Cleaned transcript.');
  });

  test('posts to session-scoped process-transcript endpoint when sessionId and questionIndex are provided', async () => {
    apiInstance.post.mockResolvedValue({
      data: {
        working: true,
        transcript: 'Processed session answer.',
      },
    });

    await processMockInterviewTranscript({
      transcript: 'Processed session answer.',
      sessionId: 'INT-888',
      questionIndex: 3,
      saveToResponse: true,
    });

    expect(apiInstance.post).toHaveBeenCalledWith(
      '/mock-interviews/sessions/INT-888/responses/3/process-transcript',
      expect.objectContaining({
        transcript: 'Processed session answer.',
        questionIndex: 3,
        saveToResponse: true,
      })
    );
  });
});
