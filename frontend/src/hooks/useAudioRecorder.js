import { useState, useEffect, useCallback, useRef } from 'react';
import {
  AUDIO_RECORDING_STATES,
  isAudioRecordingSupported,
  getSupportedAudioMimeType,
  createAudioLevelSampler,
  revokeAudioUrl,
} from '../utils/audioRecorder';

const DEFAULT_LEVELS = [0.25, 0.25, 0.25, 0.25, 0.25];

/**
 * React hook for recording candidate voice answers per question using MediaRecorder,
 * computing live microphone waveform levels, tracking recording duration with pause/resume,
 * and managing Object URL lifecycles cleanly.
 *
 * @param {object} params
 * @param {Function} params.requestPermission - From useMicrophonePermission
 * @param {Function} params.releaseStream - From useMicrophonePermission
 * @param {string} [params.selectedDeviceId=''] - Selected audioinput deviceId
 * @returns {object}
 */
export const useAudioRecorder = ({
  requestPermission,
  releaseStream,
  selectedDeviceId = '',
} = {}) => {
  const [recordingState, setRecordingState] = useState(AUDIO_RECORDING_STATES.IDLE);
  const [recordingDurationMs, setRecordingDurationMs] = useState(0);
  const [audioLevels, setAudioLevels] = useState(DEFAULT_LEVELS);
  const [recordingsByQuestion, setRecordingsByQuestion] = useState({});
  const [recorderError, setRecorderError] = useState(null);

  const mediaRecorderRef = useRef(null);
  const activeQuestionIndexRef = useRef(0);
  const chunksRef = useRef([]);
  const stopSamplerRef = useRef(null);
  const durationTimerRef = useRef(null);
  const accumulatedMsRef = useRef(0);
  const segmentStartedAtRef = useRef(null);
  const stopResolverRef = useRef(null);
  const recordingsRef = useRef(recordingsByQuestion);
  const mountedRef = useRef(true);

  useEffect(() => {
    recordingsRef.current = recordingsByQuestion;
  }, [recordingsByQuestion]);

  const stopDurationTicker = useCallback(() => {
    if (durationTimerRef.current) {
      clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
  }, []);

  const startDurationTicker = useCallback(() => {
    stopDurationTicker();
    segmentStartedAtRef.current = Date.now();
    durationTimerRef.current = setInterval(() => {
      if (!mountedRef.current || segmentStartedAtRef.current === null) return;
      const elapsed = accumulatedMsRef.current + (Date.now() - segmentStartedAtRef.current);
      setRecordingDurationMs(elapsed);
    }, 250);
  }, [stopDurationTicker]);

  const cleanupActiveCapture = useCallback(() => {
    stopDurationTicker();
    if (stopSamplerRef.current) {
      try {
        stopSamplerRef.current();
      } catch {
        // Ignore cleanup errors
      }
      stopSamplerRef.current = null;
    }
    if (typeof releaseStream === 'function') {
      releaseStream();
    }
    if (mountedRef.current) {
      setAudioLevels(DEFAULT_LEVELS);
    }
  }, [releaseStream, stopDurationTicker]);

  const clearRecording = useCallback((questionIndex) => {
    const key = String(questionIndex);
    setRecordingsByQuestion((prev) => {
      const existing = prev[key];
      if (!existing) return prev;
      revokeAudioUrl(existing.url);
      const next = { ...prev };
      delete next[key];
      recordingsRef.current = next;
      return next;
    });
  }, []);

  const clearAllRecordings = useCallback(() => {
    Object.values(recordingsRef.current).forEach((rec) => {
      revokeAudioUrl(rec?.url);
    });
    recordingsRef.current = {};
    if (mountedRef.current) {
      setRecordingsByQuestion({});
    }
  }, []);

  const clearRecorderError = useCallback(() => {
    setRecorderError(null);
  }, []);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      cleanupActiveCapture();
      if (mountedRef.current) {
        setRecordingState(AUDIO_RECORDING_STATES.IDLE);
      }
      return Promise.resolve(null);
    }

    if (segmentStartedAtRef.current !== null) {
      accumulatedMsRef.current += Date.now() - segmentStartedAtRef.current;
      segmentStartedAtRef.current = null;
    }

    if (mountedRef.current) {
      setRecordingState(AUDIO_RECORDING_STATES.STOPPING);
    }

    return new Promise((resolve) => {
      stopResolverRef.current = resolve;
      try {
        recorder.stop();
      } catch {
        stopResolverRef.current = null;
        mediaRecorderRef.current = null;
        cleanupActiveCapture();
        if (mountedRef.current) {
          setRecordingState(AUDIO_RECORDING_STATES.IDLE);
        }
        resolve(null);
      }
    });
  }, [cleanupActiveCapture]);

  const startRecording = useCallback(
    async (questionIndex = 0) => {
      if (
        recordingState === AUDIO_RECORDING_STATES.STARTING ||
        recordingState === AUDIO_RECORDING_STATES.RECORDING ||
        recordingState === AUDIO_RECORDING_STATES.PAUSED
      ) {
        return { started: false, stream: null };
      }

      setRecorderError(null);

      if (!isAudioRecordingSupported()) {
        setRecorderError({
          title: 'Audio Recording Unsupported',
          message:
            'Your browser does not support MediaRecorder audio capture. You can still type your answer below.',
        });
        return { started: false, stream: null };
      }

      if (typeof requestPermission !== 'function') {
        return { started: false, stream: null };
      }

      setRecordingState(AUDIO_RECORDING_STATES.STARTING);

      const accessResult = await requestPermission({
        deviceId: selectedDeviceId,
        keepStream: true,
      });

      if (!mountedRef.current) {
        releaseStream?.();
        return { started: false, stream: null };
      }

      if (!accessResult?.granted || !accessResult?.stream) {
        setRecordingState(AUDIO_RECORDING_STATES.IDLE);
        return { started: false, stream: null };
      }

      const stream = accessResult.stream;
      const qKey = String(questionIndex);
      activeQuestionIndexRef.current = questionIndex;
      chunksRef.current = [];
      accumulatedMsRef.current = 0;
      setRecordingDurationMs(0);

      try {
        const preferredMimeType = getSupportedAudioMimeType();
        const recorderOptions = preferredMimeType ? { mimeType: preferredMimeType } : undefined;
        const recorder = new window.MediaRecorder(stream, recorderOptions);

        recorder.ondataavailable = (event) => {
          if (event?.data && event.data.size > 0) {
            chunksRef.current.push(event.data);
          }
        };

        recorder.onerror = () => {
          mediaRecorderRef.current = null;
          chunksRef.current = [];
          cleanupActiveCapture();
          if (mountedRef.current) {
            setRecordingState(AUDIO_RECORDING_STATES.IDLE);
            setRecorderError({
              title: 'Audio Capture Interrupted',
              message:
                'An audio recording error occurred. Please check your microphone connection and try recording again.',
            });
          }
          if (stopResolverRef.current) {
            stopResolverRef.current(null);
            stopResolverRef.current = null;
          }
        };

        recorder.onstop = () => {
          const finalDurationMs = Math.max(
            0,
            accumulatedMsRef.current +
              (segmentStartedAtRef.current !== null ? Date.now() - segmentStartedAtRef.current : 0)
          );
          segmentStartedAtRef.current = null;

          const resolvedMimeType =
            recorder.mimeType || preferredMimeType || chunksRef.current[0]?.type || 'audio/webm';
          const recordedBlob =
            chunksRef.current.length > 0
              ? new Blob(chunksRef.current, { type: resolvedMimeType })
              : null;

          chunksRef.current = [];
          mediaRecorderRef.current = null;
          cleanupActiveCapture();

          let savedEntry = null;
          if (recordedBlob && recordedBlob.size > 0 && typeof URL !== 'undefined') {
            const audioUrl = URL.createObjectURL(recordedBlob);
            savedEntry = {
              blob: recordedBlob,
              url: audioUrl,
              mimeType: resolvedMimeType,
              sizeBytes: recordedBlob.size,
              durationMs: finalDurationMs,
              createdAt: new Date().toISOString(),
            };

            if (mountedRef.current) {
              setRecordingsByQuestion((prev) => {
                if (prev[qKey]?.url) {
                  revokeAudioUrl(prev[qKey].url);
                }
                const next = { ...prev, [qKey]: savedEntry };
                recordingsRef.current = next;
                return next;
              });
            } else {
              revokeAudioUrl(audioUrl);
              savedEntry = null;
            }
          }

          if (mountedRef.current) {
            setRecordingDurationMs(finalDurationMs);
            setRecordingState(AUDIO_RECORDING_STATES.IDLE);
          }

          if (stopResolverRef.current) {
            stopResolverRef.current(savedEntry);
            stopResolverRef.current = null;
          }
        };

        // Stop cleanly if the physical microphone disconnects mid-recording
        stream.getAudioTracks?.().forEach((track) => {
          track.onended = () => {
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
              if (mountedRef.current) {
                setRecorderError({
                  title: 'Microphone Disconnected',
                  message:
                    'Your microphone disconnected while recording. Any audio captured before disconnect has been saved.',
                });
              }
              stopRecording();
            }
          };
        });

        stopSamplerRef.current = createAudioLevelSampler(stream, {
          barCount: 5,
          onLevels: (levels) => {
            if (mountedRef.current) {
              setAudioLevels(levels);
            }
          },
        });

        mediaRecorderRef.current = recorder;
        recorder.start(250);
        startDurationTicker();
        setRecordingState(AUDIO_RECORDING_STATES.RECORDING);

        return { started: true, stream };
      } catch (err) {
        cleanupActiveCapture();
        setRecordingState(AUDIO_RECORDING_STATES.IDLE);
        setRecorderError({
          title: 'Could Not Start Audio Recording',
          message:
            err?.message ||
            'Failed to initialize browser audio recording. Please try again or type your response.',
        });
        return { started: false, stream: null };
      }
    },
    [
      cleanupActiveCapture,
      recordingState,
      releaseStream,
      requestPermission,
      selectedDeviceId,
      startDurationTicker,
      stopRecording,
    ]
  );

  const pauseRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== 'recording' || typeof recorder.pause !== 'function') {
      return false;
    }

    try {
      recorder.pause();
      if (segmentStartedAtRef.current !== null) {
        accumulatedMsRef.current += Date.now() - segmentStartedAtRef.current;
        segmentStartedAtRef.current = null;
      }
      stopDurationTicker();
      setRecordingDurationMs(accumulatedMsRef.current);
      setAudioLevels(DEFAULT_LEVELS);
      setRecordingState(AUDIO_RECORDING_STATES.PAUSED);
      return true;
    } catch {
      return false;
    }
  }, [stopDurationTicker]);

  const resumeRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== 'paused' || typeof recorder.resume !== 'function') {
      return false;
    }

    try {
      recorder.resume();
      startDurationTicker();
      setRecordingState(AUDIO_RECORDING_STATES.RECORDING);
      return true;
    } catch {
      return false;
    }
  }, [startDurationTicker]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopDurationTicker();
      if (stopSamplerRef.current) {
        try {
          stopSamplerRef.current();
        } catch {
          // Ignore sampler cleanup errors
        }
        stopSamplerRef.current = null;
      }
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.ondataavailable = null;
          recorder.onstop = null;
          recorder.onerror = null;
          recorder.stop();
        } catch {
          // Ignore stop errors on unmount
        }
      }
      mediaRecorderRef.current = null;
      releaseStream?.();
      Object.values(recordingsRef.current).forEach((rec) => {
        revokeAudioUrl(rec?.url);
      });
      recordingsRef.current = {};
    };
  }, [releaseStream, stopDurationTicker]);

  const isRecording = recordingState === AUDIO_RECORDING_STATES.RECORDING;
  const isPaused = recordingState === AUDIO_RECORDING_STATES.PAUSED;
  const isActive =
    recordingState === AUDIO_RECORDING_STATES.RECORDING ||
    recordingState === AUDIO_RECORDING_STATES.PAUSED;

  return {
    recordingState,
    isRecording,
    isPaused,
    isActive,
    isStarting: recordingState === AUDIO_RECORDING_STATES.STARTING,
    recordingDurationMs,
    audioLevels,
    recordingsByQuestion,
    recorderError,
    isSupported: isAudioRecordingSupported(),
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    clearRecording,
    clearAllRecordings,
    clearRecorderError,
  };
};

export default useAudioRecorder;
