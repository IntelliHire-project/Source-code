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
} from 'lucide-react';
import {
  startMockInterviewSession,
  getMockInterviewSessionById,
  saveMockInterviewSessionProgress,
  submitMockInterviewSessionTurn,
  requestMockInterviewSessionHint,
  completeMockInterviewSession,
  abandonMockInterviewSession,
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

  const resumeSessionId = location.state?.sessionId || searchParams.get('sessionId') || null;
  const initialRoleTitle = location.state?.roleTitle || 'Technical Strategy Lead Interview';
  const initialCandidateName = location.state?.candidateName || 'Candidate';
  const initialMode = location.state?.interviewMode || 'text';
  const initialQuestions =
    Array.isArray(location.state?.questionsList) && location.state.questionsList.length > 0
      ? location.state.questionsList
      : DEFAULT_SESSION_QUESTIONS;
  const initialIndex = location.state?.startIndex ?? 0;

  const [sessionId, setSessionId] = useState(null);
  const [sessionCode, setSessionCode] = useState(null);
  const [roleTitle, setRoleTitle] = useState(initialRoleTitle);
  const [candidateName, setCandidateName] = useState(initialCandidateName);
  const [interviewMode, setInterviewMode] = useState(initialMode);
  const [persona, setPersona] = useState(location.state?.persona || 'balanced');
  const [questionsList, setQuestionsList] = useState(initialQuestions);
  const [currentIndex, setCurrentIndex] = useState(
    initialIndex >= 0 && initialIndex < initialQuestions.length ? initialIndex : 0
  );
  const [responses, setResponses] = useState(() => {
    const initialMap = {};
    initialQuestions.forEach((_, idx) => {
      initialMap[idx] = '';
    });
    return initialMap;
  });

  const [isInitializing, setIsInitializing] = useState(false);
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
          setSessionId(s.id);
          setSessionCode(s.sessionCode);
          if (s.roleTitle) setRoleTitle(s.roleTitle);
          if (s.candidateName) setCandidateName(s.candidateName);
          if (s.interviewMode) setInterviewMode(s.interviewMode);
          if (s.persona) setPersona(s.persona);
          if (Array.isArray(s.questions) && s.questions.length > 0) {
            setQuestionsList(
              s.questions.map((q, idx) => ({
                ...q,
                id: q.id ?? idx + 1,
                category: q.category || q.topic || 'Core Competency',
                question: q.question || q.description || '',
                hint: q.hint || 'Structure your answer with concrete examples and trade-offs.',
              }))
            );
          }
          if (s.responses && typeof s.responses === 'object') {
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

        const res = await startMockInterviewSession({
          roleId: location.state?.roleId || undefined,
          roleTitle: initialRoleTitle,
          category: location.state?.category || undefined,
          candidateName: initialCandidateName,
          jobDescription: location.state?.jobDescription || undefined,
          jdAnalysis: location.state?.jdAnalysis || undefined,
          questions: initialQuestions,
          interviewMode: initialMode,
          persona,
          focusType: location.state?.focusType || 'balanced',
          difficulty: location.state?.difficulty || 'mixed',
        });

        if (cancelled || !res?.session) return;
        setSessionId(res.session.id);
        setSessionCode(res.session.sessionCode);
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
            <div className="category-pill">{currentQ.category || 'Scenario Based'}</div>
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
