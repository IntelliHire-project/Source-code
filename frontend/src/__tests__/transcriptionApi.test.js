import apiInstance from '../api/apiInstance';
import { transcribeMockInterviewAudio } from '../api/mockInterviewApi';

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
      saveToResponse: true,
    });

    const [url, formData] = apiInstance.post.mock.calls[0];
    expect(url).toBe('/mock-interviews/sessions/INT-555/responses/1/transcribe');
    expect(formData.get('saveToResponse')).toBe('true');
    expect(formData.get('audio').name).toBe('mock-interview-q1.wav');
  });
});
