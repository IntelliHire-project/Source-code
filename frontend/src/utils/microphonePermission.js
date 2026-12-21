/**
 * Microphone capability detection, permission querying, stream acquisition,
 * and error normalization utilities for Voice Bot mock interviews.
 */

export const MICROPHONE_PERMISSION_STATES = Object.freeze({
  CHECKING: 'checking',
  PROMPT: 'prompt',
  GRANTED: 'granted',
  DENIED: 'denied',
  UNAVAILABLE: 'unavailable',
  BUSY: 'busy',
});

/**
 * Checks whether the current browser context permits microphone access (HTTPS or localhost).
 * @returns {boolean}
 */
export const isSecureAudioContext = () => {
  if (typeof window === 'undefined') return false;
  if (window.isSecureContext) return true;
  const hostname = window.location?.hostname || '';
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
};

/**
 * Checks whether MediaDevices.getUserMedia is supported in the current browser.
 * @returns {boolean}
 */
export const isMicrophoneApiSupported = () =>
  typeof navigator !== 'undefined' &&
  Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');

/**
 * Checks whether the Web SpeechRecognition API is available in the current browser.
 * @returns {boolean}
 */
export const isSpeechRecognitionSupported = () =>
  typeof window !== 'undefined' &&
  Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

/**
 * Stops all tracks on a MediaStream safely.
 * @param {MediaStream|null|undefined} stream
 */
export const stopMediaStream = (stream) => {
  if (!stream || typeof stream.getTracks !== 'function') return;
  stream.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // Ignore already-stopped track errors
    }
  });
};

/**
 * Enumerates available audio input devices.
 * Labels are populated only after microphone permission has been granted.
 * @returns {Promise<Array<{ deviceId: string, label: string, groupId: string }>>}
 */
export const listAudioInputDevices = async () => {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.enumerateDevices !== 'function'
  ) {
    return [];
  }

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((device) => device && device.kind === 'audioinput')
      .map((device, idx) => ({
        deviceId: device.deviceId || '',
        label: device.label || `Microphone ${idx + 1}`,
        groupId: device.groupId || '',
      }));
  } catch {
    return [];
  }
};

/**
 * Maps browser MediaDevices DOMExceptions and SpeechRecognition error codes
 * into normalized permission states and actionable user guidance.
 * @param {Error|string|null|undefined} error
 * @returns {{
 *   state: string,
 *   code: string,
 *   title: string,
 *   message: string,
 *   troubleshootingSteps: string[],
 *   canRetry: boolean
 * }}
 */
export const mapMicrophoneError = (error) => {
  const rawName =
    typeof error === 'string'
      ? error
      : error?.name || error?.error || error?.code || 'UnknownError';
  const normalized = String(rawName).trim();

  switch (normalized) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'not-allowed':
    case 'service-not-allowed':
      return {
        state: MICROPHONE_PERMISSION_STATES.DENIED,
        code: normalized,
        title: 'Microphone Access Blocked',
        message:
          'IntelliHire does not have permission to use your microphone. Please allow microphone access in your browser settings or switch to Text Mode.',
        troubleshootingSteps: [
          'Click the lock or site-settings icon next to the browser address bar.',
          'Set Microphone permission to "Allow" for this site.',
          'Click "Re-check Access" below (or reload the page if prompted by your browser).',
        ],
        canRetry: true,
      };

    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return {
        state: MICROPHONE_PERMISSION_STATES.UNAVAILABLE,
        code: normalized,
        title: 'No Microphone Detected',
        message:
          'No active microphone input device was found. Connect a microphone or headset and try again, or continue in Text Mode.',
        troubleshootingSteps: [
          'Check that your microphone or headset is plugged in or paired via Bluetooth.',
          'Verify the input device is enabled in your OS sound settings.',
          'Click "Re-check Access" after connecting a microphone.',
        ],
        canRetry: true,
      };

    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
    case 'audio-capture':
      return {
        state: MICROPHONE_PERMISSION_STATES.BUSY,
        code: normalized,
        title: 'Microphone Currently Unavailable',
        message:
          'Your microphone could not be started because another application may be using it exclusively or a hardware error occurred.',
        troubleshootingSteps: [
          'Close other video/voice apps (Zoom, Teams, Discord, Meet) using the microphone.',
          'Disconnect and reconnect your audio device if needed.',
          'Click "Retry Microphone" to test access again.',
        ],
        canRetry: true,
      };

    case 'SecurityError':
    case 'InsecureContext':
      return {
        state: MICROPHONE_PERMISSION_STATES.UNAVAILABLE,
        code: normalized,
        title: 'Secure Connection Required',
        message:
          'Browser security policies require HTTPS (or localhost) to access your microphone. You can still complete this interview in Text Mode.',
        troubleshootingSteps: [
          'Open IntelliHire over HTTPS or localhost.',
          'Or switch to Text Mode to type your responses directly.',
        ],
        canRetry: false,
      };

    case 'UnsupportedBrowser':
      return {
        state: MICROPHONE_PERMISSION_STATES.UNAVAILABLE,
        code: normalized,
        title: 'Microphone Capture Unsupported',
        message:
          'This browser does not support audio capture APIs. Please use a modern Chrome, Edge, or Firefox browser, or switch to Text Mode.',
        troubleshootingSteps: [
          'Switch to a recent version of Chrome, Edge, or Firefox.',
          'Or use Text Mode to write and submit your responses.',
        ],
        canRetry: false,
      };

    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return {
        state: MICROPHONE_PERMISSION_STATES.BUSY,
        code: normalized,
        title: 'Selected Microphone Unavailable',
        message:
          'The selected microphone device is no longer available. Switching back to your default microphone may resolve this.',
        troubleshootingSteps: [
          'Select a different microphone from the device dropdown.',
          'Click "Retry Microphone" to grant access.',
        ],
        canRetry: true,
      };

    case 'no-speech':
      return {
        state: MICROPHONE_PERMISSION_STATES.GRANTED,
        code: normalized,
        title: 'No Speech Detected',
        message:
          'Your microphone is enabled, but no speech was detected. Check that your mic is not hardware-muted and speak clearly.',
        troubleshootingSteps: [
          'Verify your headset/mic hardware mute switch is off.',
          'Click "Start Recording" again when ready to speak.',
        ],
        canRetry: true,
      };

    case 'network':
      return {
        state: MICROPHONE_PERMISSION_STATES.GRANTED,
        code: normalized,
        title: 'Speech Recognition Network Issue',
        message:
          'Speech transcription lost network connectivity briefly. Your microphone access is still enabled; you can retry or type directly.',
        troubleshootingSteps: [
          'Check your internet connection and click "Start Recording" again.',
          'You can also type or edit your answer directly in the transcript box.',
        ],
        canRetry: true,
      };

    default:
      return {
        state: MICROPHONE_PERMISSION_STATES.BUSY,
        code: normalized,
        title: 'Microphone Access Issue',
        message:
          error?.message ||
          'Could not initialize your microphone. Please check permissions and device settings, or continue in Text Mode.',
        troubleshootingSteps: [
          'Verify microphone permissions in your browser address bar.',
          'Ensure no other app is locking the microphone.',
        ],
        canRetry: true,
      };
  }
};

/**
 * Queries current microphone permission status without triggering a user prompt.
 * Falls back gracefully on browsers where navigator.permissions.query({ name: 'microphone' })
 * is unsupported (e.g. older Safari / Firefox configurations).
 * @returns {Promise<{
 *   state: string,
 *   permissionStatus: PermissionStatus|null,
 *   devices: Array<{ deviceId: string, label: string, groupId: string }>,
 *   errorInfo: object|null
 * }>}
 */
export const queryMicrophonePermission = async () => {
  if (!isSecureAudioContext()) {
    return {
      state: MICROPHONE_PERMISSION_STATES.UNAVAILABLE,
      permissionStatus: null,
      devices: [],
      errorInfo: mapMicrophoneError('InsecureContext'),
    };
  }

  if (!isMicrophoneApiSupported()) {
    return {
      state: MICROPHONE_PERMISSION_STATES.UNAVAILABLE,
      permissionStatus: null,
      devices: [],
      errorInfo: mapMicrophoneError('UnsupportedBrowser'),
    };
  }

  const devices = await listAudioInputDevices();
  let permissionStatus = null;
  let state = MICROPHONE_PERMISSION_STATES.PROMPT;

  if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
    try {
      permissionStatus = await navigator.permissions.query({ name: 'microphone' });
      if (permissionStatus?.state === 'granted') {
        state = MICROPHONE_PERMISSION_STATES.GRANTED;
      } else if (permissionStatus?.state === 'denied') {
        state = MICROPHONE_PERMISSION_STATES.DENIED;
      } else {
        state = MICROPHONE_PERMISSION_STATES.PROMPT;
      }
    } catch {
      // Permissions API doesn't support 'microphone' in some browsers; infer from device labels if present
      const hasLabeledAudioInput = devices.some((d) => Boolean(d.label) && !/^Microphone \d+$/.test(d.label));
      state = hasLabeledAudioInput
        ? MICROPHONE_PERMISSION_STATES.GRANTED
        : MICROPHONE_PERMISSION_STATES.PROMPT;
    }
  }

  if (state === MICROPHONE_PERMISSION_STATES.DENIED) {
    return {
      state,
      permissionStatus,
      devices,
      errorInfo: mapMicrophoneError('NotAllowedError'),
    };
  }

  return {
    state,
    permissionStatus,
    devices,
    errorInfo: null,
  };
};

/**
 * Requests microphone access via navigator.mediaDevices.getUserMedia.
 * Stops probe tracks immediately unless keepStream is true.
 * @param {object} [options]
 * @param {string} [options.deviceId]
 * @param {boolean} [options.keepStream=false]
 * @returns {Promise<{
 *   granted: boolean,
 *   state: string,
 *   stream: MediaStream|null,
 *   devices: Array<{ deviceId: string, label: string, groupId: string }>,
 *   errorInfo: object|null
 * }>}
 */
export const requestMicrophoneAccess = async ({ deviceId = '', keepStream = false } = {}) => {
  if (!isSecureAudioContext()) {
    return {
      granted: false,
      state: MICROPHONE_PERMISSION_STATES.UNAVAILABLE,
      stream: null,
      devices: [],
      errorInfo: mapMicrophoneError('InsecureContext'),
    };
  }

  if (!isMicrophoneApiSupported()) {
    return {
      granted: false,
      state: MICROPHONE_PERMISSION_STATES.UNAVAILABLE,
      stream: null,
      devices: [],
      errorInfo: mapMicrophoneError('UnsupportedBrowser'),
    };
  }

  const normalizedDeviceId =
    typeof deviceId === 'string' && deviceId.trim() && deviceId !== 'default'
      ? deviceId.trim()
      : '';

  const baseAudioConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };

  const audioConstraints = normalizedDeviceId
    ? { ...baseAudioConstraints, deviceId: { exact: normalizedDeviceId } }
    : baseAudioConstraints;

  let stream = null;
  try {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    } catch (firstErr) {
      const errName = firstErr?.name || '';
      if (
        normalizedDeviceId &&
        (errName === 'OverconstrainedError' || errName === 'ConstraintNotSatisfiedError')
      ) {
        // Fall back to the browser's default microphone if the previously selected device is gone
        stream = await navigator.mediaDevices.getUserMedia({ audio: baseAudioConstraints });
      } else {
        throw firstErr;
      }
    }

    const devices = await listAudioInputDevices();

    if (!keepStream) {
      stopMediaStream(stream);
      stream = null;
    }

    return {
      granted: true,
      state: MICROPHONE_PERMISSION_STATES.GRANTED,
      stream,
      devices,
      errorInfo: null,
    };
  } catch (err) {
    stopMediaStream(stream);
    const mapped = mapMicrophoneError(err);
    const devices = await listAudioInputDevices();
    return {
      granted: false,
      state: mapped.state,
      stream: null,
      devices,
      errorInfo: mapped,
    };
  }
};

/**
 * Returns UI badge label, tone, and concise status summary for a permission state.
 * @param {string} state
 * @param {object|null} [errorInfo]
 * @returns {{ label: string, tone: 'success'|'warning'|'danger'|'neutral', summary: string }}
 */
export const getMicrophonePermissionMeta = (state, errorInfo = null) => {
  switch (state) {
    case MICROPHONE_PERMISSION_STATES.GRANTED:
      return {
        label: 'Microphone Ready',
        tone: 'success',
        summary: 'Microphone access is enabled and ready for voice capture.',
      };
    case MICROPHONE_PERMISSION_STATES.DENIED:
      return {
        label: 'Microphone Blocked',
        tone: 'danger',
        summary:
          errorInfo?.message ||
          'Microphone permission is blocked in your browser settings.',
      };
    case MICROPHONE_PERMISSION_STATES.BUSY:
      return {
        label: 'Microphone Busy',
        tone: 'warning',
        summary:
          errorInfo?.message ||
          'Microphone could not be opened. Another app may be using it.',
      };
    case MICROPHONE_PERMISSION_STATES.UNAVAILABLE:
      return {
        label: 'Microphone Unavailable',
        tone: 'danger',
        summary:
          errorInfo?.message ||
          'No accessible microphone was detected in this browser environment.',
      };
    case MICROPHONE_PERMISSION_STATES.CHECKING:
      return {
        label: 'Checking Microphone...',
        tone: 'neutral',
        summary: 'Checking browser microphone permissions and audio input devices.',
      };
    case MICROPHONE_PERMISSION_STATES.PROMPT:
    default:
      return {
        label: 'Permission Required',
        tone: 'warning',
        summary: 'Allow microphone access so the AI Voice Bot can hear your responses.',
      };
  }
};
