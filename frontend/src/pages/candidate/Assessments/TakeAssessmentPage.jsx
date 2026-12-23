import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import {
  Clock,
  CheckCircle2,
  AlertCircle,
  Flag,
  ChevronLeft,
  ChevronRight,
  Send,
  Save,
  Play,
  FileCode,
  ArrowLeft,
  Lock,
  Sparkles,
  Info,
  Loader2,
  LogOut,
  Mail,
  RefreshCw
} from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import {
  getAssessmentById,
  submitAssessment,
  resolveAssessmentInvite,
  startAssessmentInvite
} from '../../../api/assessmentApi';
import { buildSignInUrl, roleHomePath } from '../../../utils/roleRoutes';
import {
  buildAssessmentDraftKey,
  loadAssessmentDraft,
  saveAssessmentDraft,
  clearAssessmentDraft,
  isQuestionAnswered
} from '../../../utils/assessmentInviteUtils';
import './TakeAssessmentPage.css';

/* ── MULTI-LANGUAGE STARTER TEMPLATES ── */
const LANGUAGE_TEMPLATES = {
  javascript: `function solution(input) {
  // Write your JavaScript (Node.js) solution here
  let timeout;
  return function(...args) {
    const context = this;
    clearTimeout(timeout);
    timeout = setTimeout(() => func.apply(context, args), 300);
  };
}`,
  python: `def solution(input_val):
    # Write your Python 3.10 solution here
    # Example: debounce or target calculation logic
    pass`,
  java: `public class Solution {
    public static Object solution(Object input) {
        // Write your Java solution here
        return null;
    }
}`,
  cpp: `#include <iostream>
using namespace std;

auto solution(auto input) {
    // Write your C++20 solution here
    return 0;
}`
};

/* ── MOCK ASSESSMENT DATA FOR CANDIDATE ── */
const SAMPLE_ASSESSMENTS = {
  'A-001': {
    id: 'A-001',
    title: 'Senior Frontend Engineer Assessment',
    jobRole: 'Senior Software Engineer — React',
    company: 'TechFlow Systems',
    durationMinutes: 45,
    passingScore: 70,
    totalPoints: 100,
    instructions: [
      'Ensure a stable internet connection during the assessment session.',
      'Do not refresh or navigate away from the test window while the timer is active.',
      'Each question carries weightage based on complexity and skill domain category.',
      'Coding assessments are evaluated against public sample test cases & hidden edge test cases.'
    ],
    questions: [
      {
        id: 'Q1',
        title: 'React Virtual DOM & Reconciliation',
        category: 'Frontend Core',
        type: 'mcq',
        points: 15,
        prompt: 'Which of the following best describes React\'s Reconciliation algorithm when comparing Virtual DOM trees?',
        options: [
          'It re-renders every single node from the root down whenever state changes.',
          'It uses a heuristic O(n) algorithm by comparing element types and key attributes.',
          'It forces a full DOM re-parsing using innerHTML injection.',
          'It creates a synchronous thread block on the main browser thread.'
        ],
      },
      {
        id: 'Q2',
        title: 'State Management & Custom Hooks',
        category: 'React & State',
        type: 'multi',
        points: 20,
        prompt: 'Which statements are TRUE regarding custom React hooks? (Select all that apply)',
        options: [
          'Custom hooks must always start with the keyword "use".',
          'Custom hooks can call other built-in or custom hooks.',
          'Custom hooks share state between different component instances.',
          'Custom hooks isolate stateful logic so each call gets isolated state.'
        ],
      },
      {
        id: 'Q3',
        title: 'Web Performance & Lazy Loading',
        category: 'Performance & Architecture',
        type: 'text',
        points: 25,
        prompt: 'Explain how code-splitting, lazy loading, and React.memo improve web application performance under heavy traffic loads.',
      },
      {
        id: 'Q4',
        title: 'Algorithm: Custom Debounce Utility',
        category: 'Algorithms & Data Structures',
        type: 'coding',
        points: 40,
        prompt: 'Implement a custom debounce function that delays invoking the target function until after `wait` milliseconds have elapsed since the last time the debounced function was invoked.',
        inputFormat: 'fn (Function), wait (Integer in milliseconds)',
        outputFormat: 'Debounced function wrapping target call',
        constraints: '0 <= wait <= 5000ms | Memory Limit: 256MB | Time Limit: 2000ms',
        publicTestCases: [
          { input: 'debounce(fn, 300) -> Rapid trigger 5 times in 50ms', expected: 'Function called exactly 1 time at t=350ms' },
          { input: 'debounce(fn, 100) -> Trigger at t=0, t=150', expected: 'Function called 2 times (at t=100ms and t=250ms)' }
        ],
        hiddenTestCasesCount: 3,
        defaultCode: LANGUAGE_TEMPLATES.javascript,
        language: 'javascript',
        sampleTestOutput: '✔ Test Case 1 (Rapid burst trigger): PASSED (Execution delayed by 300ms)\n✔ Test Case 2 (Sequential spaced calls): PASSED\n🔒 3 Hidden Evaluation Test Cases will run on final submission.'
      }
    ]
  },
  'shortlist-2048': {
    id: 'shortlist-2048',
    title: 'Full Stack Engineering Evaluation',
    jobRole: 'Lead Full Stack Engineer',
    company: 'IntelliHire Tech',
    durationMinutes: 60,
    passingScore: 75,
    totalPoints: 100,
    instructions: [
      'You have 60 minutes to complete 3 questions.',
      'Auto-save is active every 5 seconds.',
      'Coding questions require manual technical review before final score confirmation.'
    ],
    questions: [
      {
        id: 'Q101',
        title: 'REST API & Idempotency',
        category: 'Backend Engineering',
        type: 'mcq',
        points: 30,
        prompt: 'Which HTTP method is naturally non-idempotent according to RFC specifications?',
        options: ['GET', 'PUT', 'DELETE', 'POST']
      },
      {
        id: 'Q102',
        title: 'Database Indexing Strategy',
        category: 'Databases & SQL',
        type: 'text',
        points: 30,
        prompt: 'Describe B-Tree vs Hash indexes in relational databases and when to choose compound indexes for complex queries.'
      },
      {
        id: 'Q103',
        title: 'Coding Challenge: Two Sum Target Index',
        category: 'Algorithms & Data Structures',
        type: 'coding',
        points: 40,
        prompt: 'Write an efficient function that returns the indices of two numbers such that they add up to a target value.',
        inputFormat: 'nums (Array of Integers), target (Integer)',
        outputFormat: 'Array of two indices [i, j]',
        constraints: '2 <= nums.length <= 10^5 | -10^9 <= nums[i] <= 10^9',
        publicTestCases: [
          { input: 'nums = [2, 7, 11, 15], target = 9', expected: '[0, 1]' },
          { input: 'nums = [3, 2, 4], target = 6', expected: '[1, 2]' }
        ],
        hiddenTestCasesCount: 4,
        defaultCode: `function twoSum(nums, target) {\n  const map = new Map();\n  for (let i = 0; i < nums.length; i++) {\n    const diff = target - nums[i];\n    if (map.has(diff)) {\n      return [map.get(diff), i];\n    }\n    map.set(nums[i], i);\n  }\n  return [];\n}`,
        language: 'javascript',
        sampleTestOutput: '✔ Test Case 1: nums=[2,7,11,15], target=9 -> Output: [0,1] PASSED\n✔ Test Case 2: nums=[3,2,4], target=6 -> Output: [1,2] PASSED\n🔒 4 Hidden Edge Test Cases queued for final grading.'
      }
    ]
  }
};

/**
 * Normalizes backend assessment payload into the UI shape expected by TakeAssessmentPage.
 * @param {object} raw
 * @param {object|null} [inviteMeta=null]
 * @returns {{ formatted: object, durationMins: number }}
 */
const normalizeAssessmentPayload = (raw, inviteMeta = null) => {
  const rawQuestions = Array.isArray(raw.questions) && raw.questions.length > 0
    ? raw.questions
    : SAMPLE_ASSESSMENTS['A-001'].questions;

  const normalizedQuestions = rawQuestions.map((q, idx) => {
    const rawType = String(q.type || 'text').toLowerCase();
    let normType = 'text';
    if (rawType === 'multi') normType = 'multi';
    else if (rawType === 'mcq' || rawType === 'multiple choice') normType = 'mcq';
    else if (rawType === 'coding') normType = 'coding';

    return {
      id: q.id != null ? String(q.id) : `Q-${idx + 1}`,
      title: q.title || `Question ${idx + 1}`,
      category: q.category || q.section || 'Technical',
      type: normType,
      points: Number(q.points) || 10,
      prompt: q.prompt || q.text || q.question || q.title || '',
      options: Array.isArray(q.options) && q.options.length > 0
        ? q.options
        : (normType === 'mcq' || normType === 'multi'
          ? ['Option A', 'Option B', 'Option C', 'Option D']
          : []),
      defaultCode: q.defaultCode || q.boilerplate || LANGUAGE_TEMPLATES.javascript,
      language: (q.language || 'javascript').toLowerCase(),
      publicTestCases: q.publicTestCases || q.testCases || [],
      hiddenTestCasesCount: q.hiddenTestCasesCount || 3,
      inputFormat: q.inputFormat,
      outputFormat: q.outputFormat,
      constraints: q.constraints,
      sampleTestOutput: q.sampleTestOutput,
    };
  });

  const durationMins = Number(raw.duration) || Number(inviteMeta?.duration) || 60;
  const formatted = {
    id: raw.assessmentCode || raw.id,
    title: raw.title || raw.name || inviteMeta?.assessmentTitle || 'Technical Assessment',
    jobRole: raw.jobRole || raw.role || inviteMeta?.jobRole || 'Software Engineering',
    company: raw.company || inviteMeta?.company || 'IntelliHire Partner',
    durationMinutes: durationMins,
    passingScore: Number(raw.passingScore || raw.passing) || Number(inviteMeta?.passingScore) || 70,
    totalPoints: Number(raw.totalPoints) || normalizedQuestions.reduce((s, q) => s + q.points, 0),
    instructions: SAMPLE_ASSESSMENTS['A-001'].instructions,
    questions: normalizedQuestions,
  };

  return { formatted, durationMins };
};

/**
 * Checks whether an invitation record belongs to the assessment identifier in the URL.
 * @param {object|null} invitation
 * @param {string|undefined} routeAssessmentId
 * @returns {boolean}
 */
const inviteMatchesAssessmentParam = (invitation, routeAssessmentId) => {
  if (!invitation || !routeAssessmentId) return true;
  if (invitation.assessmentId == null && !invitation.assessmentCode) return true;

  const target = String(routeAssessmentId).trim().toLowerCase();
  const code = invitation.assessmentCode ? String(invitation.assessmentCode).trim().toLowerCase() : '';
  const id = invitation.assessmentId != null ? String(invitation.assessmentId).trim().toLowerCase() : '';

  return target === code || target === id;
};

/**
 * Maps invitation resolution errors into structured UI state for the access gate card.
 * @param {number|null} statusCode
 * @param {string} apiMessage
 * @param {boolean} isAuthenticated
 * @returns {object}
 */
const classifyInviteError = (statusCode, apiMessage, isAuthenticated) => {
  if (statusCode === 410) {
    return {
      statusCode,
      variant: 'warning',
      title: 'Invitation Link Expired',
      message: apiMessage || 'This assessment invitation link has expired. Please ask the recruiter to resend it.',
      canSwitchAccount: false,
      canRetry: false,
    };
  }
  if (statusCode === 404) {
    return {
      statusCode,
      variant: 'error',
      title: 'Invalid Invitation Link',
      message: apiMessage || 'This assessment invitation link is invalid or no longer exists.',
      canSwitchAccount: false,
      canRetry: false,
    };
  }
  if (statusCode === 403) {
    return {
      statusCode,
      variant: 'warning',
      title: isAuthenticated ? 'Account Mismatch or Access Restricted' : 'Invitation No Longer Active',
      message: apiMessage || 'You do not have permission to access this assessment invitation.',
      canSwitchAccount: Boolean(isAuthenticated),
      canRetry: false,
    };
  }
  return {
    statusCode,
    variant: 'error',
    title: 'Unable to Verify Invitation',
    message: apiMessage || 'We could not verify this assessment invitation. Please try again.',
    canSwitchAccount: false,
    canRetry: true,
  };
};

export default function TakeAssessmentPage() {
  const { assessmentId } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading: authLoading, logout } = useAuth();

  const inviteToken = (searchParams.get('invite') || '').trim();
  const returnTarget = `${location.pathname}${location.search || ''}`;

  const [assessmentData, setAssessmentData] = useState(
    SAMPLE_ASSESSMENTS[assessmentId] || SAMPLE_ASSESSMENTS['A-001']
  );
  const [loadingAssessment, setLoadingAssessment] = useState(true);
  const [inviteContext, setInviteContext] = useState(null);
  const [accessError, setAccessError] = useState(null);
  const [completedInvite, setCompletedInvite] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Assessment flow states
  const [showInstructions, setShowInstructions] = useState(true);
  const [startingSession, setStartingSession] = useState(false);
  const [startError, setStartError] = useState('');
  const [draftRestoredCount, setDraftRestoredCount] = useState(0);
  const [currentQIndex, setCurrentQIndex] = useState(0);
  const [userAnswers, setUserAnswers] = useState({});
  const [flaggedQuestions, setFlaggedQuestions] = useState({});
  const [timeLeftSeconds, setTimeLeftSeconds] = useState(45 * 60);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState('Saved');
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [submissionResult, setSubmissionResult] = useState(null);

  // Coding execution simulator states
  const [codeConsoleOut, setCodeConsoleOut] = useState('');
  const [isRunningCode, setIsRunningCode] = useState(false);

  const userId = user?.id ?? null;
  const userEmail = user?.email ?? '';
  const userRole = user?.role ?? '';

  const autoSaveTimeoutRef = useRef(null);
  const autoSubmittedRef = useRef(false);
  const handleFinalSubmitRef = useRef(null);
  const latestSessionRef = useRef({
    answers: userAnswers,
    flaggedQuestions,
    currentQIndex,
    timeLeftSeconds,
  });

  useEffect(() => {
    latestSessionRef.current = {
      answers: userAnswers,
      flaggedQuestions,
      currentQIndex,
      timeLeftSeconds,
    };
  }, [userAnswers, flaggedQuestions, currentQIndex, timeLeftSeconds]);

  useEffect(() => {
    return () => {
      if (autoSaveTimeoutRef.current) {
        clearTimeout(autoSaveTimeoutRef.current);
      }
    };
  }, []);

  const activeDraftKey = buildAssessmentDraftKey({
    userId,
    assessmentId: assessmentData.id || assessmentId,
  });

  const applyLoadedAssessmentAndDraft = useCallback(
    (loadedAssessment, durationMins) => {
      const canonicalKey = buildAssessmentDraftKey({ userId, assessmentId: loadedAssessment.id });
      const rawKey =
        assessmentId &&
          String(assessmentId).trim().toLowerCase() !== String(loadedAssessment.id).trim().toLowerCase()
          ? buildAssessmentDraftKey({ userId, assessmentId })
          : null;
      const savedDraft = loadAssessmentDraft(canonicalKey) || (rawKey ? loadAssessmentDraft(rawKey) : null);

      setAssessmentData(loadedAssessment);
      autoSubmittedRef.current = false;

      if (savedDraft) {
        const restoredAnswers =
          savedDraft.answers && typeof savedDraft.answers === 'object' ? savedDraft.answers : {};
        const restoredFlags =
          savedDraft.flaggedQuestions && typeof savedDraft.flaggedQuestions === 'object'
            ? savedDraft.flaggedQuestions
            : {};
        const maxQ = Math.max(0, (loadedAssessment.questions?.length || 1) - 1);
        const restoredIndex = Number.isInteger(savedDraft.currentQIndex)
          ? Math.min(Math.max(0, savedDraft.currentQIndex), maxQ)
          : 0;
        const maxSeconds = durationMins * 60;
        const savedSecs = Number(savedDraft.timeLeftSeconds);
        const restoredSecs =
          Number.isFinite(savedSecs) && savedSecs > 0 && savedSecs <= maxSeconds
            ? Math.floor(savedSecs)
            : maxSeconds;
        const answered = Object.values(restoredAnswers).filter(isQuestionAnswered).length;

        setUserAnswers(restoredAnswers);
        setFlaggedQuestions(restoredFlags);
        setCurrentQIndex(restoredIndex);
        setTimeLeftSeconds(restoredSecs);
        setDraftRestoredCount(answered);
      } else {
        setUserAnswers({});
        setFlaggedQuestions({});
        setCurrentQIndex(0);
        setTimeLeftSeconds(durationMins * 60);
        setDraftRestoredCount(0);
      }
    },
    [userId, assessmentId]
  );

  // Resolve invitation token, enforce candidate authentication, and fetch live assessment
  useEffect(() => {
    if (authLoading) return;

    let isMounted = true;

      const loadAssessmentSession = async () => {
        setLoadingAssessment(true);
        setAccessError(null);
        setCompletedInvite(null);
        setInviteContext(null);
        setStartError('');

        let resolvedInvite = null;

            // 1. Validate ?invite=<token> before auth redirect so invalid/expired links fail fast
            if (inviteToken) {
              try {
                const inviteRes = await resolveAssessmentInvite(inviteToken);
                if (!isMounted) return;

                resolvedInvite = inviteRes?.invitation || inviteRes?.data?.invitation || null;
                if (!inviteMatchesAssessmentParam(resolvedInvite, assessmentId)) {
                  setAccessError({
                    statusCode: 400,
                    variant: 'error',
                    title: 'Assessment Link Mismatch',
                    message: 'This invitation link does not match the requested assessment.',
                    canSwitchAccount: false,
                    canRetry: false,
                  });
                  setLoadingAssessment(false);
                  return;
                }

                const requiresAuth = inviteRes?.requiresAuth ?? !userId;
                if (!userId || requiresAuth) {
                  navigate(
                    buildSignInUrl({
                      redirect: returnTarget,
                      email: resolvedInvite?.candidateEmail || '',
                    }),
                    { replace: true }
                  );
                  return;
                }

                const inviteCompleted = Boolean(
                  inviteRes?.isCompleted || resolvedInvite?.status === 'Completed'
                );
                setInviteContext({
                  token: inviteToken,
                  invitation: resolvedInvite,
                  isCompleted: inviteCompleted,
                });

            if (inviteCompleted) {
              clearAssessmentDraft(buildAssessmentDraftKey({ userId, assessmentId: resolvedInvite?.assessmentCode || assessmentId }));
              setCompletedInvite(resolvedInvite);
              setLoadingAssessment(false);
              return;
            }
          } catch (err) {
            if (!isMounted) return;
            const statusCode = err?.response?.status || null;
            const apiMessage =
              err?.response?.data?.message ||
              err?.message ||
              'Unable to verify your assessment invitation.';
            setAccessError(classifyInviteError(statusCode, apiMessage, Boolean(userId)));
            setLoadingAssessment(false);
            return;
          }
        } else if (!userId) {
          // 2. Direct /a/:id links require candidate sign-in and preserve return path
          navigate(buildSignInUrl({ redirect: returnTarget }), { replace: true });
          return;
        }

        // 3. Enforce candidate (or admin) role when taking an assessment directly
        const normalizedRole = String(userRole || '').trim().toLowerCase();
        if (normalizedRole && normalizedRole !== 'candidate' && normalizedRole !== 'admin') {
          setAccessError({
            statusCode: 403,
            variant: 'warning',
            title: 'Candidate Account Required',
            message: 'Please sign in with a candidate account to take this assessment.',
            canSwitchAccount: true,
            canRetry: false,
          });
          setLoadingAssessment(false);
          return;
        }

        // 4. Load the live assessment from backend
        const targetAssessmentId =
          resolvedInvite?.assessmentCode || resolvedInvite?.assessmentId || assessmentId;

        if (!targetAssessmentId) {
          setLoadingAssessment(false);
          return;
        }

          try {
            const res = await getAssessmentById(targetAssessmentId);
            const raw = res?.assessment || res?.data?.assessment;

            if (raw && isMounted) {
              const { formatted, durationMins } = normalizeAssessmentPayload(raw, resolvedInvite);
              applyLoadedAssessmentAndDraft(formatted, durationMins);
            }
          } catch (err) {
            console.warn('Failed to fetch live assessment:', err.message);
            if (!isMounted) return;

        if (inviteToken) {
          setAccessError({
            statusCode: err?.response?.status || null,
            variant: 'error',
            title: 'Unable to Load Assessment',
            message:
              err?.response?.data?.message ||
              'We could not load this invited assessment right now. Please try again.',
            canSwitchAccount: false,
            canRetry: true,
          });
        } else {
          const fallback = SAMPLE_ASSESSMENTS[assessmentId] || SAMPLE_ASSESSMENTS['A-001'];
          applyLoadedAssessmentAndDraft(fallback, fallback.durationMinutes);
        }
      } finally {
        if (isMounted) setLoadingAssessment(false);
      }
    };

    loadAssessmentSession();

  return () => {
    isMounted = false;
  };
}, [assessmentId, inviteToken, authLoading, userId, userRole, reloadKey, navigate, returnTarget, applyLoadedAssessmentAndDraft]);

const handleSwitchAccount = async () => {
  try {
    await logout();
  } catch {
    // Session cleanup happens in AuthContext finally block
  }
  navigate(buildSignInUrl({ redirect: returnTarget }), { replace: true });
};

const currentQuestion = assessmentData.questions[currentQIndex] || assessmentData.questions[0];

// Timer Countdown Effect
useEffect(() => {
  if (!isTimerRunning || isSubmitted) return undefined;
  const interval = setInterval(() => {
        setTimeLeftSeconds((prev) => {
          const next = prev <= 1 ? 0 : prev - 1;
          if (next > 0 && next % 5 === 0) {
            saveAssessmentDraft(activeDraftKey, {
              answers: latestSessionRef.current.answers,
              flaggedQuestions: latestSessionRef.current.flaggedQuestions,
              currentQIndex: latestSessionRef.current.currentQIndex,
              timeLeftSeconds: next,
              started: true,
            });
          }
          return next;
        });
      }, 1000);
    return () => clearInterval(interval);
}, [isTimerRunning, isSubmitted, activeDraftKey]);

// Auto-submit when timer hits zero (uses ref so latest answers and inviteToken are sent)
useEffect(() => {
  if (isTimerRunning && !isSubmitted && timeLeftSeconds === 0 && !autoSubmittedRef.current) {
    autoSubmittedRef.current = true;
    handleFinalSubmitRef.current?.();
  }
}, [isTimerRunning, isSubmitted, timeLeftSeconds]);

// Format Time string MM:SS
const formatTime = (totalSec) => {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

  // Start Assessment Session (transitions Sent/Opened invite -> Started on backend)
  const handleStartTest = async () => {
    if (startingSession) return;
    setStartError('');

    if (inviteToken) {
      setStartingSession(true);
      try {
        const res = await startAssessmentInvite(inviteToken);
        const updatedInvite = res?.invitation || res?.data?.invitation;
        if (updatedInvite) {
          setInviteContext({
            token: inviteToken,
            invitation: updatedInvite,
            isCompleted: updatedInvite.status === 'Completed',
          });
        }
      } catch (err) {
        const statusCode = err?.response?.status || null;
        const apiMessage =
          err?.response?.data?.message ||
          err?.message ||
          'Unable to start the assessment session. Please try again.';

        if (statusCode === 409) {
          setAccessError({
            statusCode: 409,
            variant: 'warning',
            title: 'Assessment Already Completed',
            message: apiMessage,
            canSwitchAccount: false,
            canRetry: false,
          });
        } else if (statusCode === 410 || statusCode === 403 || statusCode === 404) {
          setAccessError(classifyInviteError(statusCode, apiMessage, Boolean(userId)));
        } else {
          setStartError(apiMessage);
        }
        setStartingSession(false);
        return;
      }
      setStartingSession(false);
    }

    saveAssessmentDraft(activeDraftKey, {
      answers: latestSessionRef.current.answers,
      flaggedQuestions: latestSessionRef.current.flaggedQuestions,
      currentQIndex: latestSessionRef.current.currentQIndex,
      timeLeftSeconds: latestSessionRef.current.timeLeftSeconds,
      started: true,
    });

    setShowInstructions(false);
    setIsTimerRunning(true);
  };

  const persistDraftNow = (overrides = {}) => {
    saveAssessmentDraft(activeDraftKey, {
      answers: latestSessionRef.current.answers,
      flaggedQuestions: latestSessionRef.current.flaggedQuestions,
      currentQIndex: latestSessionRef.current.currentQIndex,
      timeLeftSeconds: latestSessionRef.current.timeLeftSeconds,
      started: true,
      ...overrides,
    });
  };

  // Answer selection handlers
  const handleOptionSelect = (optionIndex) => {
    const qId = currentQuestion.id;
    if (currentQuestion.type === 'multi') {
      const existing = userAnswers[qId] || [];
      const updated = existing.includes(optionIndex)
        ? existing.filter(i => i !== optionIndex)
        : [...existing, optionIndex];
      updateAnswer(qId, updated);
    } else {
      updateAnswer(qId, optionIndex);
    }
  };

  const handleTextAnswerChange = (val) => {
    updateAnswer(currentQuestion.id, val);
  };

  const handleCodeAnswerChange = (val) => {
    updateAnswer(currentQuestion.id, val);
  };

    const triggerAutoSave = (draftOverrides = {}) => {
      setAutoSaveStatus('Saving...');
        persistDraftNow(draftOverrides);
        if (autoSaveTimeoutRef.current) {
          clearTimeout(autoSaveTimeoutRef.current);
        }
        autoSaveTimeoutRef.current = setTimeout(() => {
          setAutoSaveStatus('Saved');
      }, 350);
    };

    const updateAnswer = (qId, val) => {
      const nextAnswers = { ...userAnswers, [qId]: val };
      setUserAnswers(nextAnswers);
      triggerAutoSave({ answers: nextAnswers });
    };

    const toggleFlagQuestion = (qId) => {
      const nextFlags = { ...flaggedQuestions, [qId]: !flaggedQuestions[qId] };
      setFlaggedQuestions(nextFlags);
      persistDraftNow({ flaggedQuestions: nextFlags });
    };

    const goToQuestion = (nextIdx) => {
      const clamped = Math.min(Math.max(0, nextIdx), assessmentData.questions.length - 1);
      setCurrentQIndex(clamped);
      persistDraftNow({ currentQIndex: clamped });
    };

    // Code Simulation runner
    const handleRunCode = () => {
      setIsRunningCode(true);
      setCodeConsoleOut('Running test cases against environment...');
      setTimeout(() => {
        setIsRunningCode(false);
        setCodeConsoleOut(currentQuestion.sampleTestOutput || '✔ Test execution completed successfully. All public test cases passed.');
      }, 900);
    };

    // Count metrics
    const totalQuestions = assessmentData.questions.length;
    const answeredCount = Object.keys(userAnswers).filter((k) =>
      isQuestionAnswered(userAnswers[k])
    ).length;
    const flaggedCount = Object.values(flaggedQuestions).filter(Boolean).length;
    const unansweredCount = totalQuestions - answeredCount;

      // Submit Handler (persists answers, links/completes inviteToken, & triggers backend auto-grading)
      const handleFinalSubmit = useCallback(async () => {
        if (isSubmitting) return;
        setIsSubmitting(true);
        setSubmitError('');

        const totalSeconds = (assessmentData.durationMinutes || 60) * 60;
        const timeSpentSeconds = Math.max(1, totalSeconds - timeLeftSeconds);

        try {
            const targetId =
              assessmentData.id || inviteContext?.invitation?.assessmentCode || assessmentId;
            const payload = {
              answers: userAnswers,
              timeSpentSeconds,
        ...(inviteToken ? { inviteToken } : {}),
      };
    const res = await submitAssessment(targetId, payload);
    if (res?.submission) {
      setSubmissionResult(res.submission);
    }
    if (res?.invitation) {
      setInviteContext({
        token: inviteToken,
        invitation: res.invitation,
        isCompleted: true,
      });
    }
    clearAssessmentDraft(activeDraftKey);
    if (assessmentId) {
      clearAssessmentDraft(buildAssessmentDraftKey({ userId, assessmentId }));
    }
    setIsTimerRunning(false);
    setShowSubmitModal(false);
    setIsSubmitted(true);
  } catch (err) {
    console.error('Failed to submit assessment:', err);
    // Allow UI completion for preview/mock IDs when backend cannot match sample ID
      if (!inviteToken && err?.response?.status === 404 && SAMPLE_ASSESSMENTS[assessmentId]) {
        clearAssessmentDraft(activeDraftKey);
        setIsTimerRunning(false);
        setShowSubmitModal(false);
        setIsSubmitted(true);
      } else {
        setSubmitError(err?.response?.data?.message || 'Failed to submit assessment. Please try again.');
        setShowSubmitModal(true);
      }
    } finally {
      setIsSubmitting(false);
    }
}, [
  isSubmitting,
  assessmentData.durationMinutes,
  assessmentData.id,
  timeLeftSeconds,
  inviteContext,
  assessmentId,
  userAnswers,
  inviteToken,
  activeDraftKey,
  userId,
]);

useEffect(() => {
  handleFinalSubmitRef.current = handleFinalSubmit;
}, [handleFinalSubmit]);

if (authLoading || loadingAssessment) {
  return (
    <div className="cap-wrapper" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
      <div style={{ textAlign: 'center', color: '#9ca3af' }}>
        <Loader2 size={36} style={{ margin: '0 auto 14px', color: '#818cf8', animation: 'spin 1s linear infinite' }} />
        <p>{inviteToken ? 'Verifying your assessment invitation...' : 'Loading assessment session...'}</p>
      </div>
    </div>
  );
}

if (accessError) {
  const isWarning = accessError.variant === 'warning';
  return (
    <div className="cap-wrapper">
      <header className="cap-header">
        <div className="cap-brand">
          <div className="cap-logo-icon">IH</div>
          <div className="cap-title-block">
            <h1>IntelliHire Candidate Portal</h1>
            <span className="cap-subtitle">Assessment Access Check</span>
          </div>
        </div>
      </header>

      <main className="cap-success-container">
        <div className={`cap-success-icon ${isWarning ? 'warning' : 'error'}`}>
          {accessError.canSwitchAccount ? <Lock size={40} /> : <AlertCircle size={40} />}
        </div>
        <h2 className="cap-success-title">{accessError.title}</h2>
        <p className="cap-success-desc">{accessError.message}</p>

        {userEmail && (
          <div className="cap-invite-meta" style={{ justifyContent: 'center', marginBottom: '24px' }}>
            <Mail size={14} />
            <span>Signed in as <strong>{userEmail}</strong> ({userRole || 'user'})</span>
          </div>
        )}

        <div className="cap-gate-actions">
          {accessError.canSwitchAccount && (
            <button className="cap-btn-prim" onClick={handleSwitchAccount}>
              <LogOut size={16} /> Sign Out &amp; Switch Account
            </button>
          )}
          {accessError.canRetry && (
            <button className="cap-btn-prim" onClick={() => setReloadKey((k) => k + 1)}>
              <RefreshCw size={16} /> Try Again
            </button>
          )}
          {!userId && !accessError.canSwitchAccount && (
            <button
              className="cap-btn-prim"
              onClick={() => navigate(buildSignInUrl({ redirect: returnTarget }))}
            >
              Sign In
            </button>
          )}
          <button
            className="cap-btn-sec"
            onClick={() => navigate(userRole ? roleHomePath(userRole) : '/')}
          >
            <ArrowLeft size={16} /> {userId ? 'Go to Dashboard' : 'Back to Home'}
          </button>
        </div>
      </main>
    </div>
  );
}

if (completedInvite) {
  const scoreDisplay =
    completedInvite.submissionStatus === 'Graded' && completedInvite.submissionFinalScore != null
      ? `${completedInvite.submissionFinalScore}%`
      : (completedInvite.submissionStatus || 'Submitted');
  const completedDateText = completedInvite.completedAt
    ? new Date(completedInvite.completedAt).toLocaleDateString()
    : 'Completed';

  return (
    <div className="cap-wrapper">
      <header className="cap-header">
        <div className="cap-brand">
          <div className="cap-logo-icon">IH</div>
          <div className="cap-title-block">
            <h1>IntelliHire Candidate Portal</h1>
            <span className="cap-subtitle">Assessment Completed</span>
          </div>
        </div>
      </header>

      <main className="cap-success-container">
        <div className="cap-success-icon">
          <CheckCircle2 size={44} />
        </div>
        <h2 className="cap-success-title">Assessment Already Completed</h2>
        <p className="cap-success-desc">
          You have already completed <strong>{completedInvite.assessmentTitle || assessmentData.title}</strong>
          {completedInvite.jobRole ? <> for <strong>{completedInvite.jobRole}</strong></> : null}
          {completedInvite.company ? <> at <strong>{completedInvite.company}</strong></> : null}.
        </p>

        <div className="cap-modal-summary" style={{ marginBottom: '32px' }}>
          <div className="cap-summary-card">
            <div className="cap-summary-num" style={{ fontSize: '18px' }}>
              {completedInvite.submissionCode || completedInvite.id || 'Recorded'}
            </div>
            <div className="cap-summary-label">Submission</div>
          </div>
          <div className="cap-summary-card">
            <div className="cap-summary-num" style={{ fontSize: '18px' }}>{completedDateText}</div>
            <div className="cap-summary-label">Completed On</div>
          </div>
          <div className="cap-summary-card">
            <div className="cap-summary-num" style={{ fontSize: '18px', color: '#34d399' }}>
              {scoreDisplay}
            </div>
            <div className="cap-summary-label">Evaluation Status</div>
          </div>
        </div>

        <div className="cap-gate-actions">
          <button className="cap-btn-sec" onClick={() => navigate('/candidate/my-assessments')}>
            <ArrowLeft size={16} /> My Assessments List
          </button>
          <button className="cap-btn-prim" onClick={() => navigate('/candidate/dashboard')}>
            Go to Candidate Dashboard
          </button>
        </div>
      </main>
    </div>
  );
}

if (isSubmitted) {
  return (
    <div className="cap-wrapper">
      <header className="cap-header">
        <div className="cap-brand">
          <div className="cap-logo-icon">IH</div>
          <div className="cap-title-block">
            <h1>IntelliHire Candidate Portal</h1>
            <span className="cap-subtitle">Assessment Submission</span>
          </div>
        </div>
      </header>

      <main className="cap-success-container">
        <div className="cap-success-icon">
          <CheckCircle2 size={44} />
        </div>
        <h2 className="cap-success-title">Assessment Submitted Successfully!</h2>
        <p className="cap-success-desc">
          Thank you for completing <strong>{assessmentData.title}</strong> for the position of{' '}
          <strong>{assessmentData.jobRole}</strong> at <strong>{assessmentData.company}</strong>.
        </p>

        <div className="cap-modal-summary" style={{ marginBottom: '32px' }}>
          <div className="cap-summary-card">
            <div className="cap-summary-num">{answeredCount}/{totalQuestions}</div>
            <div className="cap-summary-label">Questions Completed</div>
          </div>
          <div className="cap-summary-card">
            <div className="cap-summary-num">{formatTime(assessmentData.durationMinutes * 60 - timeLeftSeconds)}</div>
            <div className="cap-summary-label">Time Spent</div>
          </div>
          <div className="cap-summary-card">
            <div className="cap-summary-num" style={{ color: submissionResult?.status === 'Graded' ? '#34d399' : '#f59e0b' }}>
              {submissionResult?.status === 'Graded' && submissionResult?.finalScore != null
                ? `${submissionResult.finalScore}%`
                : (submissionResult?.status || 'Needs Review')}
            </div>
            <div className="cap-summary-label">
              {submissionResult?.status === 'Graded' ? 'Final Score (Auto-Graded)' : 'Evaluation Status'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '16px', justifyContent: 'center' }}>
          <button className="cap-btn-sec" onClick={() => navigate('/candidate/my-assessments')}>
            <ArrowLeft size={16} /> My Assessments List
          </button>
          <button className="cap-btn-prim" onClick={() => navigate('/candidate/dashboard')}>
            Go to Candidate Dashboard
          </button>
        </div>
      </main>
    </div>
  );
}

return (
  <div className="cap-wrapper">
    {/* ── Top Header Navigation Bar ── */}
    <header className="cap-header">
      <div className="cap-brand">
        <div className="cap-logo-icon">IH</div>
        <div className="cap-title-block">
          <h1>{assessmentData.title}</h1>
          <span className="cap-subtitle">{assessmentData.jobRole} • {assessmentData.company}</span>
        </div>
      </div>

      <div className="cap-header-center">
        <div className={`cap-timer-pill ${timeLeftSeconds < 300 ? 'warning' : ''}`}>
          <Clock size={18} />
          <span>{formatTime(timeLeftSeconds)}</span>
        </div>
        <div className="cap-autosave-status">
          <Save size={14} />
          <span>{autoSaveStatus}</span>
        </div>
      </div>

      <div className="cap-header-actions">
        <button className="cap-btn-submit" onClick={() => setShowSubmitModal(true)}>
          <Send size={16} /> Submit Assessment
        </button>
      </div>
    </header>

    {/* ── Progress Bar ── */}
    <div className="cap-progress-bar-container">
      <div
        className="cap-progress-bar-fill"
        style={{ width: `${((currentQIndex + 1) / totalQuestions) * 100}%` }}
      />
    </div>

    {/* ── Main Layout: Sidebar + Question Body ── */}
    <div className="cap-main-body">
      {/* Left Sidebar Navigator */}
      <aside className="cap-sidebar">
        <div className="cap-sidebar-title">
          <span>Question Navigator</span>
          <span style={{ color: '#818cf8' }}>{currentQIndex + 1} of {totalQuestions}</span>
        </div>

        <div className="cap-q-stats">
          <div className="cap-stat-chip">
            <span className="cap-stat-dot answered"></span> {answeredCount} Answered
          </div>
          <div className="cap-stat-chip">
            <span className="cap-stat-dot flagged"></span> {flaggedCount} Flagged
          </div>
          <div className="cap-stat-chip">
            <span className="cap-stat-dot unanswered"></span> {unansweredCount} Unanswered
          </div>
        </div>

        <div className="cap-q-grid">
          {assessmentData.questions.map((q, idx) => {
            const isAns = isQuestionAnswered(userAnswers[q.id]);
            const isFlag = flaggedQuestions[q.id];
            const isCurrent = idx === currentQIndex;

            return (
              <button
                key={q.id}
                className={`cap-q-num-btn ${isCurrent ? 'active' : ''} ${isAns ? 'answered' : ''} ${isFlag ? 'flagged' : ''}`}
                onClick={() => goToQuestion(idx)}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
      </aside>

      {/* Question Content Area */}
      <main className="cap-content-area">
        <div className="cap-question-card">
          {/* Header badges & Flag button */}
          <div className="cap-q-header">
            <div className="cap-q-badge-group">
              <span className="cap-badge category">{currentQuestion.category}</span>
              <span className="cap-badge type">{currentQuestion.type.toUpperCase()}</span>
              <span className="cap-badge points">{currentQuestion.points} Points</span>
            </div>

            <button
              className={`cap-btn-flag ${flaggedQuestions[currentQuestion.id] ? 'flagged' : ''}`}
              onClick={() => toggleFlagQuestion(currentQuestion.id)}
            >
              <Flag size={14} />
              {flaggedQuestions[currentQuestion.id] ? 'Flagged for Review' : 'Flag Question'}
            </button>
          </div>

          {/* Prompt */}
          <div className="cap-q-prompt">
            Question {currentQIndex + 1}: {currentQuestion.prompt}
          </div>

          {/* ── QUESTION TYPE RENDERERS ── */}

          {/* MCQ / Radio Choice */}
          {currentQuestion.type === 'mcq' && (
            <div className="cap-options-list">
              {currentQuestion.options.map((opt, optIdx) => {
                const letters = ['A', 'B', 'C', 'D'];
                const isSelected = userAnswers[currentQuestion.id] === optIdx;
                return (
                  <div
                    key={optIdx}
                    className={`cap-option-item ${isSelected ? 'selected' : ''}`}
                    onClick={() => handleOptionSelect(optIdx)}
                  >
                    <div className="cap-option-key">{letters[optIdx]}</div>
                    <div className="cap-option-text">{opt}</div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Multi-select Checkboxes */}
          {currentQuestion.type === 'multi' && (
            <div className="cap-options-list">
              {currentQuestion.options.map((opt, optIdx) => {
                const selectedList = userAnswers[currentQuestion.id] || [];
                const isSelected = selectedList.includes(optIdx);
                return (
                  <div
                    key={optIdx}
                    className={`cap-option-item ${isSelected ? 'selected' : ''}`}
                    onClick={() => handleOptionSelect(optIdx)}
                  >
                    <div className="cap-option-key">{isSelected ? '✓' : optIdx + 1}</div>
                    <div className="cap-option-text">{opt}</div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Written Essay / Short Answer */}
          {currentQuestion.type === 'text' && (
            <div>
              <textarea
                className="cap-textarea"
                placeholder="Type your explanation here..."
                value={userAnswers[currentQuestion.id] || ''}
                onChange={(e) => handleTextAnswerChange(e.target.value)}
              />
            </div>
          )}

          {/* Interactive Coding Editor & Problem Specs */}
          {currentQuestion.type === 'coding' && (
            <div className="cap-code-section" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Problem Specs & Constraints Box */}
              <div style={{ background: 'rgba(15, 23, 42, 0.6)', border: '1px solid var(--cap-card-border)', borderRadius: '10px', padding: '16px' }}>
                <div style={{ fontSize: '13px', fontWeight: '700', color: '#818cf8', textTransform: 'uppercase', marginBottom: '8px', letterSpacing: '0.5px' }}>
                  📋 Problem Specifications & Constraints
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', fontSize: '13px', color: '#cbd5e1' }}>
                  <div><strong>Input Format:</strong> <code style={{ color: '#a5b4fc' }}>{currentQuestion.inputFormat || 'Standard Input'}</code></div>
                  <div><strong>Output Format:</strong> <code style={{ color: '#a5b4fc' }}>{currentQuestion.outputFormat || 'Standard Output'}</code></div>
                  <div style={{ gridColumn: '1 / -1' }}><strong>Constraints:</strong> <code style={{ color: '#fcd34d' }}>{currentQuestion.constraints || 'Time Limit: 2000ms | Memory Limit: 256MB'}</code></div>
                </div>

                {currentQuestion.publicTestCases && (
                  <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                    <div style={{ fontSize: '12px', fontWeight: '600', color: '#94a3b8', marginBottom: '6px' }}>Public Sample Test Cases:</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {currentQuestion.publicTestCases.map((tc, idx) => (
                        <div key={idx} style={{ background: '#090d16', padding: '8px 12px', borderRadius: '6px', fontSize: '12px', fontFamily: 'monospace' }}>
                          <span style={{ color: '#38bdf8' }}>Sample #{idx + 1}:</span> <span style={{ color: '#e2e8f0' }}>Input:</span> {tc.input} <span style={{ color: '#e2e8f0' }}>➜ Expected:</span> <span style={{ color: '#4ade80' }}>{tc.expected}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Code Editor Container */}
              <div className="cap-code-editor-box">
                <div className="cap-code-toolbar">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#9ca3af', fontSize: '13px' }}>
                    <FileCode size={16} /> Solution Code Editor
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <button
                      type="button"
                      style={{ background: 'transparent', border: 'none', color: '#94a3b8', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                      onClick={() => {
                        const lang = currentQuestion.language || 'javascript';
                        const template = LANGUAGE_TEMPLATES[lang] || currentQuestion.defaultCode;
                        handleCodeAnswerChange(template);
                      }}
                    >
                      Reset Template
                    </button>
                    <select
                      className="cap-lang-select"
                      value={currentQuestion.language || 'javascript'}
                      onChange={(e) => {
                        const newLang = e.target.value;
                        currentQuestion.language = newLang;
                        const template = LANGUAGE_TEMPLATES[newLang] || currentQuestion.defaultCode;
                        handleCodeAnswerChange(template);
                      }}
                    >
                      <option value="javascript">JavaScript (Node.js v18)</option>
                      <option value="python">Python (3.10)</option>
                      <option value="java">Java (JDK 17)</option>
                      <option value="cpp">C++ (GCC 11)</option>
                    </select>
                  </div>
                </div>

                <textarea
                  className="cap-code-input"
                  rows={11}
                  value={userAnswers[currentQuestion.id] !== undefined ? userAnswers[currentQuestion.id] : (currentQuestion.defaultCode || LANGUAGE_TEMPLATES.javascript)}
                  onChange={(e) => handleCodeAnswerChange(e.target.value)}
                />

                <div className="cap-code-actions">
                  <span style={{ fontSize: '12px', color: '#a7f3d0', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    🔒 {currentQuestion.hiddenTestCasesCount || 3} Hidden evaluation test cases queued for submission.
                  </span>
                  <button className="cap-btn-run" onClick={handleRunCode} disabled={isRunningCode}>
                    <Play size={14} /> {isRunningCode ? 'Evaluating...' : 'Run Sample Tests'}
                  </button>
                </div>

                {codeConsoleOut && (
                  <div className="cap-console-out">
                    <pre style={{ margin: 0 }}>{codeConsoleOut}</pre>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Navigation Buttons Bar */}
          <div className="cap-nav-bar">
            <button
              className="cap-btn-sec"
              disabled={currentQIndex === 0}
              onClick={() => goToQuestion(currentQIndex - 1)}
            >
              <ChevronLeft size={16} /> Previous Question
            </button>

            {currentQIndex < totalQuestions - 1 ? (
              <button
                className="cap-btn-prim"
                onClick={() => goToQuestion(currentQIndex + 1)}
              >
                Next Question <ChevronRight size={16} />
              </button>
            ) : (
              <button
                className="cap-btn-submit"
                onClick={() => setShowSubmitModal(true)}
              >
                Review & Finish <Send size={16} />
              </button>
            )}
          </div>
        </div>
      </main>
    </div>

    {/* ── START INSTRUCTIONS MODAL ── */}
    {showInstructions && (
      <div className="cap-modal-overlay">
        <div className="cap-modal-box">
          <div className="cap-modal-header">
            <div className="cap-modal-icon">
              <Sparkles size={24} />
            </div>
            <div>
              <h3 className="cap-modal-title">{assessmentData.title}</h3>
              <span className="cap-subtitle">{assessmentData.company} • {assessmentData.jobRole}</span>
            </div>
          </div>

          <div className="cap-modal-body">
            {inviteContext?.invitation && (
              <div className="cap-invite-meta">
                <Mail size={15} />
                <span>
                  Invited as <strong>{inviteContext.invitation.candidateEmail}</strong>
                  {inviteContext.invitation.expiresAt
                    ? ` • Link valid until ${new Date(inviteContext.invitation.expiresAt).toLocaleString()}`
                    : ''}
                </span>
              </div>
            )}

            {draftRestoredCount > 0 && (
              <div className="cap-invite-meta" style={{ background: 'rgba(16, 185, 129, 0.12)', borderColor: 'rgba(16, 185, 129, 0.35)', color: '#a7f3d0' }}>
                <Save size={15} />
                <span>
                  Saved progress restored ({draftRestoredCount} answered • {formatTime(timeLeftSeconds)} remaining).
                </span>
              </div>
            )}

            {startError && (
              <div style={{ background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.3)', color: '#f87171', padding: '10px 12px', borderRadius: '8px', fontSize: '13px', marginBottom: '12px' }}>
                {startError}
              </div>
            )}

            <div className="cap-modal-summary" style={{ margin: '12px 0 20px 0' }}>
              <div className="cap-summary-card">
                <div className="cap-summary-num">{assessmentData.durationMinutes}m</div>
                <div className="cap-summary-label">Duration</div>
              </div>
              <div className="cap-summary-card">
                <div className="cap-summary-num">{totalQuestions}</div>
                <div className="cap-summary-label">Questions</div>
              </div>
              <div className="cap-summary-card">
                <div className="cap-summary-num">{assessmentData.passingScore}%</div>
                <div className="cap-summary-label">Pass Score</div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {assessmentData.instructions.map((inst, i) => (
                <div key={i} style={{ display: 'flex', gap: '10px', fontSize: '13px', color: '#d1d5db' }}>
                  <Info size={16} style={{ color: '#818cf8', flexShrink: 0, marginTop: '2px' }} />
                  <span>{inst}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="cap-modal-footer">
              <button
                className="cap-btn-sec"
                disabled={startingSession}
                onClick={() => navigate('/candidate/my-assessments')}
              >
                Cancel & Exit
              </button>
                <button
                  className="cap-btn-prim"
                  disabled={startingSession}
                  onClick={handleStartTest}
                >
                  {startingSession ? 'Starting...' : 'Start Assessment Session'}
                </button>
              </div>
          </div>
        </div>
        )}

        {/* ── SUBMIT CONFIRMATION MODAL ── */}
        {showSubmitModal && (
          <div className="cap-modal-overlay">
            <div className="cap-modal-box">
              <div className="cap-modal-header">
                <div className="cap-modal-icon" style={{ background: 'rgba(16, 185, 129, 0.2)', color: '#34d399' }}>
                  <Send size={24} />
                </div>
                <div>
                  <h3 className="cap-modal-title">Submit Assessment?</h3>
                  <span className="cap-subtitle">Confirm your final submission</span>
                </div>
              </div>

              <div className="cap-modal-body">
                <p>Are you sure you want to finalize and submit your assessment answers?</p>

                {submitError && (
                  <div style={{ background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.3)', color: '#f87171', padding: '10px 12px', borderRadius: '8px', fontSize: '13px', marginBottom: '12px' }}>
                    {submitError}
                  </div>
                )}

                <div className="cap-modal-summary">
                  <div className="cap-summary-card">
                    <div className="cap-summary-num" style={{ color: '#34d399' }}>{answeredCount}</div>
                    <div className="cap-summary-label">Answered</div>
                  </div>
                  <div className="cap-summary-card">
                    <div className="cap-summary-num" style={{ color: '#f59e0b' }}>{flaggedCount}</div>
                    <div className="cap-summary-label">Flagged</div>
                  </div>
                  <div className="cap-summary-card">
                    <div className="cap-summary-num" style={{ color: '#f87171' }}>{unansweredCount}</div>
                    <div className="cap-summary-label">Unanswered</div>
                  </div>
                </div>
              </div>

              <div className="cap-modal-footer">
                <button className="cap-btn-sec" disabled={isSubmitting} onClick={() => setShowSubmitModal(false)}>
                  Back to Test
                </button>
                <button className="cap-btn-submit" disabled={isSubmitting} onClick={handleFinalSubmit}>
                  {isSubmitting ? 'Submitting...' : 'Confirm Final Submission'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }
