import { act, renderHook, waitFor } from '@testing-library/react';
import {
  MICROPHONE_PERMISSION_STATES,
  isSecureAudioContext,
  isMicrophoneApiSupported,
  isSpeechRecognitionSupported,
  stopMediaStream,
  listAudioInputDevices,
  mapMicrophoneError,
  queryMicrophonePermission,
  requestMicrophoneAccess,
  getMicrophonePermissionMeta,
} from '../utils/microphonePermission';
import { useMicrophonePermission } from '../hooks/useMicrophonePermission';

const createMockStream = () => {
  const tracks = [{ stop: jest.fn() }, { stop: jest.fn() }];
  return {
    getTracks: () => tracks,
    tracks,
  };
};

const createMockPermissionStatus = (initialState = 'prompt') => {
  const listeners = new Map();
  return {
    state: initialState,
    addEventListener: jest.fn((event, handler) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
    }),
    removeEventListener: jest.fn((event, handler) => {
      listeners.get(event)?.delete(handler);
    }),
    emitChange(nextState) {
      this.state = nextState;
      listeners.get('change')?.forEach((fn) => fn());
    },
  };
};

describe('microphonePermission utilities', () => {
  const originalIsSecureContext = window.isSecureContext;
  const originalMediaDevices = navigator.mediaDevices;
  const originalPermissions = navigator.permissions;
  const originalSpeechRecognition = window.SpeechRecognition;
  const originalWebkitSpeechRecognition = window.webkitSpeechRecognition;

  const setSecureContext = (val) => {
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      value: val,
    });
  };

  const setMediaDevices = (val) => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: val,
    });
  };

  const setPermissions = (val) => {
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: val,
    });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    setSecureContext(true);
    setMediaDevices({
      getUserMedia: jest.fn(),
      enumerateDevices: jest.fn().mockResolvedValue([]),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    });
    setPermissions({
      query: jest.fn(),
    });
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
  });

  afterAll(() => {
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      value: originalIsSecureContext,
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices,
    });
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: originalPermissions,
    });
    window.SpeechRecognition = originalSpeechRecognition;
    window.webkitSpeechRecognition = originalWebkitSpeechRecognition;
  });

  describe('environment capability helpers', () => {
    test('isSecureAudioContext checks window.isSecureContext and localhost fallback', () => {
      setSecureContext(true);
      expect(isSecureAudioContext()).toBe(true);

      // JSDOM default hostname is localhost, so it permits audio context even if isSecureContext is false
      setSecureContext(false);
      expect(isSecureAudioContext()).toBe(true);
    });

    test('isMicrophoneApiSupported reflects navigator.mediaDevices.getUserMedia availability', () => {
      expect(isMicrophoneApiSupported()).toBe(true);

      setMediaDevices(undefined);
      expect(isMicrophoneApiSupported()).toBe(false);

      setMediaDevices({});
      expect(isMicrophoneApiSupported()).toBe(false);
    });

    test('isSpeechRecognitionSupported detects standard and webkit constructors', () => {
      expect(isSpeechRecognitionSupported()).toBe(false);

      window.webkitSpeechRecognition = jest.fn();
      expect(isSpeechRecognitionSupported()).toBe(true);

      delete window.webkitSpeechRecognition;
      window.SpeechRecognition = jest.fn();
      expect(isSpeechRecognitionSupported()).toBe(true);
    });
  });

  describe('stopMediaStream', () => {
    test('stops every track safely and ignores null or throwing tracks', () => {
      const stream = createMockStream();
      stream.tracks[1].stop.mockImplementation(() => {
        throw new Error('already stopped');
      });

      expect(() => stopMediaStream(stream)).not.toThrow();
      expect(stream.tracks[0].stop).toHaveBeenCalledTimes(1);
      expect(stream.tracks[1].stop).toHaveBeenCalledTimes(1);

      expect(() => stopMediaStream(null)).not.toThrow();
      expect(() => stopMediaStream({})).not.toThrow();
    });
  });

  describe('listAudioInputDevices', () => {
    test('filters only audioinput devices and fills default labels when empty', async () => {
      navigator.mediaDevices.enumerateDevices.mockResolvedValue([
        { kind: 'videoinput', deviceId: 'cam-1', label: 'Webcam', groupId: 'g1' },
        { kind: 'audioinput', deviceId: 'mic-1', label: 'USB Condenser Mic', groupId: 'g2' },
        { kind: 'audioinput', deviceId: '', label: '', groupId: '' },
        { kind: 'audiooutput', deviceId: 'spk-1', label: 'Speakers', groupId: 'g3' },
      ]);

      const devices = await listAudioInputDevices();
      expect(devices).toEqual([
        { deviceId: 'mic-1', label: 'USB Condenser Mic', groupId: 'g2' },
        { deviceId: '', label: 'Microphone 2', groupId: '' },
      ]);
    });

    test('returns empty array when enumerateDevices is missing or rejects', async () => {
      navigator.mediaDevices.enumerateDevices.mockRejectedValue(new Error('Enum failed'));
      expect(await listAudioInputDevices()).toEqual([]);

      setMediaDevices(undefined);
      expect(await listAudioInputDevices()).toEqual([]);
    });
  });

  describe('mapMicrophoneError', () => {
    test.each([
      ['NotAllowedError', MICROPHONE_PERMISSION_STATES.DENIED, true],
      ['PermissionDeniedError', MICROPHONE_PERMISSION_STATES.DENIED, true],
      ['not-allowed', MICROPHONE_PERMISSION_STATES.DENIED, true],
      ['service-not-allowed', MICROPHONE_PERMISSION_STATES.DENIED, true],
      ['NotFoundError', MICROPHONE_PERMISSION_STATES.UNAVAILABLE, true],
      ['DevicesNotFoundError', MICROPHONE_PERMISSION_STATES.UNAVAILABLE, true],
      ['NotReadableError', MICROPHONE_PERMISSION_STATES.BUSY, true],
      ['TrackStartError', MICROPHONE_PERMISSION_STATES.BUSY, true],
      ['AbortError', MICROPHONE_PERMISSION_STATES.BUSY, true],
      ['audio-capture', MICROPHONE_PERMISSION_STATES.BUSY, true],
      ['SecurityError', MICROPHONE_PERMISSION_STATES.UNAVAILABLE, false],
      ['InsecureContext', MICROPHONE_PERMISSION_STATES.UNAVAILABLE, false],
      ['UnsupportedBrowser', MICROPHONE_PERMISSION_STATES.UNAVAILABLE, false],
      ['OverconstrainedError', MICROPHONE_PERMISSION_STATES.BUSY, true],
      ['no-speech', MICROPHONE_PERMISSION_STATES.GRANTED, true],
      ['network', MICROPHONE_PERMISSION_STATES.GRANTED, true],
    ])('maps %s to state=%s (canRetry=%s)', (code, expectedState, expectedCanRetry) => {
      const err = new Error('Simulated error');
      err.name = code;
      const mapped = mapMicrophoneError(err);

      expect(mapped.state).toBe(expectedState);
      expect(mapped.code).toBe(code);
      expect(mapped.canRetry).toBe(expectedCanRetry);
      expect(mapped.title).toBeTruthy();
      expect(mapped.message).toBeTruthy();
      expect(Array.isArray(mapped.troubleshootingSteps)).toBe(true);
      expect(mapped.troubleshootingSteps.length).toBeGreaterThan(0);
    });

    test('supports string error codes and unknown error fallback', () => {
      const deniedFromString = mapMicrophoneError('not-allowed');
      expect(deniedFromString.state).toBe(MICROPHONE_PERMISSION_STATES.DENIED);

      const unknown = mapMicrophoneError({ message: 'Custom mic failure' });
      expect(unknown.state).toBe(MICROPHONE_PERMISSION_STATES.BUSY);
      expect(unknown.message).toBe('Custom mic failure');
    });
  });

  describe('queryMicrophonePermission', () => {
    test('returns UNAVAILABLE when MediaDevices API is unsupported', async () => {
      setMediaDevices(undefined);
      const res = await queryMicrophonePermission();

      expect(res.state).toBe(MICROPHONE_PERMISSION_STATES.UNAVAILABLE);
      expect(res.errorInfo.code).toBe('UnsupportedBrowser');
      expect(res.devices).toEqual([]);
    });

    test('queries navigator.permissions for granted, prompt, and denied states', async () => {
      const grantedStatus = createMockPermissionStatus('granted');
      navigator.permissions.query.mockResolvedValueOnce(grantedStatus);
      navigator.mediaDevices.enumerateDevices.mockResolvedValueOnce([
        { kind: 'audioinput', deviceId: 'mic-a', label: 'Built-in Mic', groupId: 'g1' },
      ]);

      const grantedRes = await queryMicrophonePermission();
      expect(navigator.permissions.query).toHaveBeenCalledWith({ name: 'microphone' });
      expect(grantedRes.state).toBe(MICROPHONE_PERMISSION_STATES.GRANTED);
      expect(grantedRes.permissionStatus).toBe(grantedStatus);
      expect(grantedRes.errorInfo).toBeNull();
      expect(grantedRes.devices).toHaveLength(1);

      const deniedStatus = createMockPermissionStatus('denied');
      navigator.permissions.query.mockResolvedValueOnce(deniedStatus);
      const deniedRes = await queryMicrophonePermission();
      expect(deniedRes.state).toBe(MICROPHONE_PERMISSION_STATES.DENIED);
      expect(deniedRes.errorInfo.code).toBe('NotAllowedError');

      const promptStatus = createMockPermissionStatus('prompt');
      navigator.permissions.query.mockResolvedValueOnce(promptStatus);
      const promptRes = await queryMicrophonePermission();
      expect(promptRes.state).toBe(MICROPHONE_PERMISSION_STATES.PROMPT);
      expect(promptRes.errorInfo).toBeNull();
    });

    test('falls back to device label heuristic when permissions.query throws TypeError', async () => {
      navigator.permissions.query.mockRejectedValue(new TypeError('Unsupported permission name'));
      navigator.mediaDevices.enumerateDevices.mockResolvedValueOnce([
        { kind: 'audioinput', deviceId: 'mic-1', label: 'Studio Mic', groupId: 'g1' },
      ]);

      const inferredGranted = await queryMicrophonePermission();
      expect(inferredGranted.state).toBe(MICROPHONE_PERMISSION_STATES.GRANTED);

      navigator.mediaDevices.enumerateDevices.mockResolvedValueOnce([
        { kind: 'audioinput', deviceId: '', label: '', groupId: '' },
      ]);
      const inferredPrompt = await queryMicrophonePermission();
      expect(inferredPrompt.state).toBe(MICROPHONE_PERMISSION_STATES.PROMPT);
    });
  });

  describe('requestMicrophoneAccess', () => {
    test('requests audio stream, stops probe tracks when keepStream=false, and refreshes devices', async () => {
      const mockStream = createMockStream();
      navigator.mediaDevices.getUserMedia.mockResolvedValue(mockStream);
      navigator.mediaDevices.enumerateDevices.mockResolvedValue([
        { kind: 'audioinput', deviceId: 'mic-99', label: 'Headset Mic', groupId: 'g1' },
      ]);

      const result = await requestMicrophoneAccess({ deviceId: 'mic-99', keepStream: false });

      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          deviceId: { exact: 'mic-99' },
        },
      });
      expect(result.granted).toBe(true);
      expect(result.state).toBe(MICROPHONE_PERMISSION_STATES.GRANTED);
      expect(result.stream).toBeNull();
      expect(result.errorInfo).toBeNull();
      expect(result.devices[0].label).toBe('Headset Mic');
      expect(mockStream.tracks[0].stop).toHaveBeenCalledTimes(1);
      expect(mockStream.tracks[1].stop).toHaveBeenCalledTimes(1);
    });

    test('keeps stream open when keepStream=true', async () => {
      const mockStream = createMockStream();
      navigator.mediaDevices.getUserMedia.mockResolvedValue(mockStream);

      const result = await requestMicrophoneAccess({ keepStream: true });

      expect(result.granted).toBe(true);
      expect(result.stream).toBe(mockStream);
      expect(mockStream.tracks[0].stop).not.toHaveBeenCalled();
    });

    test('maps getUserMedia errors cleanly when user denies or no mic is found', async () => {
      const deniedErr = new Error('Permission dismissed');
      deniedErr.name = 'NotAllowedError';
      navigator.mediaDevices.getUserMedia.mockRejectedValueOnce(deniedErr);

      const deniedResult = await requestMicrophoneAccess();
      expect(deniedResult.granted).toBe(false);
      expect(deniedResult.state).toBe(MICROPHONE_PERMISSION_STATES.DENIED);
      expect(deniedResult.stream).toBeNull();
      expect(deniedResult.errorInfo.code).toBe('NotAllowedError');

      const notFoundErr = new Error('Requested device not found');
      notFoundErr.name = 'NotFoundError';
      navigator.mediaDevices.getUserMedia.mockRejectedValueOnce(notFoundErr);

      const notFoundResult = await requestMicrophoneAccess();
      expect(notFoundResult.granted).toBe(false);
      expect(notFoundResult.state).toBe(MICROPHONE_PERMISSION_STATES.UNAVAILABLE);
      expect(notFoundResult.errorInfo.code).toBe('NotFoundError');
    });

    test('falls back to default microphone constraints when selected deviceId throws OverconstrainedError', async () => {
      const mockStream = createMockStream();
      const overErr = new Error('Device disconnected');
      overErr.name = 'OverconstrainedError';

      navigator.mediaDevices.getUserMedia
        .mockRejectedValueOnce(overErr)
        .mockResolvedValueOnce(mockStream);

      const result = await requestMicrophoneAccess({ deviceId: 'missing-mic', keepStream: false });

      expect(navigator.mediaDevices.getUserMedia).toHaveBeenNthCalledWith(1, {
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          deviceId: { exact: 'missing-mic' },
        },
      });
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenNthCalledWith(2, {
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      expect(result.granted).toBe(true);
      expect(result.state).toBe(MICROPHONE_PERMISSION_STATES.GRANTED);
    });

    test('omits deviceId constraint when deviceId is empty or "default"', async () => {
      const mockStream = createMockStream();
      navigator.mediaDevices.getUserMedia.mockResolvedValue(mockStream);

      await requestMicrophoneAccess({ deviceId: '' });
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenLastCalledWith({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      await requestMicrophoneAccess({ deviceId: 'default' });
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenLastCalledWith({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    });

    test('returns UNAVAILABLE without calling getUserMedia if API is missing', async () => {
      setMediaDevices(undefined);
      const result = await requestMicrophoneAccess();

      expect(result.granted).toBe(false);
      expect(result.state).toBe(MICROPHONE_PERMISSION_STATES.UNAVAILABLE);
      expect(result.errorInfo.code).toBe('UnsupportedBrowser');
    });
  });

  describe('getMicrophonePermissionMeta', () => {
    test('returns expected badge labels and tones for every permission state', () => {
      expect(getMicrophonePermissionMeta(MICROPHONE_PERMISSION_STATES.GRANTED)).toMatchObject({
        label: 'Microphone Ready',
        tone: 'success',
      });
      expect(getMicrophonePermissionMeta(MICROPHONE_PERMISSION_STATES.DENIED)).toMatchObject({
        label: 'Microphone Blocked',
        tone: 'danger',
      });
      expect(getMicrophonePermissionMeta(MICROPHONE_PERMISSION_STATES.BUSY)).toMatchObject({
        label: 'Microphone Busy',
        tone: 'warning',
      });
      expect(getMicrophonePermissionMeta(MICROPHONE_PERMISSION_STATES.UNAVAILABLE)).toMatchObject({
        label: 'Microphone Unavailable',
        tone: 'danger',
      });
      expect(getMicrophonePermissionMeta(MICROPHONE_PERMISSION_STATES.CHECKING)).toMatchObject({
        label: 'Checking Microphone...',
        tone: 'neutral',
      });
      expect(getMicrophonePermissionMeta(MICROPHONE_PERMISSION_STATES.PROMPT)).toMatchObject({
        label: 'Permission Required',
        tone: 'warning',
      });
    });
  });
});

describe('useMicrophonePermission hook', () => {
  const originalMediaDevices = navigator.mediaDevices;
  const originalPermissions = navigator.permissions;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: jest.fn(),
        enumerateDevices: jest.fn().mockResolvedValue([]),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      },
    });
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: jest.fn(),
      },
    });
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
  });

  test('does not query permissions when enabled=false', () => {
    const { result } = renderHook(() => useMicrophonePermission({ enabled: false }));

    expect(result.current.permissionState).toBe(MICROPHONE_PERMISSION_STATES.PROMPT);
    expect(navigator.permissions.query).not.toHaveBeenCalled();
  });

  test('keeps selectedDeviceId empty when browser hides deviceIds before permission is granted', async () => {
    const permStatus = createMockPermissionStatus('prompt');
    navigator.permissions.query.mockResolvedValue(permStatus);
    navigator.mediaDevices.enumerateDevices.mockResolvedValue([
      { kind: 'audioinput', deviceId: '', label: '', groupId: '' },
    ]);

    const { result } = renderHook(() => useMicrophonePermission({ enabled: true }));

    await waitFor(() => {
      expect(result.current.permissionState).toBe(MICROPHONE_PERMISSION_STATES.PROMPT);
    });

    expect(result.current.selectedDeviceId).toBe('');
    expect(result.current.audioDevices).toEqual([]);
  });

  test('initializes permission state, subscribes to live changes, and cleans up on unmount', async () => {
    const permStatus = createMockPermissionStatus('prompt');
    navigator.permissions.query.mockResolvedValue(permStatus);
    navigator.mediaDevices.enumerateDevices.mockResolvedValue([
      { kind: 'audioinput', deviceId: 'mic-1', label: 'Default Mic', groupId: 'g1' },
    ]);

    const { result, unmount } = renderHook(() => useMicrophonePermission({ enabled: true }));

    await waitFor(() => {
      expect(result.current.permissionState).toBe(MICROPHONE_PERMISSION_STATES.PROMPT);
    });
    expect(result.current.audioDevices).toHaveLength(1);
    expect(result.current.selectedDeviceId).toBe('mic-1');
    expect(permStatus.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    expect(navigator.mediaDevices.addEventListener).toHaveBeenCalledWith(
      'devicechange',
      expect.any(Function)
    );

    await act(async () => {
      permStatus.emitChange('denied');
    });

    expect(result.current.permissionState).toBe(MICROPHONE_PERMISSION_STATES.DENIED);
    expect(result.current.errorInfo.code).toBe('NotAllowedError');

    await act(async () => {
      permStatus.emitChange('granted');
    });

    expect(result.current.permissionState).toBe(MICROPHONE_PERMISSION_STATES.GRANTED);
    expect(result.current.errorInfo).toBeNull();

    unmount();

    expect(permStatus.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    expect(navigator.mediaDevices.removeEventListener).toHaveBeenCalledWith(
      'devicechange',
      expect.any(Function)
    );
  });

  test('requestPermission acquires stream, stops held stream on unmount, and handles denials', async () => {
    const permStatus = createMockPermissionStatus('prompt');
    navigator.permissions.query.mockResolvedValue(permStatus);

    const stream = createMockStream();
    navigator.mediaDevices.getUserMedia.mockResolvedValueOnce(stream);
    navigator.mediaDevices.enumerateDevices.mockResolvedValue([
      { kind: 'audioinput', deviceId: 'mic-usb', label: 'USB Mic', groupId: 'g1' },
    ]);

    const { result, unmount } = renderHook(() => useMicrophonePermission({ enabled: true }));

    await waitFor(() => {
      expect(result.current.permissionState).toBe(MICROPHONE_PERMISSION_STATES.PROMPT);
    });

    let accessResult;
    await act(async () => {
      accessResult = await result.current.requestPermission({ keepStream: true });
    });

    expect(accessResult.granted).toBe(true);
    expect(result.current.permissionState).toBe(MICROPHONE_PERMISSION_STATES.GRANTED);
    expect(result.current.selectedDeviceId).toBe('mic-usb');
    expect(stream.tracks[0].stop).not.toHaveBeenCalled();

    // Unmounting must release any active kept stream
    unmount();
    expect(stream.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(stream.tracks[1].stop).toHaveBeenCalledTimes(1);
  });

  test('reportSpeechError updates permissionState for permission/capture errors and keeps granted for no-speech', async () => {
    const permStatus = createMockPermissionStatus('granted');
    navigator.permissions.query.mockResolvedValue(permStatus);

    const { result } = renderHook(() => useMicrophonePermission({ enabled: true }));

    await waitFor(() => {
      expect(result.current.permissionState).toBe(MICROPHONE_PERMISSION_STATES.GRANTED);
    });

    act(() => {
      result.current.reportSpeechError('no-speech');
    });
    expect(result.current.permissionState).toBe(MICROPHONE_PERMISSION_STATES.GRANTED);
    expect(result.current.errorInfo.code).toBe('no-speech');

    act(() => {
      result.current.clearError();
    });
    expect(result.current.errorInfo).toBeNull();

    act(() => {
      result.current.reportSpeechError('not-allowed');
    });
    expect(result.current.permissionState).toBe(MICROPHONE_PERMISSION_STATES.DENIED);
    expect(result.current.errorInfo.code).toBe('not-allowed');
  });

  test('refreshPermission re-queries permission status and updates state', async () => {
    const permStatus = createMockPermissionStatus('denied');
    navigator.permissions.query.mockResolvedValueOnce(permStatus);

    const { result } = renderHook(() => useMicrophonePermission({ enabled: true }));

    await waitFor(() => {
      expect(result.current.permissionState).toBe(MICROPHONE_PERMISSION_STATES.DENIED);
    });

    const updatedStatus = createMockPermissionStatus('granted');
    navigator.permissions.query.mockResolvedValueOnce(updatedStatus);

    await act(async () => {
      await result.current.refreshPermission();
    });

    expect(result.current.permissionState).toBe(MICROPHONE_PERMISSION_STATES.GRANTED);
    expect(result.current.errorInfo).toBeNull();
  });
});
