import { useState, useEffect, useCallback, useRef } from 'react';
import {
  MICROPHONE_PERMISSION_STATES,
  isSecureAudioContext,
  isMicrophoneApiSupported,
  isSpeechRecognitionSupported,
  listAudioInputDevices,
  queryMicrophonePermission,
  requestMicrophoneAccess,
  mapMicrophoneError,
  stopMediaStream,
} from '../utils/microphonePermission';

/**
 * React hook for managing browser microphone permission state, device enumeration,
 * live permission/device change listeners, error mapping, and stream cleanup.
 *
 * @param {object} [options]
 * @param {boolean} [options.enabled=true] - Activates permission queries and listeners when true
 * @returns {object}
 */
export const useMicrophonePermission = ({ enabled = true } = {}) => {
  const [permissionState, setPermissionState] = useState(() =>
    enabled ? MICROPHONE_PERMISSION_STATES.CHECKING : MICROPHONE_PERMISSION_STATES.PROMPT
  );
  const [isRequesting, setIsRequesting] = useState(false);
  const [errorInfo, setErrorInfo] = useState(null);
  const [audioDevices, setAudioDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');

  const activeStreamRef = useRef(null);
  const permissionStatusRef = useRef(null);
  const mountedRef = useRef(true);

  const releaseStream = useCallback(() => {
    if (activeStreamRef.current) {
      stopMediaStream(activeStreamRef.current);
      activeStreamRef.current = null;
    }
  }, []);

  const syncDeviceSelection = useCallback((devices) => {
    const selectableDevices = devices.filter((d) => Boolean(d.deviceId));
    setAudioDevices(selectableDevices);
    setSelectedDeviceId((prev) => {
      if (prev && selectableDevices.some((d) => d.deviceId === prev)) {
        return prev;
      }
      return selectableDevices[0]?.deviceId || '';
    });
  }, []);

  const refreshPermission = useCallback(async () => {
    if (!enabled) return null;

    setPermissionState((prev) =>
      prev === MICROPHONE_PERMISSION_STATES.GRANTED
        ? prev
        : MICROPHONE_PERMISSION_STATES.CHECKING
    );

    const result = await queryMicrophonePermission();
    if (!mountedRef.current) return result;

    setPermissionState(result.state);
    setErrorInfo(result.errorInfo);
    syncDeviceSelection(result.devices);
    return result;
  }, [enabled, syncDeviceSelection]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      releaseStream();
    };
  }, [releaseStream]);

  useEffect(() => {
    if (!enabled) {
      releaseStream();
      return undefined;
    }

    let cancelled = false;
    let statusObj = null;

    const handlePermissionChange = async () => {
      if (cancelled || !mountedRef.current || !statusObj) return;
      const devices = await listAudioInputDevices();
      if (cancelled || !mountedRef.current) return;
      syncDeviceSelection(devices);

      if (statusObj.state === 'granted') {
        setPermissionState(MICROPHONE_PERMISSION_STATES.GRANTED);
        setErrorInfo(null);
      } else if (statusObj.state === 'denied') {
        releaseStream();
        setPermissionState(MICROPHONE_PERMISSION_STATES.DENIED);
        setErrorInfo(mapMicrophoneError('NotAllowedError'));
      } else {
        setPermissionState(MICROPHONE_PERMISSION_STATES.PROMPT);
        setErrorInfo(null);
      }
    };

    const handleDeviceChange = async () => {
      if (cancelled || !mountedRef.current) return;
      const devices = await listAudioInputDevices();
      if (cancelled || !mountedRef.current) return;
      syncDeviceSelection(devices);
    };

    const initialize = async () => {
      const result = await queryMicrophonePermission();
      if (cancelled || !mountedRef.current) return;

      setPermissionState(result.state);
      setErrorInfo(result.errorInfo);
      syncDeviceSelection(result.devices);

      if (result.permissionStatus) {
        statusObj = result.permissionStatus;
        permissionStatusRef.current = statusObj;
        statusObj.addEventListener?.('change', handlePermissionChange);
      }
    };

    initialize();

    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    mediaDevices?.addEventListener?.('devicechange', handleDeviceChange);

    return () => {
      cancelled = true;
      if (statusObj) {
        statusObj.removeEventListener?.('change', handlePermissionChange);
      }
      permissionStatusRef.current = null;
      mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
    };
  }, [enabled, releaseStream, syncDeviceSelection]);

  const requestPermission = useCallback(
    async ({ deviceId = selectedDeviceId, keepStream = false } = {}) => {
      setIsRequesting(true);
      setErrorInfo(null);
      releaseStream();

      try {
        const result = await requestMicrophoneAccess({ deviceId, keepStream });
        if (!mountedRef.current) {
          stopMediaStream(result.stream);
          return result;
        }

        if (keepStream && result.stream) {
          activeStreamRef.current = result.stream;
        }

        setPermissionState(result.state);
        setErrorInfo(result.errorInfo);
        syncDeviceSelection(result.devices);
        return result;
      } finally {
        if (mountedRef.current) {
          setIsRequesting(false);
        }
      }
    },
    [releaseStream, selectedDeviceId, syncDeviceSelection]
  );

  const reportSpeechError = useCallback(
    (speechErrorCode) => {
      if (!speechErrorCode) return;
      const mapped = mapMicrophoneError(speechErrorCode);
      if (
        mapped.state === MICROPHONE_PERMISSION_STATES.DENIED ||
        mapped.state === MICROPHONE_PERMISSION_STATES.BUSY ||
        mapped.state === MICROPHONE_PERMISSION_STATES.UNAVAILABLE
      ) {
        releaseStream();
        setPermissionState(mapped.state);
      }
      setErrorInfo(mapped);
    },
    [releaseStream]
  );

  const clearError = useCallback(() => {
    setErrorInfo(null);
  }, []);

  return {
    permissionState,
    isRequesting,
    errorInfo,
    audioDevices,
    selectedDeviceId,
    setSelectedDeviceId,
    isSupported: isMicrophoneApiSupported(),
    isSecureContext: isSecureAudioContext(),
    isSpeechRecognitionSupported: isSpeechRecognitionSupported(),
    requestPermission,
    refreshPermission,
    reportSpeechError,
    releaseStream,
    clearError,
  };
};

export default useMicrophonePermission;
