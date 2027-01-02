import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import apiInstance from '../api/apiInstance';
import GeneratedQuestions from '../pages/candidate/MockInterview/GeneratedQuestions';
import MockInterviewSession from '../pages/candidate/MockInterview/MockInterviewSession';

jest.mock('lucide-react', () => {
  const React = require('react');
  return new Proxy(
    {},
    {
      get: (_, prop) => {
        if (prop === '__esModule') return true;
        return (props) => React.createElement('svg', { 'data-testid': `icon-${String(prop)}`, ...props });
      },
    }
  );
});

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

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => {
  const actual = jest.requireActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

describe('TTS & Frontend Integration Tests', () => {
  const originalAudio = window.Audio;
  const originalSpeechSynthesis = window.speechSynthesis;
  const originalSpeechUtterance = window.SpeechSynthesisUtterance;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  let createdAudioInstances = [];
  let spokenUtterances = [];

  beforeEach(() => {
    jest.clearAllMocks();
    createdAudioInstances = [];
    spokenUtterances = [];
    sessionStorage.clear();

    URL.createObjectURL = jest.fn(() => 'blob:mock-tts-audio-url');
    URL.revokeObjectURL = jest.fn();

    window.Audio = jest.fn().mockImplementation((src) => {
      const instance = {
        src,
        play: jest.fn().mockImplementation(function play() {
          if (typeof this.onplay === 'function') this.onplay();
          return Promise.resolve();
        }),
        pause: jest.fn(),
        onplay: null,
        onended: null,
        onerror: null,
      };
      createdAudioInstances.push(instance);
      return instance;
    });

    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        cancel: jest.fn(),
        getVoices: jest.fn(() => [{ lang: 'en-US', name: 'Google US English' }]),
        speak: jest.fn((utterance) => {
          spokenUtterances.push(utterance);
          if (typeof utterance.onstart === 'function') utterance.onstart();
        }),
      },
    });

    window.SpeechSynthesisUtterance = jest.fn().mockImplementation((text) => ({
      text,
      voice: null,
      onstart: null,
      onend: null,
      onerror: null,
    }));
  });

  afterAll(() => {
    window.Audio = originalAudio;
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: originalSpeechSynthesis,
    });
    window.SpeechSynthesisUtterance = originalSpeechUtterance;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  test('GeneratedQuestions: Listen button synthesizes question audio via TTS API, plays it, and stops cleanly', async () => {
    apiInstance.post.mockResolvedValue({
      data: {
        working: true,
        audioBase64: 'UklGRg==',
        mimeType: 'audio/wav',
        voiceName: 'Kore',
      },
    });

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/candidate/mock-interviews/questions',
            state: {
              roleId: 'backend',
              roleTitle: 'Backend Developer',
              generatedQuestions: [
                {
                  id: 1,
                  number: 1,
                  title: 'Question 1',
                  topic: 'System Design',
                  difficulty: 'Medium',
                  duration: '5 min',
                  description: 'Design a distributed rate limiter using Redis.',
                },
              ],
            },
          },
        ]}
      >
        <GeneratedQuestions />
      </MemoryRouter>
    );

    const listenBtn = screen.getByRole('button', { name: /Listen/i });
    await act(async () => {
      fireEvent.click(listenBtn);
    });

    await waitFor(() => {
      expect(apiInstance.post).toHaveBeenCalledWith(
        '/mock-interviews/text-to-speech',
        expect.objectContaining({
          text: 'Design a distributed rate limiter using Redis.',
          persona: 'balanced',
        }),
        expect.any(Object)
      );
    });

    expect(createdAudioInstances.length).toBe(1);
    expect(createdAudioInstances[0].play).toHaveBeenCalled();

    const stopBtn = await screen.findByRole('button', { name: /Stop/i });
    fireEvent.click(stopBtn);
    expect(createdAudioInstances[0].pause).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-tts-audio-url');
  });

  test('GeneratedQuestions: Voice Bot tab allows selecting persona and previewing Q1 audio', async () => {
    apiInstance.post.mockResolvedValue({
      data: {
        working: true,
        audioBase64: 'UklGRg==',
        mimeType: 'audio/wav',
        voiceName: 'Charon',
      },
    });

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/candidate/mock-interviews/questions',
            state: {
              roleId: 'backend',
              roleTitle: 'Backend Developer',
              generatedQuestions: [
                {
                  id: 1,
                  number: 1,
                  title: 'Question 1',
                  topic: 'Databases',
                  difficulty: 'Hard',
                  duration: '8 min',
                  description: 'Explain PostgreSQL MVCC and vacuuming.',
                },
              ],
            },
          },
        ]}
      >
        <GeneratedQuestions />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Voice Bot Interview/i }));

    const personaSelect = screen.getByLabelText(/AI Voice Style/i);
    fireEvent.change(personaSelect, { target: { value: 'strict' } });

    const previewBtn = screen.getByRole('button', { name: /Preview Q1 Audio/i });
    await act(async () => {
      fireEvent.click(previewBtn);
    });

    await waitFor(() => {
      expect(apiInstance.post).toHaveBeenCalledWith(
        '/mock-interviews/text-to-speech',
        expect.objectContaining({
          text: 'Explain PostgreSQL MVCC and vacuuming.',
          persona: 'strict',
        }),
        expect.any(Object)
      );
    });
    expect(createdAudioInstances[0].play).toHaveBeenCalled();
  });

  test('GeneratedQuestions: falls back to browser speechSynthesis when TTS API fails', async () => {
    apiInstance.post.mockRejectedValue(new Error('Service Unavailable'));

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/candidate/mock-interviews/questions',
            state: {
              roleId: 'backend',
              roleTitle: 'Backend Developer',
              generatedQuestions: [
                {
                  id: 1,
                  number: 1,
                  title: 'Question 1',
                  topic: 'APIs',
                  difficulty: 'Easy',
                  duration: '3 min',
                  description: 'What makes a REST API idempotent?',
                },
              ],
            },
          },
        ]}
      >
        <GeneratedQuestions />
      </MemoryRouter>
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Listen/i }));
    });

    await waitFor(() => {
      expect(window.speechSynthesis.speak).toHaveBeenCalled();
    });
    expect(spokenUtterances[0].text).toBe('What makes a REST API idempotent?');
  });

  test('MockInterviewSession: Listen to Question button synthesizes and plays question audio in session', async () => {
    apiInstance.post.mockImplementation(async (url) => {
      if (url.includes('/sessions/start')) {
        return {
          data: {
            working: true,
            session: {
              id: 501,
              sessionCode: '#INT-501',
              roleTitle: 'Backend Developer Interview',
              interviewMode: 'text',
              persona: 'balanced',
              questions: [
                {
                  id: 1,
                  category: 'System Design',
                  question: 'How would you scale a WebSocket notification service?',
                },
              ],
              responses: {},
              responseRecords: {},
              currentQuestionIndex: 0,
              timeLimitSeconds: 600,
              durationSeconds: 0,
            },
          },
        };
      }
      if (url.includes('/text-to-speech')) {
        return {
          data: {
            working: true,
            audioBase64: 'UklGRg==',
            mimeType: 'audio/wav',
            voiceName: 'Kore',
          },
        };
      }
      return { data: { working: true } };
    });

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/candidate/mock-interviews/session',
            state: {
              roleId: 'backend',
              roleTitle: 'Backend Developer Interview',
              interviewMode: 'text',
              questionsList: [
                {
                  id: 1,
                  category: 'System Design',
                  question: 'How would you scale a WebSocket notification service?',
                },
              ],
            },
          },
        ]}
      >
        <MockInterviewSession />
      </MemoryRouter>
    );

    const listenBtn = await screen.findByRole('button', { name: /Listen to Question/i });
    await act(async () => {
      fireEvent.click(listenBtn);
    });

    await waitFor(() => {
      expect(apiInstance.post).toHaveBeenCalledWith(
        expect.stringMatching(/\/mock-interviews\/(?:sessions\/501\/)?text-to-speech/),
        expect.objectContaining({
          text: 'How would you scale a WebSocket notification service?',
          persona: 'balanced',
        }),
        expect.any(Object)
      );
    });

    expect(createdAudioInstances.length).toBe(1);
    expect(createdAudioInstances[0].play).toHaveBeenCalled();

    const stopBtn = await screen.findByRole('button', { name: /Stop Audio/i });
    fireEvent.click(stopBtn);
    expect(createdAudioInstances[0].pause).toHaveBeenCalled();
  });
});
