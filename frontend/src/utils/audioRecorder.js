import { isMicrophoneApiSupported } from './microphonePermission';

const PREFERRED_AUDIO_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
];

export const AUDIO_RECORDING_STATES = Object.freeze({
  IDLE: 'idle',
  STARTING: 'starting',
  RECORDING: 'recording',
  PAUSED: 'paused',
  STOPPING: 'stopping',
});

/**
 * Checks whether browser audio recording via MediaRecorder + MediaDevices is supported.
 * @returns {boolean}
 */
export const isAudioRecordingSupported = () =>
  typeof window !== 'undefined' &&
  typeof window.MediaRecorder !== 'undefined' &&
  isMicrophoneApiSupported();

/**
 * Selects the best supported audio MIME type for MediaRecorder in the current browser.
 * Returns an empty string if none of the preferred types report support so the browser
 * can choose its default container/codec.
 * @returns {string}
 */
export const getSupportedAudioMimeType = () => {
  if (
    typeof window === 'undefined' ||
    typeof window.MediaRecorder === 'undefined' ||
    typeof window.MediaRecorder.isTypeSupported !== 'function'
  ) {
    return '';
  }

  for (const mimeType of PREFERRED_AUDIO_MIME_TYPES) {
    try {
      if (window.MediaRecorder.isTypeSupported(mimeType)) {
        return mimeType;
      }
    } catch {
      // Ignore probe errors for unsupported codec strings
    }
  }
  return '';
};

/**
 * Formats recording duration in milliseconds into MM:SS.
 * @param {number} durationMs
 * @returns {string}
 */
export const formatRecordingDuration = (durationMs) => {
  const totalSeconds = Math.max(0, Math.floor((Number(durationMs) || 0) / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

/**
 * Formats a byte size into a readable KB/MB label.
 * @param {number} bytes
 * @returns {string}
 */
export const formatAudioSize = (bytes) => {
  const size = Math.max(0, Number(bytes) || 0);
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

/**
 * Extracts a short human-readable format badge from an audio MIME type.
 * @param {string} mimeType
 * @returns {string}
 */
export const getAudioFormatLabel = (mimeType = '') => {
  const lower = String(mimeType || '').toLowerCase();
  if (lower.includes('webm')) return 'WEBM';
  if (lower.includes('ogg')) return 'OGG';
  if (lower.includes('mp4') || lower.includes('m4a')) return 'MP4';
  if (lower.includes('wav')) return 'WAV';
  return 'AUDIO';
};

/**
 * Safely revokes an Object URL created for an audio Blob.
 * @param {string|null|undefined} url
 */
export const revokeAudioUrl = (url) => {
  if (!url || typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') {
    return;
  }
  try {
    URL.revokeObjectURL(url);
  } catch {
    // Ignore already-revoked URLs
  }
};

/**
 * Samples real-time microphone frequency levels using the Web Audio API AnalyserNode
 * to drive live waveform visualizations while recording.
 *
 * @param {MediaStream} stream
 * @param {object} [options]
 * @param {number} [options.barCount=5]
 * @param {(levels: number[]) => void} [options.onLevels]
 * @returns {() => void} Cleanup function that stops sampling and closes the AudioContext
 */
export const createAudioLevelSampler = (stream, { barCount = 5, onLevels } = {}) => {
  if (typeof window === 'undefined' || !stream || typeof onLevels !== 'function') {
    return () => {};
  }

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    return () => {};
  }

  let audioContext = null;
  let sourceNode = null;
  let analyser = null;
  let rafId = null;
  let stopped = false;

  try {
    audioContext = new AudioContextClass();
    sourceNode = audioContext.createMediaStreamSource(stream);
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 64;
    analyser.smoothingTimeConstant = 0.75;
    sourceNode.connect(analyser);

    const frequencyData = new Uint8Array(analyser.frequencyBinCount);
    const usableBins = Math.max(barCount, Math.min(frequencyData.length, 20));
    const binsPerBar = Math.max(1, Math.floor(usableBins / barCount));

    const sample = () => {
      if (stopped || !analyser) return;
      analyser.getByteFrequencyData(frequencyData);

      const nextLevels = [];
      for (let i = 0; i < barCount; i += 1) {
        const start = i * binsPerBar;
        let sum = 0;
        for (let j = 0; j < binsPerBar; j += 1) {
          sum += frequencyData[start + j] || 0;
        }
        const avg = sum / binsPerBar / 255;
        nextLevels.push(Number(Math.max(0.2, Math.min(1, avg * 1.45 + 0.2)).toFixed(2)));
      }

      onLevels(nextLevels);
      rafId = window.requestAnimationFrame(sample);
    };

    if (audioContext.state === 'suspended' && typeof audioContext.resume === 'function') {
      audioContext.resume().catch(() => {});
    }

    rafId = window.requestAnimationFrame(sample);
  } catch {
    // Web Audio metering is progressive enhancement; ignore unsupported audio graph errors
  }

  return () => {
    stopped = true;
    if (rafId !== null && typeof window !== 'undefined' && window.cancelAnimationFrame) {
      window.cancelAnimationFrame(rafId);
    }
    try {
      sourceNode?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    try {
      analyser?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    if (audioContext && audioContext.state !== 'closed' && typeof audioContext.close === 'function') {
      audioContext.close().catch(() => {});
    }
  };
};
