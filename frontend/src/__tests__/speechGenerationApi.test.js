import apiInstance from '../api/apiInstance';
import { synthesizeMockInterviewSpeech } from '../api/mockInterviewApi';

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

describe('synthesizeMockInterviewSpeech API unit tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('posts to standalone /mock-interviews/text-to-speech when sessionId is omitted', async () => {
    apiInstance.post.mockResolvedValue({
      data: {
        working: true,
        audioBase64: 'UklGRg==',
        mimeType: 'audio/wav',
        voiceName: 'Kore',
      },
    });

    const result = await synthesizeMockInterviewSpeech({
      text: 'Explain event-driven architecture.',
      persona: 'balanced',
      language: 'en',
    });

    expect(apiInstance.post).toHaveBeenCalledWith(
      '/mock-interviews/text-to-speech',
      {
        text: 'Explain event-driven architecture.',
        questionIndex: undefined,
        voiceName: undefined,
        persona: 'balanced',
        language: 'en',
      },
      undefined
    );
    expect(result.audioBase64).toBe('UklGRg==');
    expect(result.voiceName).toBe('Kore');
  });

  test('posts to session-scoped text-to-speech endpoint with AbortSignal when sessionId is provided', async () => {
    apiInstance.post.mockResolvedValue({
      data: {
        working: true,
        audioBase64: 'UklGRg==',
        mimeType: 'audio/wav',
      },
    });

    const controller = new AbortController();
    await synthesizeMockInterviewSpeech({
      text: 'Follow-up question here.',
      sessionId: 'INT-999',
      questionIndex: 2,
      voiceName: 'Aoede',
      persona: 'supportive',
      signal: controller.signal,
    });

    expect(apiInstance.post).toHaveBeenCalledWith(
      '/mock-interviews/sessions/INT-999/text-to-speech',
      {
        text: 'Follow-up question here.',
        questionIndex: 2,
        voiceName: 'Aoede',
        persona: 'supportive',
        language: 'en',
      },
      { signal: controller.signal }
    );
  });
});
