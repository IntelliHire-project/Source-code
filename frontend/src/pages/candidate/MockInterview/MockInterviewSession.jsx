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
  Sparkles,
  Send,
  Volume2,
  RefreshCw,
} from 'lucide-react';
import {
  startMockInterviewSession,
  getMockInterviewSessionById,
  saveMockInterviewSessionProgress,
  submitMockInterviewSessionTurn,
  requestMockInterviewSessionHint,
  completeMockInterviewSession,
  abandonMockInterviewSession,
  loadJdQuestionsIntoSession,
  generateMockInterviewQuestions,
} from '../../../api/mockInterviewApi';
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

const SESSION_DURATION_SECONDS = 15 * 60;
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

  const [isInitializing, setIsInitializing] = useState(false);
  const [isLoadingJdQuestions, setIsLoadingJdQuestions] = useState(false);
  const [isAutoSaving, setIsAutoSaving] = useState(false);
  const [saveLabel, setSaveLabel] = useState('Auto-saved');
  const [showHintModal, setShowHintModal] = useState(false);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [isSubmittingFinal, setIsSubmittingFinal] = useState(false);

  const [agentTurn, setAgentTurn] = useState(null);
  const [isAgentResponding, setIsAgentResponding] = useState(false);
  const [agentError, setAgentError] = useState(null);

  const [aiHint, setAiHint] = useState(null);
  const [isLoadingHint, setIsLoadingHint] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [isBotSpeaking, setIsBotSpeaking] = useState(false);

  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timeLeft, setTimeLeft] = useState(SESSION_DURATION_SECONDS);

  const initStartedRef = useRef(false);
  const autoSaveTimerRef = useRef(null);
  const recognitionRef = useRef(null);

  const currentQ = questionsList[currentIndex] || DEFAULT_SESSION_QUESTIONS[0];
  const totalQ = questionsList.length;
  const remainingCount = Math.max(0, totalQ - (currentIndex + 1));

  const speakText = (text) => {
    if (interviewMode !== 'voice' || !text || typeof window === 'undefined' || !window.speechSynthesis) {
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.onstart = () => setIsBotSpeaking(true);
    utterance.onend = () => setIsBotSpeaking(false);
    utterance.onerror = () => setIsBotSpeaking(false);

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
            if (Array.isArray(s.questions) && s.questions.length > 0) {
              const normalized = s.questions.map(normalizeQuestionItem);
              setQuestionsList(normalized);
              setResponses({
                ...buildEmptyResponses(normalized),
                ...(s.responses && typeof s.responses === 'object' ? s.responses : {}),
              });
            } else if (s.responses && typeof s.responses === 'object') {
              setResponses((prev) => ({ ...prev, ...s.responses }));
            }
            if (Number.isInteger(s.currentQuestionIndex)) {
              setCurrentIndex(s.currentQuestionIndex);
            }
            if (Number(s.durationSeconds) > 0) {
              const elapsed = Number(s.durationSeconds);
              setElapsedSeconds(elapsed);
              setTimeLeft(Math.max(0, SESSION_DURATION_SECONDS - elapsed));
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

        if (!hasSeededJdQuestions && Array.isArray(res.session.questions) && res.session.questions.length > 0) {
          const loadedQuestions = res.session.questions.map(normalizeQuestionItem);
          setQuestionsList(loadedQuestions);
          setResponses(buildEmptyResponses(loadedQuestions));
          setCurrentIndex(0);
          if (res.session.roleTitle) setRoleTitle(res.session.roleTitle);
        }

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

  // Countdown & elapsed duration timer
  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft((prev) => (prev > 0 ? prev - 1 : 0));
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Speak question in voice mode when active question changes
  useEffect(() => {
    if (interviewMode === 'voice' && currentQ?.question) {
      speakText(currentQ.question);
      return () => {
        if (typeof window !== 'undefined' && window.speechSynthesis) {
          window.speechSynthesis.cancel();
        }
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIndex, interviewMode, currentQ?.question]);

  // Clear pending autosave & speech recognition on unmount
  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
    };
  }, []);

  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const persistProgress = async (nextResponses, nextIndex, overrides = {}) => {
    if (!sessionId) {
      setIsAutoSaving(false);
      setSaveLabel('Auto-saved');
      return;
    }
    try {
      await saveMockInterviewSessionProgress(sessionId, {
        responses: nextResponses,
        currentQuestionIndex: nextIndex,
        durationSeconds: elapsedSeconds,
        interviewMode: overrides.interviewMode || interviewMode,
        persona: overrides.persona || persona,
      });
      setSaveLabel('Saved to session');
    } catch {
      setSaveLabel('Saved locally');
    } finally {
      setIsAutoSaving(false);
    }
  };

  const handleResponseChange = (text) => {
    const updatedResponses = {
      ...responses,
      [currentIndex]: text,
    };
    setResponses(updatedResponses);
    setIsAutoSaving(true);
    setSaveLabel('Auto-saving...');

    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      persistProgress(updatedResponses, currentIndex);
    }, 650);
  };

  const handleToggleVoiceRecording = () => {
    if (isRecording) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
      setIsRecording(false);
      return;
    }

    const SpeechRecognition =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (!SpeechRecognition) {
      setIsRecording(true);
      return;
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
          const existing = responses[currentIndex] || '';
          const combined = `${existing}${existing && !existing.endsWith(' ') ? ' ' : ''}${spokenChunk.trim()}`;
          handleResponseChange(combined);
        }
      };

      recognition.onerror = () => setIsRecording(false);
      recognition.onend = () => setIsRecording(false);

      recognitionRef.current = recognition;
      recognition.start();
      setIsRecording(true);
    } catch {
      setIsRecording(false);
    }
  };

  const handleSubmitTurnToAgent = async () => {
    const answerText = String(responses[currentIndex] || '').trim();
    if (!answerText) {
      setAgentError('Please enter or record your response before asking the AI Interviewer for feedback.');
      return;
    }

    setAgentError(null);
    setIsAgentResponding(true);

    try {
      if (sessionId) {
        const res = await submitMockInterviewSessionTurn(sessionId, {
          answer: answerText,
          questionIndex: currentIndex,
          durationSeconds: elapsedSeconds,
        });
        if (res?.agentResponse) {
          setAgentTurn(res.agentResponse);
          if (interviewMode === 'voice' && res.agentResponse.interviewerMessage) {
            speakText(res.agentResponse.interviewerMessage);
          }
        }
      } else {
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
        setQuestionsList(nextQuestions);
        setResponses(buildEmptyResponses(nextQuestions));
        setCurrentIndex(0);
        setAiHint(null);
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

  // Calculate overall completion based on answered questions
  const answeredCount = Object.values(responses).filter((r) => r && r.trim().length > 0).length;
  const completionPercent = Math.round((answeredCount / totalQ) * 100);

  const handlePrev = () => {
    if (currentIndex > 0) {
      const nextIdx = currentIndex - 1;
      setCurrentIndex(nextIdx);
      setAiHint(null);
      setAgentError(null);
      persistProgress(responses, nextIdx);
    }
  };

  const handleNext = () => {
    if (currentIndex < totalQ - 1) {
      const nextIdx = currentIndex + 1;
      setCurrentIndex(nextIdx);
      setAiHint(null);
      setAgentError(null);
      persistProgress(responses, nextIdx);
    }
  };

  const handleSubmitInterview = () => {
    setShowSubmitConfirm(true);
  };

  const confirmFinalize = async () => {
    setIsSubmittingFinal(true);
    let evaluation = null;
    let finalScore = Math.max(40, Math.min(95, 50 + Math.round((answeredCount / totalQ) * 40)));
    let finalSessionId = sessionCode || '#INT-99218';

    try {
      if (sessionId) {
        const res = await completeMockInterviewSession(sessionId, {
          responses,
          durationSeconds: elapsedSeconds,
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
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
        }
      } catch {}
      if (sessionId) {
        await abandonMockInterviewSession(sessionId, {
          responses,
          durationSeconds: elapsedSeconds,
          currentQuestionIndex: currentIndex,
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
            <div className="timer-box">
              <Clock size={18} className="timer-icon" />
              <div className="timer-text-group">
                <span className="timer-label">TIME REMAINING</span>
                <span className="timer-countdown">{formatTime(timeLeft)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Main Question & Response Card */}
        <div className="main-question-card">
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
            <button
              type="button"
              className="hint-help-btn"
              onClick={() => setShowHintModal(true)}
              title="View Guidance Hint"
            >
              <HelpCircle size={18} />
            </button>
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
                    onClick={() => speakText(agentTurn.interviewerMessage)}
                  >
                    <Volume2 size={14} />
                    Replay Audio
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

          <div className="response-header-row">
            <label className="response-label">YOUR RESPONSE</label>
            <span className="autosave-status">
              {isAutoSaving ? 'Auto-saving...' : saveLabel}
            </span>
          </div>

          {interviewMode === 'text' ? (
            <div className="textarea-wrapper">
              <textarea
                className="response-textarea"
                placeholder="Structure your answer using the STAR method (Situation, Task, Action, Result). Focus on communication, trade-off analysis, and measurable impact..."
                value={responses[currentIndex] || ''}
                onChange={(e) => handleResponseChange(e.target.value)}
                rows={10}
              />
            </div>
          ) : (
            <div className="voice-interaction-wrapper">
              <div className="bot-avatar-area">
                <div className={`bot-avatar ${isBotSpeaking ? 'speaking' : ''}`}>
                  <Mic className="bot-mic-icon" size={36} />
                </div>
                <div className="bot-status">
                  {isBotSpeaking
                    ? 'AI Interviewer is speaking...'
                    : isRecording
                      ? 'Listening & transcribing...'
                      : 'Ready for your spoken response'}
                </div>
              </div>

              <div className="candidate-voice-area">
                <button
                  type="button"
                  className={`record-btn ${isRecording ? 'recording' : ''}`}
                  onClick={handleToggleVoiceRecording}
                  disabled={isBotSpeaking}
                >
                  <Mic size={22} />
                  {isRecording ? 'Stop Recording' : 'Start Recording'}
                </button>

                <div className="transcript-box">
                  {isRecording && (
                    <div className="recording-wave">
                      <span className="wave-bar"></span>
                      <span className="wave-bar"></span>
                      <span className="wave-bar"></span>
                      <span className="wave-bar"></span>
                      <span className="wave-bar"></span>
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
    </div>
  );
}
