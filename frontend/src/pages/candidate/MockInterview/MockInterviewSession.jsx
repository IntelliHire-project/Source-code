import React, { useState, useEffect, useContext, useRef } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import {
  Clock,
  CheckCircle2,
  MessageSquare,
  HelpCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  X,
  Mic,
  MicOff,
  ShieldAlert,
  Sparkles,
  Send,
  Volume2,
  VolumeX,
  RefreshCw,
  Save,
  SkipForward,
  Trash2,
  Pause,
  Play,
  Square,
  AlertTriangle,
} from 'lucide-react';
import {
  startMockInterviewSession,
  getMockInterviewSessionById,
  saveMockInterviewSessionProgress,
  captureMockInterviewResponse,
  saveMockInterviewResponses,
  clearMockInterviewResponse,
  transcribeMockInterviewAudio,
  processMockInterviewTranscript,
  synthesizeMockInterviewSpeech,
  syncMockInterviewSessionTimer,
  submitMockInterviewSessionTurn,
  requestMockInterviewSessionHint,
  completeMockInterviewSession,
  abandonMockInterviewSession,
  loadJdQuestionsIntoSession,
  generateMockInterviewQuestions,
} from '../../../api/mockInterviewApi';
import {
  MAX_RESPONSE_CHARS,
  MIN_RECOMMENDED_WORDS,
  sanitizeTextResponse,
  analyzeTextResponse,
  buildInitialResponseRecords,
  updateQuestionResponseRecord,
  computeResponseCaptureSummary,
  getCaptureStatusMeta,
  saveLocalResponseDraft,
  loadLocalResponseDraft,
  clearLocalResponseDraft,
} from '../../../utils/mockInterviewResponseCapture';
import {
  TIMER_GRACE_EXTENSION_SECONDS,
  computeTotalSessionTimeLimit,
  formatTimerClock,
  getTimerPhase,
  getQuestionPaceStatus,
} from '../../../utils/mockInterviewTimer';
import { useMicrophonePermission } from '../../../hooks/useMicrophonePermission';
import {
  MICROPHONE_PERMISSION_STATES,
  getMicrophonePermissionMeta,
} from '../../../utils/microphonePermission';
import { useAudioRecorder } from '../../../hooks/useAudioRecorder';
import {
  formatRecordingDuration,
  formatAudioSize,
  getAudioFormatLabel,
} from '../../../utils/audioRecorder';
import './MockInterviewSession.css';

const DEFAULT_SESSION_QUESTIONS = [
  {
    id: 1,
    category: 'Technical Architecture',
    question: 'Design a scalable rate limiter for a high-traffic microservices API. Explain the differences between Token Bucket and Leaky Bucket algorithms and how you handle distributed redis lock contention.',
    hint: 'Focus on request rate, algorithm trade-offs, distributed lock strategies, and failure fallback modes.',
  },
  {
    id: 2,
    category: 'Scenario Based',
    question: 'How would you approach a situation where a key project stakeholder suddenly changes the priority of a feature that is already 80% complete, potentially delaying the launch by two weeks?',
    hint: 'Structure your answer using the STAR method (Situation, Task, Action, Result). Focus on communication, trade-off analysis, and team morale.',
  },
  {
    id: 3,
    category: 'System Performance',
    question: 'An enterprise API endpoint has seen response latency degrade from 120ms to 4.2 seconds under heavy load. Walk us through your systematic step-by-step diagnostic and troubleshooting workflow.',
    hint: 'Detail APM metrics (CPU, Memory, DB connection pool), slow query logs, thread dumps, and caching strategies.',
  },
  {
    id: 4,
    category: 'Data Engineering',
    question: 'Implement an LRU Cache supporting O(1) time complexity for get and put operations using a Doubly Linked List and Hash Map under high concurrency.',
    hint: 'Detail thread safety mechanisms, lock granularity (ReentrantLock vs ConcurrentHashMap), and memory eviction policies.',
  },
  {
    id: 5,
    category: 'Security & Auth',
    question: 'Discuss OAuth2.0 vs JWT authentication architecture for multi-tenant microservices. How do you implement zero-downtime token revocation and refresh token rotation safely?',
    hint: 'Cover key pair rotation, token blacklisting in Redis, token payload security, and CORS headers.',
  },
  {
    id: 6,
    category: 'Leadership & Conflict',
    question: 'Describe a time when two senior engineers on your team strongly disagreed on system architecture choice. How did you facilitate alignment and ensure delivery without compromising quality?',
    hint: 'Focus on objective evaluation criteria, proof-of-concept benchmarks, team consensus building, and accountability.',
  },
];

const ACTIVE_SESSION_STORAGE_KEY = 'mock_interview_active_session_id';

const normalizeQuestionItem = (q, idx) => ({
  ...q,
  id: q?.id ?? idx + 1,
  number: q?.number ?? idx + 1,
  title: q?.title || `Question ${idx + 1}`,
  category: q?.category || q?.topic || 'Core Competency',
  topic: q?.topic || q?.category || 'Core Competency',
  difficulty: q?.difficulty || null,
  duration: q?.duration || null,
  jdReference: q?.jdReference || null,
  question: (q?.question || q?.description || '').trim(),
  description: (q?.description || q?.question || '').trim(),
  hint: q?.hint || 'Structure your answer with concrete examples and trade-offs.',
});

const buildEmptyResponses = (questions) => {
  const initialMap = {};
  (Array.isArray(questions) ? questions : []).forEach((_, idx) => {
    initialMap[idx] = '';
  });
  return initialMap;
};

const readCachedJdSessionContext = () => {
  if (typeof sessionStorage === 'undefined') {
    return {
      jobDescription: '',
      jdAnalysis: null,
      selectedRole: null,
      cachedQuestions: null,
    };
  }
  let jobDescription = '';
  let jdAnalysis = null;
  let selectedRole = null;
  let cachedQuestions = null;

  try {
    jobDescription = (sessionStorage.getItem('mock_interview_job_description') || '').trim();
  } catch {}
  try {
    const rawAnalysis = sessionStorage.getItem('mock_interview_jd_analysis');
    if (rawAnalysis) jdAnalysis = JSON.parse(rawAnalysis);
  } catch {}
  try {
    const rawRole = sessionStorage.getItem('mock_interview_selected_role');
    if (rawRole) selectedRole = JSON.parse(rawRole);
  } catch {}
  try {
    const rawQuestions = sessionStorage.getItem('mock_interview_generated_questions');
    if (rawQuestions) {
      const parsed = JSON.parse(rawQuestions);
      if (Array.isArray(parsed?.questions) && parsed.questions.length > 0) {
        const matchesRole =
          !selectedRole?.roleId || !parsed?.roleId || parsed.roleId === selectedRole.roleId;
        const matchesJd =
          !jobDescription || !parsed?.jobDescription || parsed.jobDescription === jobDescription;
        if (matchesRole && matchesJd) {
          cachedQuestions = parsed.questions.map(normalizeQuestionItem);
        }
      }
    }
  } catch {}

  return { jobDescription, jdAnalysis, selectedRole, cachedQuestions };
};

export default function MockInterviewSession() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const pageCtx = useContext(CandidatePageContext);

  useEffect(() => {
    if (pageCtx?.setPageLabel) {
      pageCtx.setPageLabel('MOCK INTERVIEWS');
    }
  }, [pageCtx]);

  const hasExplicitQuestions =
    Array.isArray(location.state?.questionsList) && location.state.questionsList.length > 0;
  const cachedContext = readCachedJdSessionContext();

  let storedActiveSessionId = null;
  try {
    storedActiveSessionId =
      !hasExplicitQuestions && typeof sessionStorage !== 'undefined'
        ? sessionStorage.getItem(ACTIVE_SESSION_STORAGE_KEY)
        : null;
  } catch {}

  const resumeSessionId =
    location.state?.sessionId || searchParams.get('sessionId') || storedActiveSessionId || null;
  const initialRoleId = location.state?.roleId || cachedContext.selectedRole?.roleId || null;
  const initialCategory = location.state?.category || cachedContext.selectedRole?.category || null;
  const initialJobDescription =
    (location.state?.jobDescription || cachedContext.jobDescription || '').trim();
  const initialJdAnalysis = location.state?.jdAnalysis || cachedContext.jdAnalysis || null;
  const initialRoleTitle =
    location.state?.roleTitle ||
    (cachedContext.selectedRole?.roleTitle
      ? `${cachedContext.selectedRole.roleTitle} Interview`
      : initialJdAnalysis?.detectedRole
        ? `${initialJdAnalysis.detectedRole} Interview`
        : 'Technical Strategy Lead Interview');
  const initialCandidateName = location.state?.candidateName || 'Candidate';
  const initialMode = location.state?.interviewMode || 'text';

  const resolvedStartingQuestions = hasExplicitQuestions
    ? location.state.questionsList.map(normalizeQuestionItem)
    : cachedContext.cachedQuestions || DEFAULT_SESSION_QUESTIONS;
  const hasSeededJdQuestions = hasExplicitQuestions || Boolean(cachedContext.cachedQuestions);
  const initialIndex = location.state?.startIndex ?? 0;

  const [sessionId, setSessionId] = useState(null);
  const [sessionCode, setSessionCode] = useState(null);
  const [roleId, setRoleId] = useState(initialRoleId);
  const [roleTitle, setRoleTitle] = useState(initialRoleTitle);
  const [jobDescription, setJobDescription] = useState(initialJobDescription);
  const [jdAnalysis, setJdAnalysis] = useState(initialJdAnalysis);
  const [candidateName, setCandidateName] = useState(initialCandidateName);
  const [interviewMode, setInterviewMode] = useState(initialMode);
  const [persona, setPersona] = useState(location.state?.persona || 'balanced');
  const [questionsList, setQuestionsList] = useState(resolvedStartingQuestions);
  const [currentIndex, setCurrentIndex] = useState(
    initialIndex >= 0 && initialIndex < resolvedStartingQuestions.length ? initialIndex : 0
  );
  const [responses, setResponses] = useState(() => buildEmptyResponses(resolvedStartingQuestions));
  const [responseRecords, setResponseRecords] = useState(() =>
    buildInitialResponseRecords(resolvedStartingQuestions)
  );
  const [questionTimers, setQuestionTimers] = useState({});

  const [isInitializing, setIsInitializing] = useState(false);
  const [isLoadingJdQuestions, setIsLoadingJdQuestions] = useState(false);
  const [isAutoSaving, setIsAutoSaving] = useState(false);
  const [isCapturingResponse, setIsCapturingResponse] = useState(false);
  const [saveLabel, setSaveLabel] = useState('Ready to capture');
  const [lastCapturedAt, setLastCapturedAt] = useState(null);
  const [captureFeedbackError, setCaptureFeedbackError] = useState(null);
  const [showHintModal, setShowHintModal] = useState(false);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [isSubmittingFinal, setIsSubmittingFinal] = useState(false);

  const [agentTurn, setAgentTurn] = useState(null);
  const [isAgentResponding, setIsAgentResponding] = useState(false);
  const [agentError, setAgentError] = useState(null);

  const [aiHint, setAiHint] = useState(null);
  const [isLoadingHint, setIsLoadingHint] = useState(false);

  const [isBotSpeaking, setIsBotSpeaking] = useState(false);
  const [isSynthesizingSpeech, setIsSynthesizingSpeech] = useState(false);
  const [activeSpeechTarget, setActiveSpeechTarget] = useState(null);
  const [speechTranscriptNote, setSpeechTranscriptNote] = useState(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isProcessingTranscript, setIsProcessingTranscript] = useState(false);
  const [transcriptAnalysisByQuestion, setTranscriptAnalysisByQuestion] = useState({});
  const preRecordingTextRef = useRef('');
  const ttsAudioRef = useRef(null);
  const ttsObjectUrlRef = useRef(null);
  const ttsRequestSeqRef = useRef(0);
  const ttsAbortRef = useRef(null);

  const {
    permissionState: micPermissionState,
    isRequesting: isRequestingMic,
    errorInfo: micErrorInfo,
    audioDevices: micDevices,
    selectedDeviceId: selectedMicDeviceId,
    setSelectedDeviceId: setSelectedMicDeviceId,
    isSpeechRecognitionSupported: speechRecognitionSupported,
    requestPermission: requestMicPermission,
    refreshPermission: refreshMicPermission,
    reportSpeechError: reportMicSpeechError,
    releaseStream: releaseMicStream,
    clearError: clearMicError,
  } = useMicrophonePermission({ enabled: interviewMode === 'voice' });

  const {
    isRecording,
    isPaused: isRecordingPaused,
    isActive: isRecordingActive,
    isStarting: isStartingRecording,
    recordingDurationMs,
    audioLevels,
    recordingsByQuestion,
    recorderError,
    isSupported: audioRecordingSupported,
    startRecording: startAudioCapture,
    pauseRecording: pauseAudioCapture,
    resumeRecording: resumeAudioCapture,
    stopRecording: stopAudioCapture,
    clearRecording: clearAudioRecording,
    clearAllRecordings: clearAllAudioRecordings,
    clearRecorderError,
  } = useAudioRecorder({
    requestPermission: requestMicPermission,
    releaseStream: releaseMicStream,
    selectedDeviceId: selectedMicDeviceId,
  });

  const micPermissionMeta = getMicrophonePermissionMeta(micPermissionState, micErrorInfo);
  const currentAudioRecording = recordingsByQuestion[String(currentIndex)] || null;

  const initialTimeLimitSeconds = computeTotalSessionTimeLimit(
    resolvedStartingQuestions,
    location.state?.timeLimitSeconds ||
      (location.state?.durationMinutes ? Number(location.state.durationMinutes) * 60 : null)
  );

  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timeLimitSeconds, setTimeLimitSeconds] = useState(initialTimeLimitSeconds);
  const [timeLeft, setTimeLeft] = useState(initialTimeLimitSeconds);
  const [timerStatus, setTimerStatus] = useState('running');
  const [isTimerSyncing, setIsTimerSyncing] = useState(false);
  const [showTimeExpiredModal, setShowTimeExpiredModal] = useState(false);

  const initStartedRef = useRef(false);
  const autoSaveTimerRef = useRef(null);
  const pendingCaptureRef = useRef(null);
  const recognitionRef = useRef(null);
  const sessionIdRef = useRef(null);
  const sessionCodeRef = useRef(null);
  const responsesRef = useRef(responses);
  const responseRecordsRef = useRef(responseRecords);
  const questionTimersRef = useRef(questionTimers);
  const currentIndexRef = useRef(currentIndex);
  const elapsedSecondsRef = useRef(elapsedSeconds);
  const timeLimitSecondsRef = useRef(timeLimitSeconds);
  const timerStatusRef = useRef(timerStatus);
  const questionsListRef = useRef(questionsList);
  const lastTickAtRef = useRef(Date.now());
  const lastTimerSyncAtRef = useRef(Date.now());
  const hasTriggeredExpiryRef = useRef(false);

  useEffect(() => {
    sessionIdRef.current = sessionId;
    sessionCodeRef.current = sessionCode;
  }, [sessionId, sessionCode]);

  useEffect(() => {
    responsesRef.current = responses;
  }, [responses]);

  useEffect(() => {
    responseRecordsRef.current = responseRecords;
  }, [responseRecords]);

  useEffect(() => {
    questionTimersRef.current = questionTimers;
  }, [questionTimers]);

  useEffect(() => {
    currentIndexRef.current = currentIndex;
  }, [currentIndex]);

  useEffect(() => {
    elapsedSecondsRef.current = elapsedSeconds;
  }, [elapsedSeconds]);

  useEffect(() => {
    timeLimitSecondsRef.current = timeLimitSeconds;
  }, [timeLimitSeconds]);

  useEffect(() => {
    timerStatusRef.current = timerStatus;
  }, [timerStatus]);

  useEffect(() => {
    questionsListRef.current = questionsList;
  }, [questionsList]);

  const currentQ = questionsList[currentIndex] || DEFAULT_SESSION_QUESTIONS[0];
  const totalQ = questionsList.length;
  const remainingCount = Math.max(0, totalQ - (currentIndex + 1));

  const stopBotSpeech = () => {
    ttsRequestSeqRef.current += 1;
    if (ttsAbortRef.current) {
      try {
        ttsAbortRef.current.abort();
      } catch {}
      ttsAbortRef.current = null;
    }
    if (ttsAudioRef.current) {
      try {
        ttsAudioRef.current.pause();
        ttsAudioRef.current.src = '';
      } catch {}
      ttsAudioRef.current = null;
    }
    if (ttsObjectUrlRef.current && typeof URL !== 'undefined' && URL.revokeObjectURL) {
      try {
        URL.revokeObjectURL(ttsObjectUrlRef.current);
      } catch {}
      ttsObjectUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setIsSynthesizingSpeech(false);
    setIsBotSpeaking(false);
    setActiveSpeechTarget(null);
  };

  const speakWithBrowserSynthesis = (text, target = 'question') => {
    setIsSynthesizingSpeech(false);
    if (!text || typeof window === 'undefined' || !window.speechSynthesis) {
      setIsBotSpeaking(false);
      setActiveSpeechTarget(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.onstart = () => {
      setActiveSpeechTarget(target);
      setIsBotSpeaking(true);
    };
    utterance.onend = () => {
      setIsBotSpeaking(false);
      setActiveSpeechTarget(null);
    };
    utterance.onerror = () => {
      setIsBotSpeaking(false);
      setActiveSpeechTarget(null);
    };

    const pickVoice = () => {
      const voices = window.speechSynthesis.getVoices();
      const preferredVoice = voices.find(
        (v) => v.lang.includes('en') && (v.name.includes('Google') || v.name.includes('Samantha'))
      );
      if (preferredVoice) utterance.voice = preferredVoice;
    };

    if (window.speechSynthesis.getVoices().length === 0) {
      window.speechSynthesis.onvoiceschanged = pickVoice;
    } else {
      pickVoice();
    }

    window.speechSynthesis.speak(utterance);
  };

  const speakText = async (text, { force = false, target = 'question' } = {}) => {
    if ((!force && interviewMode !== 'voice') || !text) {
      return;
    }

    stopBotSpeech();
    const requestSeq = ttsRequestSeqRef.current;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    ttsAbortRef.current = controller;

    try {
      setActiveSpeechTarget(target);
      setIsSynthesizingSpeech(true);
      setIsBotSpeaking(true);
      const res = await synthesizeMockInterviewSpeech({
        text,
        sessionId: sessionIdRef.current || sessionId || undefined,
        questionIndex: currentIndexRef.current,
        persona,
        language: 'en',
        signal: controller?.signal,
      });

      if (ttsRequestSeqRef.current !== requestSeq) {
        return;
      }

      if (res?.audioBase64 && typeof window !== 'undefined' && typeof Audio !== 'undefined') {
        const binaryString = window.atob(res.audioBase64);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i += 1) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: res.mimeType || 'audio/wav' });
        const objectUrl = URL.createObjectURL(blob);
        ttsObjectUrlRef.current = objectUrl;

        const audio = new Audio(objectUrl);
        ttsAudioRef.current = audio;
        audio.onplay = () => {
          if (ttsRequestSeqRef.current === requestSeq) {
            setIsSynthesizingSpeech(false);
            setIsBotSpeaking(true);
          }
        };
        audio.onended = () => {
          if (ttsRequestSeqRef.current === requestSeq) {
            stopBotSpeech();
          }
        };
        audio.onerror = () => {
          if (ttsRequestSeqRef.current === requestSeq) {
            stopBotSpeech();
            speakWithBrowserSynthesis(text, target);
          }
        };

        setIsSynthesizingSpeech(false);
        await audio.play();
        return;
      }

      speakWithBrowserSynthesis(text, target);
    } catch (err) {
      if (err?.name === 'AbortError' || err?.code === 'ERR_CANCELED') {
        return;
      }
      if (ttsRequestSeqRef.current === requestSeq) {
        speakWithBrowserSynthesis(text, target);
      }
    }
  };

  const handleToggleQuestionAudio = () => {
    if ((isBotSpeaking || isSynthesizingSpeech) && activeSpeechTarget === 'question') {
      stopBotSpeech();
      return;
    }
    if (currentQ?.question) {
      speakText(currentQ.question, { force: true, target: 'question' });
    }
  };

  // Initialize or resume persistent interview session
  useEffect(() => {
    if (initStartedRef.current) return;
    initStartedRef.current = true;
    let cancelled = false;

    const initSession = async () => {
      setIsInitializing(true);
      try {
        if (resumeSessionId) {
          const res = await getMockInterviewSessionById(resumeSessionId);
          if (cancelled || !res?.session) return;
          const s = res.session;
          if (s.status === 'in_progress') {
            setSessionId(s.id);
            setSessionCode(s.sessionCode);
            if (s.roleId) setRoleId(s.roleId);
            if (s.roleTitle) setRoleTitle(s.roleTitle);
            if (s.jobDescription) setJobDescription(s.jobDescription);
            if (s.jdAnalysis) setJdAnalysis(s.jdAnalysis);
            if (s.candidateName) setCandidateName(s.candidateName);
            if (s.interviewMode) setInterviewMode(s.interviewMode);
            if (s.persona) setPersona(s.persona);

            const effectiveQuestions =
              Array.isArray(s.questions) && s.questions.length > 0
                ? s.questions.map(normalizeQuestionItem)
                : questionsListRef.current;

            if (Array.isArray(s.questions) && s.questions.length > 0) {
              setQuestionsList(effectiveQuestions);
            }

            let mergedResponses = {
              ...buildEmptyResponses(effectiveQuestions),
              ...(s.responses && typeof s.responses === 'object' ? s.responses : {}),
            };
            let mergedRecords = buildInitialResponseRecords(
              effectiveQuestions,
              mergedResponses,
              s.responseRecords || {}
            );

            let hasNewerLocalDraft = false;
            const localDraft = loadLocalResponseDraft(s.sessionCode || s.id);
            if (localDraft?.responseRecords && typeof localDraft.responseRecords === 'object') {
              Object.entries(localDraft.responseRecords).forEach(([k, localRec]) => {
                const serverRec = mergedRecords[k];
                if (
                  localRec &&
                  localRec.lastUpdatedAt &&
                  (!serverRec?.lastUpdatedAt ||
                    new Date(localRec.lastUpdatedAt) > new Date(serverRec.lastUpdatedAt))
                ) {
                  mergedRecords[k] = localRec;
                  mergedResponses[k] = localRec.answerText || '';
                  hasNewerLocalDraft = true;
                }
              });
            }

            if (hasNewerLocalDraft) {
              saveMockInterviewResponses(s.id, {
                responses: mergedResponses,
                responseRecords: mergedRecords,
                currentQuestionIndex: s.currentQuestionIndex,
                durationSeconds: s.durationSeconds,
              }).catch(() => {});
            }

            const restoredTimers = {};
            Object.entries(mergedRecords).forEach(([k, rec]) => {
              restoredTimers[k] = Math.max(0, Number(rec?.timeSpentSeconds) || 0);
            });

            setResponses(mergedResponses);
            setResponseRecords(mergedRecords);
            setQuestionTimers(restoredTimers);

            if (Number.isInteger(s.currentQuestionIndex)) {
              setCurrentIndex(s.currentQuestionIndex);
            }
            const restoredLimit = computeTotalSessionTimeLimit(
              effectiveQuestions,
              s.timeLimitSeconds || s.timerState?.timeLimitSeconds
            );
            const restoredElapsed = Math.max(
              0,
              Number(s.durationSeconds) || Number(s.timerState?.elapsedSeconds) || 0
            );
            const restoredRemaining = Math.max(0, restoredLimit - restoredElapsed);
            const restoredStatus =
              restoredRemaining === 0
                ? 'expired'
                : s.timerState?.status === 'paused'
                  ? 'paused'
                  : 'running';

            setTimeLimitSeconds(restoredLimit);
            setElapsedSeconds(restoredElapsed);
            setTimeLeft(restoredRemaining);
            setTimerStatus(restoredStatus);
            lastTickAtRef.current = Date.now();
            if (restoredStatus === 'expired') {
              hasTriggeredExpiryRef.current = true;
              setShowTimeExpiredModal(true);
            }
            const lastAi = Array.isArray(s.conversationHistory)
              ? [...s.conversationHistory].reverse().find((m) => m.role === 'ai')
              : null;
            if (lastAi) {
              setAgentTurn({
                action: lastAi.action || 'opening',
                interviewerMessage: lastAi.text,
                followUpQuestion: lastAi.followUpQuestion || null,
                microFeedback: lastAi.microFeedback || null,
                answerSignal: lastAi.answerSignal || null,
              });
            }
            setSaveLabel('Session restored');
            return;
          }
        }

        const res = await startMockInterviewSession({
          roleId: initialRoleId || undefined,
          roleTitle: initialRoleTitle,
          category: initialCategory || undefined,
          candidateName: initialCandidateName,
          jobDescription: initialJobDescription || undefined,
          jdAnalysis: initialJdAnalysis || undefined,
          questions: hasSeededJdQuestions ? resolvedStartingQuestions : undefined,
          interviewMode: initialMode,
          persona,
          focusType: location.state?.focusType || 'balanced',
          difficulty: location.state?.difficulty || 'mixed',
          timeLimitSeconds: initialTimeLimitSeconds,
        });

        if (cancelled || !res?.session) return;
        setSessionId(res.session.id);
        setSessionCode(res.session.sessionCode);
        try {
          if (typeof sessionStorage !== 'undefined') {
            sessionStorage.setItem(
              ACTIVE_SESSION_STORAGE_KEY,
              String(res.session.sessionCode || res.session.id)
            );
          }
        } catch {}

        if (res.session.roleId) setRoleId(res.session.roleId);
        if (res.session.jobDescription) setJobDescription(res.session.jobDescription);
        if (res.session.jdAnalysis) setJdAnalysis(res.session.jdAnalysis);

        const activeQuestions =
          !hasSeededJdQuestions && Array.isArray(res.session.questions) && res.session.questions.length > 0
            ? res.session.questions.map(normalizeQuestionItem)
            : resolvedStartingQuestions;

        if (!hasSeededJdQuestions && Array.isArray(res.session.questions) && res.session.questions.length > 0) {
          setQuestionsList(activeQuestions);
          setCurrentIndex(0);
          if (res.session.roleTitle) setRoleTitle(res.session.roleTitle);
        }

        const initialRecs = buildInitialResponseRecords(
          activeQuestions,
          res.session.responses || {},
          res.session.responseRecords || {}
        );
        const serverLimit = computeTotalSessionTimeLimit(
          activeQuestions,
          res.session.timeLimitSeconds || initialTimeLimitSeconds
        );
        setTimeLimitSeconds(serverLimit);
        setTimeLeft(serverLimit);
        setElapsedSeconds(0);
        setTimerStatus('running');
        hasTriggeredExpiryRef.current = false;
        lastTickAtRef.current = Date.now();

        setResponses(buildEmptyResponses(activeQuestions));
        setResponseRecords(initialRecs);
        setQuestionTimers({});

        if (res.opening) {
          setAgentTurn({
            action: 'opening',
            interviewerMessage: res.opening.interviewerMessage,
            followUpQuestion: null,
            microFeedback: res.opening.sessionBrief,
            answerSignal: null,
          });
        }
      } catch (err) {
        console.warn('Running mock interview session in local fallback mode:', err.message);
        const fallbackDraft = loadLocalResponseDraft(resumeSessionId || 'pending');
        if (fallbackDraft?.responses) {
          setResponses((prev) => ({ ...prev, ...fallbackDraft.responses }));
          if (fallbackDraft.responseRecords) {
            setResponseRecords((prev) => ({ ...prev, ...fallbackDraft.responseRecords }));
          }
          if (fallbackDraft.questionTimers) {
            setQuestionTimers(fallbackDraft.questionTimers);
          }
          setSaveLabel('Restored local draft');
        }
      } finally {
        if (!cancelled) setIsInitializing(false);
      }
    };

    initSession();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Drift-free wall-clock countdown, elapsed duration, active-question timer, and periodic sync
  useEffect(() => {
    lastTickAtRef.current = Date.now();
    const timer = setInterval(() => {
      const nowMs = Date.now();
      const rawDelta = Math.floor((nowMs - lastTickAtRef.current) / 1000);
      if (rawDelta < 1) return;
      lastTickAtRef.current += rawDelta * 1000;

      if (timerStatusRef.current !== 'running' || isSubmittingFinal) {
        return;
      }

      const limit = Math.max(1, Number(timeLimitSecondsRef.current) || 900);
      const nextElapsed = Math.min(limit, elapsedSecondsRef.current + rawDelta);
      const nextRemaining = Math.max(0, limit - nextElapsed);

      elapsedSecondsRef.current = nextElapsed;
      setElapsedSeconds(nextElapsed);
      setTimeLeft(nextRemaining);

      const activeKey = String(currentIndexRef.current);
      const nextQuestionTimers = {
        ...questionTimersRef.current,
        [activeKey]: (Number(questionTimersRef.current[activeKey]) || 0) + rawDelta,
      };
      questionTimersRef.current = nextQuestionTimers;
      setQuestionTimers(nextQuestionTimers);

      if (nextRemaining === 0 && !hasTriggeredExpiryRef.current) {
        hasTriggeredExpiryRef.current = true;
        timerStatusRef.current = 'expired';
        setTimerStatus('expired');
        setShowTimeExpiredModal(true);

        if (sessionIdRef.current) {
          syncMockInterviewSessionTimer(sessionIdRef.current, {
            action: 'expire',
            elapsedSeconds: nextElapsed,
            timeLimitSeconds: limit,
            questionIndex: currentIndexRef.current,
            questionTimeSpentSeconds: nextQuestionTimers[activeKey],
          }).catch(() => {});
        }
        return;
      }

      if (sessionIdRef.current && nowMs - lastTimerSyncAtRef.current >= 15000) {
        lastTimerSyncAtRef.current = nowMs;
        syncMockInterviewSessionTimer(sessionIdRef.current, {
          action: 'sync',
          elapsedSeconds: nextElapsed,
          timeLimitSeconds: limit,
          questionIndex: currentIndexRef.current,
          questionTimeSpentSeconds: nextQuestionTimers[activeKey],
        }).catch(() => {});
      }
    }, 500);
    return () => clearInterval(timer);
  }, [isSubmittingFinal]);

  // Stop active voice recording when switching questions or leaving voice mode
  useEffect(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    stopAudioCapture();
    setSpeechTranscriptNote(null);
  }, [currentIndex, interviewMode, stopAudioCapture]);

  // Speak question in voice mode when active question changes
  useEffect(() => {
    if (interviewMode === 'voice' && currentQ?.question) {
      speakText(currentQ.question, { target: 'question' });
      return () => {
        stopBotSpeech();
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIndex, interviewMode, currentQ?.question]);

  // Persist local draft on tab close / reload and clean up timers on unmount
  useEffect(() => {
    const handleBeforeUnload = () => {
      const draftKey =
        sessionCodeRef.current || sessionIdRef.current || resumeSessionId || 'pending';
      saveLocalResponseDraft(draftKey, {
        responses: responsesRef.current,
        responseRecords: responseRecordsRef.current,
        questionTimers: questionTimersRef.current,
        currentQuestionIndex: currentIndexRef.current,
        durationSeconds: elapsedSecondsRef.current,
      });
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', handleBeforeUnload);
    }

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('beforeunload', handleBeforeUnload);
      }
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
      releaseMicStream();
    };
  }, [resumeSessionId, releaseMicStream]);

  const formatTime = (seconds) => formatTimerClock(seconds);

  const handleTogglePauseTimer = async () => {
    if (timerStatus === 'expired' || isTimerSyncing) return;

    const nextAction = timerStatus === 'paused' ? 'resume' : 'pause';
    setIsTimerSyncing(true);
    try {
      if (nextAction === 'pause') {
        await flushPendingCapture();
      } else {
        lastTickAtRef.current = Date.now();
      }

      const nextStatus = nextAction === 'pause' ? 'paused' : 'running';
      timerStatusRef.current = nextStatus;
      setTimerStatus(nextStatus);

      if (sessionIdRef.current) {
        await syncMockInterviewSessionTimer(sessionIdRef.current, {
          action: nextAction,
          elapsedSeconds: elapsedSecondsRef.current,
          timeLimitSeconds: timeLimitSecondsRef.current,
          questionIndex: currentIndexRef.current,
          questionTimeSpentSeconds:
            Number(questionTimersRef.current[String(currentIndexRef.current)]) || 0,
        }).catch(() => {});
      }
    } finally {
      setIsTimerSyncing(false);
    }
  };

  const handleExtendGraceTime = async () => {
    setIsTimerSyncing(true);
    try {
      const nextLimit = timeLimitSecondsRef.current + TIMER_GRACE_EXTENSION_SECONDS;
      const nextRemaining = Math.max(0, nextLimit - elapsedSecondsRef.current);

      timeLimitSecondsRef.current = nextLimit;
      timerStatusRef.current = 'running';
      hasTriggeredExpiryRef.current = false;
      lastTickAtRef.current = Date.now();

      setTimeLimitSeconds(nextLimit);
      setTimeLeft(nextRemaining);
      setTimerStatus('running');
      setShowTimeExpiredModal(false);

      if (sessionIdRef.current) {
        await syncMockInterviewSessionTimer(sessionIdRef.current, {
          action: 'resume',
          elapsedSeconds: elapsedSecondsRef.current,
          graceSeconds: TIMER_GRACE_EXTENSION_SECONDS,
          questionIndex: currentIndexRef.current,
          questionTimeSpentSeconds:
            Number(questionTimersRef.current[String(currentIndexRef.current)]) || 0,
        }).catch(() => {});
      }
    } finally {
      setIsTimerSyncing(false);
    }
  };

  const getDraftStorageKey = () =>
    sessionCodeRef.current || sessionIdRef.current || resumeSessionId || 'pending';

  const syncLocalDraft = (nextResponses, nextRecords, nextIndex = currentIndexRef.current) => {
    saveLocalResponseDraft(getDraftStorageKey(), {
      responses: nextResponses,
      responseRecords: nextRecords,
      questionTimers: questionTimersRef.current,
      currentQuestionIndex: nextIndex,
      durationSeconds: elapsedSecondsRef.current,
    });
  };

  const persistProgress = async (nextResponses, nextIndex, overrides = {}) => {
    const activeSessionId = sessionIdRef.current;
    syncLocalDraft(nextResponses, responseRecordsRef.current, nextIndex);
    if (!activeSessionId) {
      setIsAutoSaving(false);
      setSaveLabel('Saved locally');
      return;
    }
    try {
      await saveMockInterviewSessionProgress(activeSessionId, {
        responses: nextResponses,
        responseRecords: responseRecordsRef.current,
        currentQuestionIndex: nextIndex,
        durationSeconds: elapsedSecondsRef.current,
        interviewMode: overrides.interviewMode || interviewMode,
        persona: overrides.persona || persona,
      });
      const nowLabel = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setLastCapturedAt(nowLabel);
      setSaveLabel('Saved to session');
    } catch {
      setSaveLabel('Saved locally (offline draft)');
    } finally {
      setIsAutoSaving(false);
    }
  };

  const captureResponseForQuestion = async ({
    questionIndex,
    answerText,
    captureAction = 'draft',
    advanceToNext = false,
  }) => {
    const idx = Math.max(0, Number(questionIndex) || 0);
    const key = String(idx);
    const targetQuestion = questionsListRef.current[idx] || null;
    const activeTimeSpent = Math.max(
      Number(questionTimersRef.current[key]) || 0,
      Number(responseRecordsRef.current[key]?.timeSpentSeconds) || 0
    );

    const updatedRecord = updateQuestionResponseRecord(responseRecordsRef.current[key], {
      questionIndex: idx,
      question: targetQuestion,
      answerText,
      captureAction,
      timeSpentSeconds: activeTimeSpent,
      inputMode: interviewMode,
    });

    const nextResponses = {
      ...responsesRef.current,
      [key]: updatedRecord.answerText,
    };
    const nextRecords = {
      ...responseRecordsRef.current,
      [key]: updatedRecord,
    };

    responsesRef.current = nextResponses;
    responseRecordsRef.current = nextRecords;
    setResponses(nextResponses);
    setResponseRecords(nextRecords);

    const nextIdx =
      advanceToNext && idx < questionsListRef.current.length - 1 ? idx + 1 : idx;
    syncLocalDraft(nextResponses, nextRecords, nextIdx);

    const activeSessionId = sessionIdRef.current;
    if (!activeSessionId) {
      setIsAutoSaving(false);
      setSaveLabel(captureAction === 'capture' ? 'Captured locally' : 'Saved locally');
      if (advanceToNext && nextIdx !== idx) {
        setCurrentIndex(nextIdx);
        setAiHint(null);
        setAgentError(null);
      }
      return updatedRecord;
    }

    try {
      const res = await captureMockInterviewResponse(activeSessionId, {
        questionIndex: idx,
        answerText: updatedRecord.answerText,
        captureAction,
        inputMode: interviewMode,
        timeSpentSeconds: activeTimeSpent,
        durationSeconds: elapsedSecondsRef.current,
        advanceToNext,
        isSkipped: captureAction === 'skip',
      });

      if (res?.session?.responseRecords) {
        const reconciled = {
          ...nextRecords,
          ...res.session.responseRecords,
        };
        responseRecordsRef.current = reconciled;
        setResponseRecords(reconciled);
        syncLocalDraft(res.session.responses || nextResponses, reconciled, nextIdx);
      }

      const nowLabel = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setLastCapturedAt(nowLabel);
      setSaveLabel(
        captureAction === 'skip'
          ? 'Question skipped'
          : captureAction === 'capture'
            ? 'Response captured'
            : 'Draft captured'
      );

      if (advanceToNext && nextIdx !== idx) {
        setCurrentIndex(nextIdx);
        setAiHint(null);
        setAgentError(null);
      }
      return res?.capturedRecord || updatedRecord;
    } catch {
      setSaveLabel('Saved locally (will sync)');
      if (advanceToNext && nextIdx !== idx) {
        setCurrentIndex(nextIdx);
        setAiHint(null);
        setAgentError(null);
      }
      return updatedRecord;
    } finally {
      pendingCaptureRef.current = null;
      setIsAutoSaving(false);
    }
  };

  const flushPendingCapture = async () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    if (pendingCaptureRef.current) {
      const pending = pendingCaptureRef.current;
      pendingCaptureRef.current = null;
      await captureResponseForQuestion({
        questionIndex: pending.questionIndex,
        answerText: pending.answerText,
        captureAction: 'draft',
        advanceToNext: false,
      });
    }
  };

  const handleResponseChange = (text) => {
    const idx = currentIndexRef.current;
    const key = String(idx);
    const sanitized = sanitizeTextResponse(text);
    const activeTimeSpent = Math.max(
      Number(questionTimersRef.current[key]) || 0,
      Number(responseRecordsRef.current[key]?.timeSpentSeconds) || 0
    );

    const updatedRecord = updateQuestionResponseRecord(responseRecordsRef.current[key], {
      questionIndex: idx,
      question: questionsListRef.current[idx] || null,
      answerText: sanitized,
      captureAction: 'draft',
      timeSpentSeconds: activeTimeSpent,
      inputMode: interviewMode,
    });

    const updatedResponses = {
      ...responsesRef.current,
      [key]: sanitized,
    };
    const updatedRecords = {
      ...responseRecordsRef.current,
      [key]: updatedRecord,
    };

    responsesRef.current = updatedResponses;
    responseRecordsRef.current = updatedRecords;
    setResponses(updatedResponses);
    setResponseRecords(updatedRecords);
    setCaptureFeedbackError(null);
    syncLocalDraft(updatedResponses, updatedRecords, idx);

    setIsAutoSaving(true);
    setSaveLabel('Auto-saving...');
    pendingCaptureRef.current = {
      questionIndex: idx,
      answerText: sanitized,
    };

    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      const pending = pendingCaptureRef.current;
      if (pending) {
        captureResponseForQuestion({
          questionIndex: pending.questionIndex,
          answerText: pending.answerText,
          captureAction: 'draft',
          advanceToNext: false,
        });
      }
    }, 650);
  };

  const handleTextareaBlur = () => {
    if (pendingCaptureRef.current) {
      flushPendingCapture();
    }
  };

  const handleCaptureAndNext = async () => {
    const currentText = String(responsesRef.current[currentIndex] || '');
    if (!currentText.trim()) {
      setCaptureFeedbackError(
        'Please enter your response before capturing, or use "Skip Question" to move forward.'
      );
      return;
    }
    setCaptureFeedbackError(null);
    setIsCapturingResponse(true);
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    pendingCaptureRef.current = null;
    try {
      await captureResponseForQuestion({
        questionIndex: currentIndex,
        answerText: currentText,
        captureAction: 'capture',
        advanceToNext: currentIndex < totalQ - 1,
      });
    } finally {
      setIsCapturingResponse(false);
    }
  };

  const handleSkipQuestion = async () => {
    setCaptureFeedbackError(null);
    setIsCapturingResponse(true);
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    pendingCaptureRef.current = null;
    try {
      await captureResponseForQuestion({
        questionIndex: currentIndex,
        answerText: responsesRef.current[currentIndex] || '',
        captureAction: 'skip',
        advanceToNext: currentIndex < totalQ - 1,
      });
    } finally {
      setIsCapturingResponse(false);
    }
  };

  const handleClearCurrentResponse = async () => {
    const key = String(currentIndex);
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    pendingCaptureRef.current = null;
    setCaptureFeedbackError(null);

    const clearedRecord = updateQuestionResponseRecord(responseRecordsRef.current[key], {
      questionIndex: currentIndex,
      question: currentQ,
      answerText: '',
      captureAction: 'draft',
      timeSpentSeconds: questionTimersRef.current[key] || 0,
      inputMode: interviewMode,
    });

    const nextResponses = { ...responsesRef.current, [key]: '' };
    const nextRecords = { ...responseRecordsRef.current, [key]: clearedRecord };
    responsesRef.current = nextResponses;
    responseRecordsRef.current = nextRecords;
    setResponses(nextResponses);
    setResponseRecords(nextRecords);
    syncLocalDraft(nextResponses, nextRecords, currentIndex);

    if (sessionIdRef.current) {
      try {
        const res = await clearMockInterviewResponse(sessionIdRef.current, currentIndex);
        if (res?.session?.responseRecords) {
          responseRecordsRef.current = res.session.responseRecords;
          setResponseRecords(res.session.responseRecords);
        }
        setSaveLabel('Response cleared');
      } catch {
        setSaveLabel('Cleared locally');
      }
    } else {
      setSaveLabel('Response cleared');
    }
  };

  const stopSpeechRecognition = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
  };

  const startSpeechRecognition = () => {
    const SpeechRecognition =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (!SpeechRecognition) {
      return false;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.lang = 'en-US';

      recognition.onresult = (event) => {
        let spokenChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          if (event.results[i].isFinal) {
            spokenChunk += `${event.results[i][0].transcript} `;
          }
        }
        if (spokenChunk.trim()) {
          const activeIdx = currentIndexRef.current;
          const existing = responsesRef.current[activeIdx] || '';
          const combined = `${existing}${existing && !existing.endsWith(' ') ? ' ' : ''}${spokenChunk.trim()}`;
          handleResponseChange(combined);
        }
      };

      recognition.onerror = (event) => {
        const errCode = event?.error || 'audio-capture';
        recognitionRef.current = null;
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          reportMicSpeechError(errCode);
          stopAudioCapture();
          return;
        }
        if (errCode === 'audio-capture') {
          setSpeechTranscriptNote(
            'Audio is recording, but live speech-to-text could not share the microphone on this driver. You can review your audio and type notes below.'
          );
          return;
        }
        if (errCode === 'network' || errCode === 'no-speech') {
          setSpeechTranscriptNote(
            errCode === 'network'
              ? 'Audio is still recording, though live speech-to-text lost network connectivity.'
              : 'Audio is still recording; no speech was transcribed yet.'
          );
        }
      };

      recognition.onend = () => {
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      recognition.start();
      return true;
    } catch {
      recognitionRef.current = null;
      return false;
    }
  };

  const stopVoiceRecording = async () => {
    stopSpeechRecognition();
    setSpeechTranscriptNote(null);
    return stopAudioCapture();
  };

  const transcribeRecordedAudio = async (audioEntry, targetIndex, { baseText = '' } = {}) => {
    if (!audioEntry?.blob) return null;

    setIsTranscribing(true);
    setSpeechTranscriptNote('Transcribing spoken audio with Speech-to-Text API...');

    try {
      const targetQuestion = questionsListRef.current[targetIndex] || null;
      const res = await transcribeMockInterviewAudio({
        audioBlob: audioEntry.blob,
        sessionId: sessionIdRef.current || sessionId,
        questionIndex: targetIndex,
        mimeType: audioEntry.mimeType,
        language: 'en',
        durationMs: audioEntry.durationMs ?? null,
        questionText: targetQuestion?.description || targetQuestion?.question || '',
        roleTitle: roleTitle || '',
      });

      if (res?.transcriptAnalysis) {
        setTranscriptAnalysisByQuestion((prev) => ({
          ...prev,
          [String(targetIndex)]: {
            ...res.transcriptAnalysis,
            wordCount: res.wordCount,
            estimatedWpm: res.estimatedWpm,
          },
        }));
      }

      const transcript = String(res?.transcript || '').trim();
      if (transcript) {
        const trimmedBase = String(baseText || '').trim();
        const combined = trimmedBase ? `${trimmedBase} ${transcript}` : transcript;

        if (currentIndexRef.current === targetIndex) {
          handleResponseChange(combined);
        } else {
          const sanitized = sanitizeTextResponse(combined);
          const key = String(targetIndex);
          const updatedRecord = updateQuestionResponseRecord(responseRecordsRef.current[key], {
            questionIndex: targetIndex,
            question: targetQuestion,
            answerText: sanitized,
            captureAction: 'draft',
            timeSpentSeconds: questionTimersRef.current[key] || 0,
            inputMode: interviewMode,
          });
          const nextResponses = { ...responsesRef.current, [key]: sanitized };
          const nextRecords = { ...responseRecordsRef.current, [key]: updatedRecord };
          responsesRef.current = nextResponses;
          responseRecordsRef.current = nextRecords;
          setResponses(nextResponses);
          setResponseRecords(nextRecords);
          syncLocalDraft(nextResponses, nextRecords, currentIndexRef.current);
          captureResponseForQuestion({
            questionIndex: targetIndex,
            answerText: sanitized,
            captureAction: 'draft',
            advanceToNext: false,
          });
        }
        setSpeechTranscriptNote('Speech-to-Text transcription complete.');
      } else {
        setSpeechTranscriptNote(
          'No intelligible speech detected in the recording. You can type or re-record.'
        );
      }

      return transcript;
    } catch (err) {
      setSpeechTranscriptNote(
        err.response?.data?.message ||
          'Speech-to-Text API transcription failed. You can edit the transcript manually or retry.'
      );
      return null;
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleProcessCurrentTranscript = async ({ removeFillers = false } = {}) => {
    const targetIndex = currentIndexRef.current;
    const rawText = String(responsesRef.current[targetIndex] || '').trim();
    if (!rawText || isProcessingTranscript) return;

    setIsProcessingTranscript(true);
    setSpeechTranscriptNote(
      removeFillers ? 'Cleaning filler words and formatting transcript...' : 'Processing transcript...'
    );

    try {
      const targetQuestion = questionsListRef.current[targetIndex] || null;
      const recordedEntry = recordingsByQuestion[String(targetIndex)] || null;
      const res = await processMockInterviewTranscript({
        transcript: rawText,
        sessionId: sessionIdRef.current || sessionId,
        questionIndex: targetIndex,
        durationMs: recordedEntry?.durationMs ?? null,
        removeFillers,
        questionText: targetQuestion?.description || targetQuestion?.question || '',
        roleTitle: roleTitle || '',
      });

      if (res?.transcript) {
        handleResponseChange(res.transcript);
      }
      if (res?.transcriptAnalysis) {
        setTranscriptAnalysisByQuestion((prev) => ({
          ...prev,
          [String(targetIndex)]: {
            ...res.transcriptAnalysis,
            wordCount: res.wordCount,
            estimatedWpm: res.estimatedWpm,
          },
        }));
      }
      setSpeechTranscriptNote(
        removeFillers ? 'Transcript cleaned and processed.' : 'Transcript analysis updated.'
      );
    } catch (err) {
      setSpeechTranscriptNote(
        err.response?.data?.message || 'Could not process transcript right now.'
      );
    } finally {
      setIsProcessingTranscript(false);
    }
  };

  const handleSwitchToTextMode = async () => {
    await stopVoiceRecording();
    stopBotSpeech();
    setInterviewMode('text');
    await persistProgress(responsesRef.current, currentIndexRef.current, {
      interviewMode: 'text',
    });
  };

  const handleTogglePauseRecording = () => {
    if (isRecording) {
      stopSpeechRecognition();
      pauseAudioCapture();
    } else if (isRecordingPaused) {
      const resumed = resumeAudioCapture();
      if (resumed) {
        startSpeechRecognition();
      }
    }
  };

  const handleToggleVoiceRecording = async () => {
    if (isRecordingActive) {
      const targetIdx = currentIndexRef.current;
      const recordedEntry = await stopVoiceRecording();
      if (recordedEntry?.blob) {
        await transcribeRecordedAudio(recordedEntry, targetIdx, {
          baseText: preRecordingTextRef.current,
        });
      }
      return;
    }

    if (isRequestingMic || isStartingRecording || isTranscribing) return;

    clearMicError();
    clearRecorderError();
    setSpeechTranscriptNote(null);
    preRecordingTextRef.current = responsesRef.current[currentIndexRef.current] || '';

    const captureResult = await startAudioCapture(currentIndexRef.current);
    if (!captureResult?.started) {
      return;
    }

    // Start live SpeechRecognition alongside MediaRecorder when supported
    startSpeechRecognition();
  };

  const handleSubmitTurnToAgent = async () => {
    const answerText = String(responses[currentIndex] || '').trim();
    if (!answerText) {
      setAgentError('Please enter or record your response before asking the AI Interviewer for feedback.');
      return;
    }

    await flushPendingCapture();
    setAgentError(null);
    setCaptureFeedbackError(null);
    setIsAgentResponding(true);

    const activeTimeSpent = Math.max(
      Number(questionTimersRef.current[String(currentIndex)]) || 0,
      Number(responseRecordsRef.current[String(currentIndex)]?.timeSpentSeconds) || 0
    );

    try {
      if (sessionId) {
        const res = await submitMockInterviewSessionTurn(sessionId, {
          answer: answerText,
          questionIndex: currentIndex,
          durationSeconds: elapsedSeconds,
          timeSpentSeconds: activeTimeSpent,
        });
        if (res?.session?.responseRecords) {
          responseRecordsRef.current = res.session.responseRecords;
          setResponseRecords(res.session.responseRecords);
          syncLocalDraft(res.session.responses || responsesRef.current, res.session.responseRecords, currentIndex);
        } else {
          const submittedRecord = updateQuestionResponseRecord(
            responseRecordsRef.current[String(currentIndex)],
            {
              questionIndex: currentIndex,
              question: currentQ,
              answerText,
              captureAction: 'submit',
              timeSpentSeconds: activeTimeSpent,
              inputMode: interviewMode,
            }
          );
          const nextRecords = { ...responseRecordsRef.current, [String(currentIndex)]: submittedRecord };
          responseRecordsRef.current = nextRecords;
          setResponseRecords(nextRecords);
        }
        setSaveLabel('Response submitted');
        if (res?.agentResponse) {
          setAgentTurn(res.agentResponse);
          if (interviewMode === 'voice' && res.agentResponse.interviewerMessage) {
            speakText(res.agentResponse.interviewerMessage, { target: 'agent' });
          }
        }
      } else {
        const submittedRecord = updateQuestionResponseRecord(
          responseRecordsRef.current[String(currentIndex)],
          {
            questionIndex: currentIndex,
            question: currentQ,
            answerText,
            captureAction: 'submit',
            timeSpentSeconds: activeTimeSpent,
            inputMode: interviewMode,
          }
        );
        const nextRecords = { ...responseRecordsRef.current, [String(currentIndex)]: submittedRecord };
        responseRecordsRef.current = nextRecords;
        setResponseRecords(nextRecords);
        setSaveLabel('Submitted locally');
        setAgentTurn({
          action: 'next_question',
          interviewerMessage:
            'Thank you for sharing your approach. Consider highlighting concrete metrics and edge-case trade-offs as you move to the next question.',
          followUpQuestion: null,
          microFeedback: 'Response recorded locally.',
          answerSignal: null,
        });
      }
    } catch (err) {
      setAgentError(err.response?.data?.message || 'Could not reach AI Interviewer right now.');
    } finally {
      setIsAgentResponding(false);
    }
  };

  const handleRequestAiHint = async () => {
    if (!sessionId) {
      setAiHint({
        hint: currentQ.hint,
        keyPoints: ['Clarify assumptions', 'Compare trade-offs', 'Share measurable impact'],
        exampleStructure: 'Context -> Approach & Trade-offs -> Outcome',
      });
      return;
    }
    setIsLoadingHint(true);
    try {
      const res = await requestMockInterviewSessionHint(sessionId, {
        questionIndex: currentIndex,
        partialAnswer: responses[currentIndex] || '',
      });
      setAiHint(res);
    } catch {
      setAiHint({
        hint: currentQ.hint,
        keyPoints: [],
        exampleStructure: null,
      });
    } finally {
      setIsLoadingHint(false);
    }
  };

  const handlePersonaChange = (nextPersona) => {
    setPersona(nextPersona);
    persistProgress(responses, currentIndex, { persona: nextPersona });
  };

  const handleLoadJdQuestions = async () => {
    setIsLoadingJdQuestions(true);
    setAgentError(null);
    const excludeDescriptions = questionsList
      .map((q) => q?.description || q?.question)
      .filter(Boolean);

    try {
      let nextQuestions = null;
      let nextOpening = null;
      let nextAnalysis = jdAnalysis;

      if (sessionId) {
        const res = await loadJdQuestionsIntoSession(sessionId, {
          roleId: roleId || undefined,
          roleTitle,
          jobDescription: jobDescription || undefined,
          jdAnalysis: jdAnalysis || undefined,
          questionCount: questionsList.length || 5,
          focusType: location.state?.focusType || 'balanced',
          difficulty: location.state?.difficulty || 'mixed',
          excludeDescriptions,
          variantSeed: Date.now() % 1000,
        });
        if (Array.isArray(res?.questions) && res.questions.length > 0) {
          nextQuestions = res.questions.map(normalizeQuestionItem);
        }
        nextOpening = res?.opening || null;
        if (res?.analysis) nextAnalysis = res.analysis;
      } else {
        const res = await generateMockInterviewQuestions({
          roleId: roleId || undefined,
          roleTitle,
          jobDescription: jobDescription || undefined,
          jdAnalysis: jdAnalysis || undefined,
          questionCount: questionsList.length || 5,
          focusType: location.state?.focusType || 'balanced',
          difficulty: location.state?.difficulty || 'mixed',
          excludeDescriptions,
          variantSeed: Date.now() % 1000,
        });
        if (Array.isArray(res?.questions) && res.questions.length > 0) {
          nextQuestions = res.questions.map(normalizeQuestionItem);
        }
        if (res?.analysis) nextAnalysis = res.analysis;
      }

      if (nextQuestions && nextQuestions.length > 0) {
        if (autoSaveTimerRef.current) {
          clearTimeout(autoSaveTimerRef.current);
          autoSaveTimerRef.current = null;
        }
        pendingCaptureRef.current = null;
        const freshResponses = buildEmptyResponses(nextQuestions);
        const freshRecords = buildInitialResponseRecords(nextQuestions, freshResponses, {});
        const nextLimit = computeTotalSessionTimeLimit(nextQuestions);
        setQuestionsList(nextQuestions);
        setResponses(freshResponses);
        setResponseRecords(freshRecords);
        setQuestionTimers({});
        setTimeLimitSeconds(nextLimit);
        setTimeLeft(nextLimit);
        setElapsedSeconds(0);
        setTimerStatus('running');
        hasTriggeredExpiryRef.current = false;
        lastTickAtRef.current = Date.now();
        setCurrentIndex(0);
        setAiHint(null);
        setCaptureFeedbackError(null);
        syncLocalDraft(freshResponses, freshRecords, 0);
        if (nextAnalysis) setJdAnalysis(nextAnalysis);
        if (nextOpening) {
          setAgentTurn({
            action: 'opening',
            interviewerMessage: nextOpening.interviewerMessage,
            followUpQuestion: null,
            microFeedback: nextOpening.sessionBrief,
            answerSignal: null,
          });
        }
      }
    } catch (err) {
      setAgentError(err.response?.data?.message || 'Could not load JD-based questions right now.');
    } finally {
      setIsLoadingJdQuestions(false);
    }
  };

  // Calculate overall response capture summary and current question telemetry
  const captureSummary = computeResponseCaptureSummary(questionsList, responseRecords);
  const answeredCount = captureSummary.answeredCount;
  const completionPercent = captureSummary.completionPercent;
  const currentRecord = responseRecords[String(currentIndex)] || {};
  const currentCaptureMeta = getCaptureStatusMeta(currentRecord.captureStatus);
  const currentTextMetrics = analyzeTextResponse(responses[currentIndex] || '');
  const currentQuestionTime = Math.max(
    Number(questionTimers[String(currentIndex)]) || 0,
    Number(currentRecord.timeSpentSeconds) || 0
  );
  const timerPhase = getTimerPhase({
    remainingSeconds: timeLeft,
    timeLimitSeconds,
    timerStatus,
  });
  const timerPercentUsed =
    timeLimitSeconds > 0
      ? Math.min(100, Math.round((elapsedSeconds / timeLimitSeconds) * 100))
      : 0;
  const currentQuestionPace = getQuestionPaceStatus(currentQuestionTime, currentQ);

  const handleSelectQuestion = async (targetIdx) => {
    if (targetIdx < 0 || targetIdx >= totalQ || targetIdx === currentIndex) return;
    if (isRecordingActive) {
      await stopVoiceRecording();
    }
    await flushPendingCapture();
    setCurrentIndex(targetIdx);
    setAiHint(null);
    setAgentError(null);
    setCaptureFeedbackError(null);
    persistProgress(responsesRef.current, targetIdx);
  };

  const handlePrev = async () => {
    if (currentIndex > 0) {
      await handleSelectQuestion(currentIndex - 1);
    }
  };

  const handleNext = async () => {
    if (currentIndex < totalQ - 1) {
      await handleSelectQuestion(currentIndex + 1);
    }
  };

  const handleSubmitInterview = async () => {
    if (isRecordingActive) {
      await stopVoiceRecording();
    }
    await flushPendingCapture();
    setShowSubmitConfirm(true);
  };

  const confirmFinalize = async () => {
    if (isRecordingActive) {
      await stopVoiceRecording();
    }
    setIsSubmittingFinal(true);
    await flushPendingCapture();
    let evaluation = null;
    let finalScore = Math.max(40, Math.min(95, 50 + Math.round((answeredCount / totalQ) * 40)));
    let finalSessionId = sessionCode || '#INT-99218';

    try {
      if (sessionId) {
        const res = await completeMockInterviewSession(sessionId, {
          responses: responsesRef.current,
          responseRecords: responseRecordsRef.current,
          durationSeconds: elapsedSecondsRef.current,
        });
        evaluation = res?.evaluation || res?.session?.evaluation || null;
        if (evaluation?.overallScore !== undefined) {
          finalScore = evaluation.overallScore;
        }
        if (res?.session?.sessionCode) {
          finalSessionId = res.session.sessionCode;
        }
      }
    } catch (err) {
      console.warn('Could not finalize session on backend, using local summary:', err.message);
    } finally {
      setIsSubmittingFinal(false);
      setShowSubmitConfirm(false);
      clearLocalResponseDraft(getDraftStorageKey());
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
        }
      } catch {}
      navigate('/candidate/mock-interviews/feedback', {
        state: {
          roleTitle,
          sessionId: finalSessionId,
          sessionNumericId: sessionId,
          dateStr: new Date().toLocaleDateString('en-US', {
            month: 'long',
            day: 'numeric',
            year: 'numeric',
          }),
          candidateName,
          score: finalScore,
          evaluation,
        },
      });
    }
  };

  const handleEndEarly = async () => {
    if (window.confirm('Are you sure you want to end this interview session early?')) {
      await stopVoiceRecording();
      clearAllAudioRecordings();
      await flushPendingCapture();
      clearLocalResponseDraft(getDraftStorageKey());
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
        }
      } catch {}
      if (sessionId) {
        await abandonMockInterviewSession(sessionId, {
          responses: responsesRef.current,
          responseRecords: responseRecordsRef.current,
          durationSeconds: elapsedSecondsRef.current,
          currentQuestionIndex: currentIndexRef.current,
        }).catch(() => {});
      }
      navigate('/candidate/mock-interviews/questions');
    }
  };

  return (
    <div className="interview-session-container">
      {/* Header Bar */}
      <header className="session-header">
        <div className="session-header-left">
          <h2 className="session-role-title">{roleTitle}</h2>
          <div className="live-session-badge">
            <span className="pulse-dot"></span>
            {isInitializing ? 'STARTING SESSION...' : 'LIVE SESSION'}
          </div>
          {sessionCode && <span className="session-code-pill">{sessionCode}</span>}
        </div>

        <div className="session-header-right">
          {(jobDescription || roleId) && (
            <button
              type="button"
              className="load-jd-questions-btn"
              onClick={handleLoadJdQuestions}
              disabled={isLoadingJdQuestions || isInitializing}
              title="Load fresh questions grounded in your Job Description"
            >
              <RefreshCw size={14} className={isLoadingJdQuestions ? 'spinning' : ''} />
              <span>{isLoadingJdQuestions ? 'Loading JD Questions...' : 'Load JD Questions'}</span>
            </button>
          )}
          <div className="persona-selector-wrap">
            <label htmlFor="ai-persona-select" className="persona-label">
              AI Style:
            </label>
            <select
              id="ai-persona-select"
              className="persona-select"
              value={persona}
              onChange={(e) => handlePersonaChange(e.target.value)}
            >
              <option value="supportive">Supportive Coach</option>
              <option value="balanced">Balanced Interviewer</option>
              <option value="strict">Senior Bar-Raiser</option>
            </select>
          </div>
        </div>
      </header>

      <div className="session-content">
        {/* Top Status Banner Card */}
        <div className="top-status-card">
          <div className="status-item">
            <span className="status-label">POSITION</span>
            <span className="status-value">
              Question {currentIndex + 1} of {totalQ}
            </span>
          </div>

          <div className="status-divider"></div>

          <div className="status-item">
            <span className="status-label">REMAINING</span>
            <span className="status-value">{remainingCount} Questions Left</span>
          </div>

          <div className="status-right-timer">
            <div className={`timer-box timer-phase-${timerPhase}`}>
              <div className="timer-box-main">
                <Clock size={18} className="timer-icon" />
                <div className="timer-text-group">
                  <span className="timer-label">
                    {timerPhase === 'paused'
                      ? 'TIMER PAUSED'
                      : timerPhase === 'expired'
                        ? 'TIME EXPIRED'
                        : timerPhase === 'critical'
                          ? 'FINAL MINUTE'
                          : 'TIME REMAINING'}
                  </span>
                  <div className="timer-countdown-row">
                    <span className="timer-countdown">{formatTime(timeLeft)}</span>
                    <span className="timer-elapsed-meta">
                      {formatTime(elapsedSeconds)} / {formatTime(timeLimitSeconds)}
                    </span>
                  </div>
                </div>
                {timerStatus !== 'expired' && (
                  <button
                    type="button"
                    className={`timer-toggle-btn ${timerStatus === 'paused' ? 'resume' : 'pause'}`}
                    onClick={handleTogglePauseTimer}
                    disabled={isTimerSyncing || isSubmittingFinal}
                    title={timerStatus === 'paused' ? 'Resume Interview Timer' : 'Pause Interview Timer'}
                  >
                    {timerStatus === 'paused' ? <Play size={13} /> : <Pause size={13} />}
                    <span>{timerStatus === 'paused' ? 'Resume' : 'Pause'}</span>
                  </button>
                )}
              </div>
              <div className="timer-progress-track" aria-hidden="true">
                <div
                  className={`timer-progress-fill timer-phase-${timerPhase}`}
                  style={{ width: `${Math.max(0, 100 - timerPercentUsed)}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {timerStatus === 'paused' && (
          <div className="timer-status-banner paused" role="status">
            <div className="timer-banner-left">
              <Pause size={16} />
              <span>
                <strong>Interview Timer Paused</strong> — Elapsed time and per-question timers are held at{' '}
                {formatTime(elapsedSeconds)}.
              </span>
            </div>
            <button
              type="button"
              className="timer-banner-action"
              onClick={handleTogglePauseTimer}
              disabled={isTimerSyncing}
            >
              <Play size={13} />
              Resume Timer
            </button>
          </div>
        )}

        {(timerPhase === 'warning' || timerPhase === 'critical') && (
          <div className={`timer-status-banner ${timerPhase}`} role="status">
            <div className="timer-banner-left">
              <AlertTriangle size={16} />
              <span>
                {timerPhase === 'critical'
                  ? `Final ${formatTime(timeLeft)} remaining — save your response and finalize your interview.`
                  : `${formatTime(timeLeft)} remaining — consider wrapping up remaining questions.`}
              </span>
            </div>
          </div>
        )}

        {/* Main Question & Response Card */}
        <div className="main-question-card">
          {/* Question Navigator & Response Capture Status Strip */}
          <div className="question-capture-nav" aria-label="Question progress navigator">
            <div className="question-nav-pills">
              {questionsList.map((qItem, idx) => {
                const rec = responseRecords[String(idx)] || {};
                const statusTone = getCaptureStatusMeta(rec.captureStatus).tone;
                const isActive = idx === currentIndex;
                return (
                  <button
                    key={qItem.id ?? idx}
                    type="button"
                    className={`q-nav-pill ${statusTone} ${isActive ? 'active' : ''}`}
                    onClick={() => handleSelectQuestion(idx)}
                    title={`Question ${idx + 1}: ${getCaptureStatusMeta(rec.captureStatus).label}`}
                  >
                    <span>Q{idx + 1}</span>
                    <span className={`q-nav-dot ${statusTone}`} aria-hidden="true"></span>
                  </button>
                );
              })}
            </div>
            <div className="capture-summary-counter">
              {answeredCount}/{totalQ} captured &bull; {captureSummary.totalWords} words
            </div>
          </div>

          <div className="card-top-row">
            <div className="card-badges-left">
              <div className="category-pill">{currentQ.category || 'Scenario Based'}</div>
              {currentQ.jdReference && (
                <span className="session-jd-ref-pill" title="Targeted Job Description Requirement">
                  {currentQ.jdReference}
                </span>
              )}
              {currentQ.difficulty && (
                <span className={`session-diff-pill ${String(currentQ.difficulty).toLowerCase()}`}>
                  {currentQ.difficulty}
                </span>
              )}
            </div>
            <div className="card-actions-right">
              <button
                type="button"
                className={`question-audio-btn ${
                  (isBotSpeaking || isSynthesizingSpeech) && activeSpeechTarget === 'question'
                    ? 'playing'
                    : ''
                }`}
                onClick={handleToggleQuestionAudio}
                disabled={!currentQ?.question}
                title={
                  (isBotSpeaking || isSynthesizingSpeech) && activeSpeechTarget === 'question'
                    ? 'Stop question audio playback'
                    : 'Listen to AI question audio'
                }
              >
                {(isBotSpeaking || isSynthesizingSpeech) && activeSpeechTarget === 'question' ? (
                  <>
                    <VolumeX size={15} />
                    <span>{isSynthesizingSpeech ? 'Generating Audio...' : 'Stop Audio'}</span>
                  </>
                ) : (
                  <>
                    <Volume2 size={15} />
                    <span>Listen to Question</span>
                  </>
                )}
              </button>
              <button
                type="button"
                className="hint-help-btn"
                onClick={() => setShowHintModal(true)}
                title="View Guidance Hint"
              >
                <HelpCircle size={18} />
              </button>
            </div>
          </div>

          <h1 className="question-prompt-text">{currentQ.question}</h1>

          {agentTurn && (
            <div className="ai-agent-feedback-banner">
              <div className="ai-agent-banner-head">
                <div className="ai-agent-badge">
                  <Sparkles size={14} />
                  <span>
                    AI Interviewer {agentTurn.action === 'follow_up' ? 'Follow-Up' : 'Notes'}
                  </span>
                </div>
                {interviewMode === 'voice' && agentTurn.interviewerMessage && (
                  <button
                    type="button"
                    className="ai-speak-btn"
                    onClick={() => {
                      if (isBotSpeaking && activeSpeechTarget === 'agent') {
                        stopBotSpeech();
                      } else {
                        speakText(agentTurn.interviewerMessage, { force: true, target: 'agent' });
                      }
                    }}
                  >
                    {isBotSpeaking && activeSpeechTarget === 'agent' ? (
                      <>
                        <VolumeX size={14} />
                        Stop Audio
                      </>
                    ) : (
                      <>
                        <Volume2 size={14} />
                        Replay Audio
                      </>
                    )}
                  </button>
                )}
              </div>
              <p className="ai-agent-message">{agentTurn.interviewerMessage}</p>
              {agentTurn.followUpQuestion && (
                <div className="ai-followup-callout">
                  <strong>Follow-up Prompt:</strong> {agentTurn.followUpQuestion}
                </div>
              )}
              {agentTurn.microFeedback && (
                <p className="ai-micro-feedback">{agentTurn.microFeedback}</p>
              )}
              {agentTurn.answerSignal && (
                <div className="ai-signal-row">
                  <span>Clarity: {agentTurn.answerSignal.clarity}%</span>
                  <span>Depth: {agentTurn.answerSignal.depth}%</span>
                  <span>JD Fit: {agentTurn.answerSignal.jdAlignment}%</span>
                  <span>Completeness: {agentTurn.answerSignal.completeness}%</span>
                </div>
              )}
            </div>
          )}

          {agentError && <div className="agent-turn-error">{agentError}</div>}
          {captureFeedbackError && (
            <div className="agent-turn-error" role="alert">
              {captureFeedbackError}
            </div>
          )}

          <div className="response-header-row">
            <div className="response-label-group">
              <label className="response-label" htmlFor="text-interview-response">
                YOUR RESPONSE
              </label>
              <span className={`capture-status-badge ${currentCaptureMeta.tone}`}>
                {currentCaptureMeta.label}
              </span>
              <span
                className={`question-timer-pill ${currentQuestionPace.isOverBudget ? 'over-pace' : ''}`}
                title={`Time spent on this question vs recommended ${formatTime(currentQuestionPace.targetSeconds)}`}
              >
                <Clock size={12} />
                {formatTime(currentQuestionTime)} / {formatTime(currentQuestionPace.targetSeconds)}
              </span>
            </div>
            <span className="autosave-status">
              {isAutoSaving
                ? 'Auto-saving...'
                : lastCapturedAt
                  ? `${saveLabel} • ${lastCapturedAt}`
                  : saveLabel}
            </span>
          </div>

          {interviewMode === 'text' ? (
            <div className="textarea-wrapper">
              <textarea
                id="text-interview-response"
                className="response-textarea"
                placeholder="Structure your answer using the STAR method (Situation, Task, Action, Result). Focus on communication, trade-off analysis, and measurable impact..."
                value={responses[currentIndex] || ''}
                onChange={(e) => handleResponseChange(e.target.value)}
                onBlur={handleTextareaBlur}
                maxLength={MAX_RESPONSE_CHARS}
                rows={10}
              />
              <div className="response-capture-telemetry">
                <div className="telemetry-metrics-left">
                  <span className="telemetry-metric">
                    <strong>{currentTextMetrics.wordCount}</strong> words
                  </span>
                  <span className="telemetry-sep">&bull;</span>
                  <span
                    className={`telemetry-metric ${
                      currentTextMetrics.isNearLimit ? 'near-limit' : ''
                    }`}
                  >
                    {currentTextMetrics.characterCount.toLocaleString()} /{' '}
                    {MAX_RESPONSE_CHARS.toLocaleString()} chars
                  </span>
                  <span className="telemetry-sep">&bull;</span>
                  <span
                    className={`telemetry-depth-pill ${
                      currentTextMetrics.meetsRecommendedDepth ? 'ready' : 'short'
                    }`}
                  >
                    {currentTextMetrics.isEmpty
                      ? `Target: ${MIN_RECOMMENDED_WORDS}+ words`
                      : currentTextMetrics.meetsRecommendedDepth
                        ? 'Good depth'
                        : `Add ${MIN_RECOMMENDED_WORDS - currentTextMetrics.wordCount} more words`}
                  </span>
                  {currentTextMetrics.cues.hasExampleCue && (
                    <span className="telemetry-cue-pill">Example</span>
                  )}
                  {currentTextMetrics.cues.hasMetricCue && (
                    <span className="telemetry-cue-pill">Metrics</span>
                  )}
                  {currentTextMetrics.cues.hasTradeoffCue && (
                    <span className="telemetry-cue-pill">Trade-offs</span>
                  )}
                </div>

                <div className="telemetry-actions-right">
                  {!currentTextMetrics.isEmpty && (
                    <button
                      type="button"
                      className="response-utility-btn danger"
                      onClick={handleClearCurrentResponse}
                      disabled={isCapturingResponse}
                      title="Clear draft for this question"
                    >
                      <Trash2 size={13} />
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    className="response-utility-btn"
                    onClick={handleSkipQuestion}
                    disabled={isCapturingResponse}
                    title="Mark this question as skipped and continue"
                  >
                    <SkipForward size={13} />
                    Skip Question
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="voice-interaction-wrapper">
              <div className={`mic-permission-bar tone-${micPermissionMeta.tone}`}>
                <div className="mic-permission-bar-left">
                  <span className="mic-permission-badge">
                    {micPermissionState === MICROPHONE_PERMISSION_STATES.GRANTED ? (
                      <CheckCircle2 size={14} />
                    ) : micPermissionState === MICROPHONE_PERMISSION_STATES.DENIED ||
                      micPermissionState === MICROPHONE_PERMISSION_STATES.UNAVAILABLE ? (
                      <MicOff size={14} />
                    ) : micPermissionState === MICROPHONE_PERMISSION_STATES.BUSY ? (
                      <ShieldAlert size={14} />
                    ) : (
                      <Mic size={14} />
                    )}
                    <span>{micPermissionMeta.label}</span>
                  </span>

                  {micPermissionState === MICROPHONE_PERMISSION_STATES.GRANTED &&
                    micDevices.length > 0 && (
                      <select
                        className="mic-device-select"
                        aria-label="Select microphone input"
                        value={selectedMicDeviceId}
                        onChange={(e) => setSelectedMicDeviceId(e.target.value)}
                        disabled={isRecordingActive}
                      >
                        {micDevices.map((device) => (
                          <option key={device.deviceId} value={device.deviceId}>
                            {device.label}
                          </option>
                        ))}
                      </select>
                    )}
                </div>

                <div className="mic-permission-bar-actions">
                  {micPermissionState === MICROPHONE_PERMISSION_STATES.PROMPT && (
                    <button
                      type="button"
                      className="mic-perm-btn primary"
                      onClick={() => requestMicPermission({ deviceId: selectedMicDeviceId })}
                      disabled={isRequestingMic}
                    >
                      <Mic size={13} />
                      <span>{isRequestingMic ? 'Requesting...' : 'Allow Microphone'}</span>
                    </button>
                  )}

                  {(micPermissionState === MICROPHONE_PERMISSION_STATES.DENIED ||
                    micPermissionState === MICROPHONE_PERMISSION_STATES.BUSY ||
                    micPermissionState === MICROPHONE_PERMISSION_STATES.UNAVAILABLE) &&
                    micErrorInfo?.canRetry !== false && (
                      <button
                        type="button"
                        className="mic-perm-btn primary"
                        onClick={
                          micPermissionState === MICROPHONE_PERMISSION_STATES.DENIED
                            ? refreshMicPermission
                            : () => requestMicPermission({ deviceId: selectedMicDeviceId })
                        }
                        disabled={isRequestingMic}
                      >
                        <RefreshCw size={13} />
                        <span>
                          {micPermissionState === MICROPHONE_PERMISSION_STATES.DENIED
                            ? 'Re-check Access'
                            : 'Retry Microphone'}
                        </span>
                      </button>
                    )}

                  <button
                    type="button"
                    className="mic-perm-btn ghost"
                    onClick={handleSwitchToTextMode}
                  >
                    Switch to Text Mode
                  </button>
                </div>
              </div>

              {(micErrorInfo ||
                recorderError ||
                (!audioRecordingSupported &&
                  micPermissionState !== MICROPHONE_PERMISSION_STATES.UNAVAILABLE) ||
                (!speechRecognitionSupported &&
                  micPermissionState === MICROPHONE_PERMISSION_STATES.GRANTED)) && (
                <div
                  className={`mic-permission-alert tone-${
                    micErrorInfo
                      ? micPermissionMeta.tone
                      : recorderError
                        ? 'danger'
                        : 'warning'
                  }`}
                  role="alert"
                >
                  <div className="mic-alert-header">
                    <ShieldAlert size={16} />
                    <strong>
                      {micErrorInfo?.title ||
                        recorderError?.title ||
                        (!audioRecordingSupported
                          ? 'Audio Recording Unavailable in This Browser'
                          : 'Speech Transcription Unavailable in This Browser')}
                    </strong>
                  </div>
                  <p className="mic-alert-message">
                    {micErrorInfo?.message ||
                      recorderError?.message ||
                      (!audioRecordingSupported
                        ? 'Your browser does not support MediaRecorder audio capture. You can type your response below or switch to Text Mode.'
                        : 'Audio recording is supported, but live SpeechRecognition transcription is unavailable in this browser. Your spoken audio will still be recorded for review.')}
                  </p>
                  {micErrorInfo?.troubleshootingSteps?.length > 0 && (
                    <ul className="mic-alert-steps">
                      {micErrorInfo.troubleshootingSteps.map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="bot-avatar-area">
                <div className={`bot-avatar ${isBotSpeaking ? 'speaking' : ''}`}>
                  {micPermissionState === MICROPHONE_PERMISSION_STATES.DENIED ||
                  micPermissionState === MICROPHONE_PERMISSION_STATES.UNAVAILABLE ? (
                    <MicOff className="bot-mic-icon" size={36} />
                  ) : (
                    <Mic className="bot-mic-icon" size={36} />
                  )}
                </div>
                <div className="bot-status">
                  {isSynthesizingSpeech
                    ? 'Generating AI question audio...'
                    : isBotSpeaking
                      ? 'AI Interviewer is speaking...'
                      : isRequestingMic || isStartingRecording
                      ? 'Initializing microphone & recorder...'
                      : isRecording
                        ? 'Recording audio response...'
                        : isRecordingPaused
                          ? 'Audio recording paused'
                          : micPermissionState === MICROPHONE_PERMISSION_STATES.DENIED
                            ? 'Microphone access blocked — allow access or type below'
                            : micPermissionState === MICROPHONE_PERMISSION_STATES.UNAVAILABLE
                              ? 'No microphone detected — type below or switch to Text Mode'
                              : currentAudioRecording
                                ? 'Audio response recorded — listen below or re-record'
                                : 'Ready for your spoken response'}
                </div>
              </div>

              <div className="candidate-voice-area">
                <div className="voice-recording-controls">
                  <button
                    type="button"
                    className={`record-btn ${isRecording ? 'recording' : ''} ${
                      isRecordingPaused ? 'paused' : ''
                    }`}
                    onClick={handleToggleVoiceRecording}
                    disabled={
                      !isRecordingActive &&
                      (isBotSpeaking ||
                        isRequestingMic ||
                        isStartingRecording ||
                        !audioRecordingSupported ||
                        micPermissionState === MICROPHONE_PERMISSION_STATES.UNAVAILABLE)
                    }
                  >
                    {isRecordingActive ? (
                      <Square size={18} fill="currentColor" />
                    ) : micPermissionState === MICROPHONE_PERMISSION_STATES.DENIED ? (
                      <MicOff size={22} />
                    ) : (
                      <Mic size={22} />
                    )}
                    {isRequestingMic || isStartingRecording
                      ? 'Initializing...'
                      : isRecordingActive
                        ? 'Stop Recording'
                        : micPermissionState === MICROPHONE_PERMISSION_STATES.PROMPT
                          ? 'Enable Mic & Record'
                          : micPermissionState === MICROPHONE_PERMISSION_STATES.DENIED
                            ? 'Retry Microphone & Record'
                            : currentAudioRecording
                              ? 'Re-record Answer'
                              : 'Start Recording'}
                  </button>

                  {isRecordingActive && (
                    <button
                      type="button"
                      className="record-pause-btn"
                      onClick={handleTogglePauseRecording}
                    >
                      {isRecordingPaused ? <Play size={16} /> : <Pause size={16} />}
                      <span>{isRecordingPaused ? 'Resume' : 'Pause'}</span>
                    </button>
                  )}

                  {isRecordingActive && (
                    <div
                      className={`recording-duration-pill ${
                        isRecordingPaused ? 'paused' : 'live'
                      }`}
                      aria-live="polite"
                    >
                      <span className="rec-status-dot" aria-hidden="true"></span>
                      <span>{formatRecordingDuration(recordingDurationMs)}</span>
                    </div>
                  )}
                </div>

                {speechTranscriptNote && (
                  <p className="speech-transcript-note" role="status">
                    {speechTranscriptNote}
                  </p>
                )}

                {currentAudioRecording && !isRecordingActive && (
                  <div className="recorded-audio-card">
                    <div className="recorded-audio-meta">
                      <span className="recorded-audio-badge">
                        <Volume2 size={14} />
                        <span>Recorded Answer</span>
                      </span>
                      <span className="recorded-audio-details">
                        {getAudioFormatLabel(currentAudioRecording.mimeType)} &bull;{' '}
                        {formatRecordingDuration(currentAudioRecording.durationMs)} &bull;{' '}
                        {formatAudioSize(currentAudioRecording.sizeBytes)}
                      </span>
                    </div>
                    <div className="recorded-audio-player-row">
                      <audio
                        className="recorded-audio-player"
                        controls
                        src={currentAudioRecording.url}
                        preload="metadata"
                      />
                      <button
                        type="button"
                        className="transcribe-audio-btn"
                        onClick={() =>
                          transcribeRecordedAudio(currentAudioRecording, currentIndex, {
                            baseText: '',
                          })
                        }
                        disabled={isTranscribing}
                        title="Transcribe recorded audio using Speech-to-Text API"
                      >
                        <Sparkles size={15} />
                        <span>{isTranscribing ? 'Transcribing...' : 'Transcribe Audio'}</span>
                      </button>
                      <button
                        type="button"
                        className="delete-audio-btn"
                        onClick={() => clearAudioRecording(currentIndex)}
                        disabled={isTranscribing}
                        title="Delete recorded audio for this question"
                      >
                        <Trash2 size={15} />
                        <span>Delete Audio</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="transcript-box">
                  {isRecording && (
                    <div className="recording-wave" aria-label="Live microphone input level">
                      {audioLevels.map((level, idx) => (
                        <span
                          key={idx}
                          className="wave-bar live-level"
                          style={{ transform: `scaleY(${level})` }}
                        ></span>
                      ))}
                    </div>
                  )}
                  <textarea
                    className="transcript-textarea"
                    placeholder="Your spoken words will appear here as you speak (or type directly)..."
                    value={responses[currentIndex] || ''}
                    onChange={(e) => handleResponseChange(e.target.value)}
                    rows={4}
                  />
                </div>

                {String(responses[currentIndex] || '').trim() && !isRecordingActive && (
                  <div className="transcript-processing-bar">
                    <div className="transcript-processing-actions">
                      <button
                        type="button"
                        className="process-transcript-btn"
                        onClick={() => handleProcessCurrentTranscript({ removeFillers: true })}
                        disabled={isProcessingTranscript || isTranscribing}
                        title="Clean filler words, normalize punctuation, and analyze transcript"
                      >
                        <Sparkles size={14} />
                        <span>
                          {isProcessingTranscript ? 'Processing...' : 'Clean & Process Transcript'}
                        </span>
                      </button>
                    </div>
                    {transcriptAnalysisByQuestion[String(currentIndex)] && (
                      <div className="transcript-analysis-metrics">
                        <span className="transcript-metric-pill">
                          {transcriptAnalysisByQuestion[String(currentIndex)].wordCount ?? 0} words
                        </span>
                        {transcriptAnalysisByQuestion[String(currentIndex)].estimatedWpm ? (
                          <span className="transcript-metric-pill">
                            {transcriptAnalysisByQuestion[String(currentIndex)].estimatedWpm} WPM (
                            {transcriptAnalysisByQuestion[String(currentIndex)].paceLabel})
                          </span>
                        ) : null}
                        <span className="transcript-metric-pill">
                          {transcriptAnalysisByQuestion[String(currentIndex)].fillerCount ?? 0}{' '}
                          fillers
                        </span>
                        <span className="transcript-metric-pill clarity">
                          Clarity: {transcriptAnalysisByQuestion[String(currentIndex)].clarityScore ?? 0}%
                        </span>
                      </div>
                    )}
                    {transcriptAnalysisByQuestion[String(currentIndex)]?.warnings?.length > 0 && (
                      <p className="transcript-analysis-warning">
                        {transcriptAnalysisByQuestion[String(currentIndex)].warnings[0]}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="card-footer-controls">
            <div className="completion-progress-group">
              <div className="completion-label-row">
                <span className="completion-title">OVERALL COMPLETION</span>
                <span className="completion-percentage">{completionPercent}% COMPLETE</span>
              </div>
              <div className="progress-bar-track">
                <div
                  className="progress-bar-fill"
                  style={{ width: `${completionPercent}%` }}
                ></div>
              </div>
            </div>

            <div className="nav-and-submit-group">
              <div className="nav-buttons-pair">
                <button
                  type="button"
                  className="nav-control-btn prev-btn"
                  onClick={handlePrev}
                  disabled={currentIndex === 0}
                >
                  <ChevronLeft size={16} />
                  Previous
                </button>
                <button
                  type="button"
                  className="nav-control-btn next-btn"
                  onClick={handleNext}
                  disabled={currentIndex === totalQ - 1}
                >
                  Next Question
                  <ChevronRight size={16} />
                </button>
              </div>

              <button
                type="button"
                className="capture-save-btn"
                onClick={handleCaptureAndNext}
                disabled={isCapturingResponse}
              >
                <Save size={15} />
                {isCapturingResponse
                  ? 'Saving...'
                  : currentIndex < totalQ - 1
                    ? 'Save & Next'
                    : 'Save Response'}
              </button>

              <button
                type="button"
                className="ai-turn-btn"
                onClick={handleSubmitTurnToAgent}
                disabled={isAgentResponding}
              >
                <Send size={15} />
                {isAgentResponding ? 'Analyzing...' : 'Check with AI Interviewer'}
              </button>

              <button
                type="button"
                className="finalize-submit-btn"
                onClick={handleSubmitInterview}
              >
                <Check size={16} />
                Finalize &amp; Submit Interview
              </button>
            </div>
          </div>
        </div>

        {/* Bottom 3 Tip Cards */}
        <div className="tips-grid">
          <div className="tip-card">
            <div className="tip-icon-box">
              <MessageSquare size={18} />
            </div>
            <div className="tip-text-box">
              <h5>TONE ANALYSIS</h5>
              <p>
                Maintain a professional, collaborative tone throughout your spoken and written responses.
              </p>
            </div>
          </div>

          <div className="tip-card">
            <div className="tip-icon-box">
              <Clock size={18} />
            </div>
            <div className="tip-text-box">
              <h5>TIMING TIP</h5>
              <p>
                Aim for 3-4 minutes per response to ensure you cover depth without losing momentum.
              </p>
            </div>
          </div>

          <div className="tip-card">
            <div className="tip-icon-box">
              <CheckCircle2 size={18} />
            </div>
            <div className="tip-text-box">
              <h5>AUTO-SAVE</h5>
              <p>
                All responses are securely saved to your session. You can return to previous questions if time permits.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Footer Bar */}
      <footer className="session-footer">
        <span className="copyright-text">
          &copy; 2026 INTELLIHIRE AI RECRUITMENT PLATFORM
        </span>
        <div className="footer-links">
          <button
            type="button"
            className="footer-link-btn"
            onClick={() => navigate('/candidate/mock-interviews/history')}
          >
            SESSION HISTORY
          </button>
          <span className="bullet-dot">&bull;</span>
          <button
            type="button"
            className="footer-link-btn danger-link"
            onClick={handleEndEarly}
          >
            END SESSION EARLY
          </button>
        </div>
      </footer>

      {/* Hint Modal */}
      {showHintModal && (
        <div className="modal-backdrop" onClick={() => setShowHintModal(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Question Guidance</h3>
              <button type="button" className="close-btn" onClick={() => setShowHintModal(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <p>{currentQ.hint || 'No specific hint provided for this question.'}</p>

              <div className="ai-hint-section">
                <button
                  type="button"
                  className="ai-hint-request-btn"
                  onClick={handleRequestAiHint}
                  disabled={isLoadingHint}
                >
                  <Sparkles size={14} />
                  {isLoadingHint ? 'Generating Tailored Hint...' : 'Ask AI Coach for Tailored Hint'}
                </button>

                {aiHint && (
                  <div className="ai-hint-box">
                    <div className="ai-hint-text">{aiHint.hint}</div>
                    {Array.isArray(aiHint.keyPoints) && aiHint.keyPoints.length > 0 && (
                      <ul className="ai-hint-points">
                        {aiHint.keyPoints.map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                    )}
                    {aiHint.exampleStructure && (
                      <div className="ai-hint-structure">
                        <strong>Suggested Structure:</strong> {aiHint.exampleStructure}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {showSubmitConfirm && (
        <div className="modal-backdrop" onClick={() => !isSubmittingFinal && setShowSubmitConfirm(false)}>
          <div className="modal-box confirm-box" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Finalize &amp; Submit Interview?</h3>
              <button
                type="button"
                className="close-btn"
                onClick={() => setShowSubmitConfirm(false)}
                disabled={isSubmittingFinal}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <p>
                You have answered <strong>{answeredCount}</strong> out of {totalQ} questions ({completionPercent}% complete). Once submitted, your answers will be evaluated by the AI Interviewer.
              </p>
              <div className="confirm-capture-breakdown">
                <div className="breakdown-stat">
                  <span className="breakdown-val">{captureSummary.capturedCount + captureSummary.submittedCount}</span>
                  <span className="breakdown-lbl">Captured / Submitted</span>
                </div>
                <div className="breakdown-stat">
                  <span className="breakdown-val">{captureSummary.draftCount}</span>
                  <span className="breakdown-lbl">Saved Drafts</span>
                </div>
                <div className="breakdown-stat">
                  <span className="breakdown-val">{captureSummary.skippedCount}</span>
                  <span className="breakdown-lbl">Skipped</span>
                </div>
                <div className="breakdown-stat">
                  <span className="breakdown-val">{captureSummary.unansweredCount}</span>
                  <span className="breakdown-lbl">Unanswered</span>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="modal-cancel-btn"
                onClick={() => setShowSubmitConfirm(false)}
                disabled={isSubmittingFinal}
              >
                Continue Session
              </button>
              <button
                type="button"
                className="modal-confirm-btn"
                onClick={confirmFinalize}
                disabled={isSubmittingFinal}
              >
                {isSubmittingFinal ? 'Evaluating Interview...' : 'Submit Interview Now'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Time Expired Modal */}
      {showTimeExpiredModal && (
        <div className="modal-backdrop">
          <div className="modal-box confirm-box timer-expired-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="timer-expired-title">
                <AlertTriangle size={20} className="timer-expired-icon" />
                <h3>Interview Time Complete</h3>
              </div>
              <button
                type="button"
                className="close-btn"
                onClick={() => setShowTimeExpiredModal(false)}
                disabled={isSubmittingFinal}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <p>
                Your allocated session time of <strong>{formatTime(timeLimitSeconds)}</strong> has elapsed.
                All typed drafts have been saved — you have answered <strong>{answeredCount}</strong> out of{' '}
                {totalQ} questions ({completionPercent}% complete).
              </p>
              <div className="confirm-capture-breakdown">
                <div className="breakdown-stat">
                  <span className="breakdown-val">{captureSummary.capturedCount + captureSummary.submittedCount}</span>
                  <span className="breakdown-lbl">Captured / Submitted</span>
                </div>
                <div className="breakdown-stat">
                  <span className="breakdown-val">{captureSummary.draftCount}</span>
                  <span className="breakdown-lbl">Saved Drafts</span>
                </div>
                <div className="breakdown-stat">
                  <span className="breakdown-val">{captureSummary.skippedCount}</span>
                  <span className="breakdown-lbl">Skipped</span>
                </div>
                <div className="breakdown-stat">
                  <span className="breakdown-val">{captureSummary.unansweredCount}</span>
                  <span className="breakdown-lbl">Unanswered</span>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="modal-cancel-btn"
                onClick={handleExtendGraceTime}
                disabled={isSubmittingFinal || isTimerSyncing}
              >
                +2 Min Wrap-Up Time
              </button>
              <button
                type="button"
                className="modal-confirm-btn"
                onClick={confirmFinalize}
                disabled={isSubmittingFinal}
              >
                {isSubmittingFinal ? 'Evaluating Interview...' : 'Submit & View Feedback'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
