import { act, renderHook, waitFor } from '@testing-library/react';
import apiInstance from '../api/apiInstance';
import {
  uploadMockInterviewAudio,
  deleteMockInterviewAudio,
} from '../api/mockInterviewApi';
import { useMicrophonePermission } from '../hooks/useMicrophonePermission';
import { useAudioRecorder } from '../hooks/useAudioRecorder';
import { AUDIO_RECORDING_STATES } from '../utils/audioRecorder';
import { MICROPHONE_PERMISSION_STATES } from '../utils/microphonePermission';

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

const createMockStream = () => {
  const tracks = [{ stop: jest.fn(), onended: null }];
  return {
    getTracks: () => tracks,
    getAudioTracks: () => tracks,
    tracks,
  };
};

describe('Audio Recording & Upload Integration Tests', () => {
  const originalMediaDevices = navigator.mediaDevices;
  const originalPermissions = navigator.permissions;
  const originalMediaRecorder = window.MediaRecorder;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  let activeRecorderInstance = null;
  let objectUrlCounter = 0;

  beforeEach(() => {
    jest.clearAllMocks();
    activeRecorderInstance = null;
    objectUrlCounter = 0;

    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: jest.fn().mockResolvedValue({
          state: 'prompt',
          addEventListener: jest.fn(),
          removeEventListener: jest.fn(),
        }),
      },
    });

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: jest.fn(),
        enumerateDevices: jest.fn().mockResolvedValue([
          { kind: 'audioinput', deviceId: 'mic-1', label: 'Studio USB Mic', groupId: 'g1' },
        ]),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      },
    });

    class MockMediaRecorder {
      static isTypeSupported = jest.fn((mime) => mime === 'audio/webm;codecs=opus');

      constructor(stream, options = {}) {
        this.stream = stream;
        this.mimeType = options.mimeType || 'audio/webm;codecs=opus';
        this.state = 'inactive';
        this.ondataavailable = null;
        this.onstop = null;
        this.onerror = null;
        activeRecorderInstance = this;
      }

      start() {
        this.state = 'recording';
      }

      pause() {
        this.state = 'paused';
      }

      resume() {
        this.state = 'recording';
      }

      stop() {
        this.state = 'inactive';
        if (this.ondataavailable) {
          this.ondataavailable({
            data: new Blob(['mock-opus-audio-bytes-123456'], { type: this.mimeType }),
          });
        }
        if (this.onstop) {
          this.onstop();
        }
      }
    }

    window.MediaRecorder = MockMediaRecorder;
    URL.createObjectURL = jest.fn(() => `blob:http://localhost/audio-${++objectUrlCounter}`);
    URL.revokeObjectURL = jest.fn();
  });

  afterAll(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices,
    });
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: originalPermissions,
    });
    window.MediaRecorder = originalMediaRecorder;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  const renderVoiceCaptureHooks = () =>
    renderHook(() => {
      const mic = useMicrophonePermission({ enabled: true });
      const recorder = useAudioRecorder({
        requestPermission: mic.requestPermission,
        releaseStream: mic.releaseStream,
        selectedDeviceId: mic.selectedDeviceId,
      });
      return { mic, recorder };
    });

  test('records audio via MediaRecorder, pauses/resumes, produces Blob, uploads multipart FormData, and deletes cleanly', async () => {
    const stream = createMockStream();
    navigator.mediaDevices.getUserMedia.mockResolvedValue(stream);

    apiInstance.post.mockResolvedValueOnce({
      data: {
        working: true,
        audio: {
          url: '/api/mock-interviews/sessions/901/responses/0/audio',
          publicId: 'session-901-q0.webm',
          mimeType: 'audio/webm',
          sizeBytes: 28,
          durationMs: 1200,
          storageProvider: 'local',
        },
      },
    });
    apiInstance.delete.mockResolvedValueOnce({
      data: { working: true },
    });

    const { result } = renderVoiceCaptureHooks();

    await waitFor(() => {
      expect(result.current.mic.permissionState).toBe(MICROPHONE_PERMISSION_STATES.PROMPT);
    });

    let startRes;
    await act(async () => {
      startRes = await result.current.recorder.startRecording(0);
    });

    expect(startRes.started).toBe(true);
    expect(result.current.mic.permissionState).toBe(MICROPHONE_PERMISSION_STATES.GRANTED);
    expect(result.current.recorder.isRecording).toBe(true);
    expect(result.current.recorder.recordingState).toBe(AUDIO_RECORDING_STATES.RECORDING);
    expect(activeRecorderInstance).not.toBeNull();

    act(() => {
      const paused = result.current.recorder.pauseRecording();
      expect(paused).toBe(true);
    });
    expect(result.current.recorder.isPaused).toBe(true);

    act(() => {
      const resumed = result.current.recorder.resumeRecording();
      expect(resumed).toBe(true);
    });
    expect(result.current.recorder.isRecording).toBe(true);

    let recordedEntry;
    await act(async () => {
      recordedEntry = await result.current.recorder.stopRecording();
    });

    expect(recordedEntry).toBeTruthy();
    expect(recordedEntry.blob).toBeInstanceOf(Blob);
    expect(recordedEntry.url).toBe('blob:http://localhost/audio-1');
    expect(recordedEntry.mimeType).toBe('audio/webm;codecs=opus');
    expect(stream.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(result.current.recorder.recordingsByQuestion['0']).toMatchObject({
      url: 'blob:http://localhost/audio-1',
      mimeType: 'audio/webm;codecs=opus',
    });

    const progressSpy = jest.fn();
    const uploadRes = await uploadMockInterviewAudio(901, {
      audioBlob: recordedEntry.blob,
      questionIndex: 0,
      durationMs: recordedEntry.durationMs || 1200,
      mimeType: recordedEntry.mimeType,
      transcriptText: 'Token bucket with Redis atomic counters.',
      captureAction: 'capture',
      timeSpentSeconds: 25,
      durationSeconds: 40,
      onUploadProgress: progressSpy,
    });

    expect(uploadRes.working).toBe(true);
    expect(apiInstance.post).toHaveBeenCalledTimes(1);
    const [postUrl, formData, axiosConfig] = apiInstance.post.mock.calls[0];
    expect(postUrl).toBe('/mock-interviews/sessions/901/responses/0/audio');
    expect(formData).toBeInstanceOf(FormData);
    expect(formData.get('questionIndex')).toBe('0');
    expect(formData.get('transcriptText')).toBe('Token bucket with Redis atomic counters.');
    expect(formData.get('captureAction')).toBe('capture');
    expect(formData.get('audio')).toBeTruthy();
    expect(axiosConfig).toEqual({ onUploadProgress: progressSpy });

    act(() => {
      result.current.recorder.clearRecording(0);
    });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/audio-1');
    expect(result.current.recorder.recordingsByQuestion['0']).toBeUndefined();

    const deleteRes = await deleteMockInterviewAudio(901, 0);
    expect(deleteRes.working).toBe(true);
    expect(apiInstance.delete).toHaveBeenCalledWith(
      '/mock-interviews/sessions/901/responses/0/audio'
    );
  });

  test('prevents recording and upload when microphone permission is denied', async () => {
    const deniedErr = new Error('Permission denied');
    deniedErr.name = 'NotAllowedError';
    navigator.mediaDevices.getUserMedia.mockRejectedValueOnce(deniedErr);

    const { result } = renderVoiceCaptureHooks();

    await waitFor(() => {
      expect(result.current.mic.permissionState).toBe(MICROPHONE_PERMISSION_STATES.PROMPT);
    });

    let startRes;
    await act(async () => {
      startRes = await result.current.recorder.startRecording(0);
    });

    expect(startRes.started).toBe(false);
    expect(result.current.mic.permissionState).toBe(MICROPHONE_PERMISSION_STATES.DENIED);
    expect(result.current.recorder.isRecording).toBe(false);
    expect(result.current.recorder.recordingsByQuestion['0']).toBeUndefined();
    expect(apiInstance.post).not.toHaveBeenCalled();
  });
});
