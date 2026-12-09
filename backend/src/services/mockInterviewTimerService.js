const DEFAULT_SESSION_TIME_LIMIT_SECONDS = 15 * 60;
const DEFAULT_QUESTION_DURATION_SECONDS = 3 * 60;
const MIN_SESSION_TIME_LIMIT_SECONDS = 60;
const MAX_SESSION_TIME_LIMIT_SECONDS = 7200;

const ALLOWED_TIMER_STATUSES = ['running', 'paused', 'expired', 'completed'];
const ALLOWED_TIMER_ACTIONS = ['sync', 'pause', 'resume', 'expire', 'reset'];

/**
 * Parses a human-readable question duration string (e.g. "5 min", "90s", "10 minutes")
 * into seconds.
 * @param {unknown} durationValue
 * @param {number} [fallbackSeconds=180]
 * @returns {number}
 */
const parseQuestionDurationSeconds = (
  durationValue,
  fallbackSeconds = DEFAULT_QUESTION_DURATION_SECONDS
) => {
  if (typeof durationValue === 'number' && Number.isFinite(durationValue) && durationValue > 0) {
    return Math.max(30, Math.round(durationValue));
  }
  if (typeof durationValue !== 'string' || !durationValue.trim()) {
    return fallbackSeconds;
  }

  const normalized = durationValue.trim().toLowerCase();
  const numericMatch = normalized.match(/(\d+(?:\.\d+)?)/);
  if (!numericMatch) return fallbackSeconds;

  const num = Number(numericMatch[1]);
  if (!Number.isFinite(num) || num <= 0) return fallbackSeconds;

  if (normalized.includes('hr') || normalized.includes('hour')) {
    return Math.round(num * 3600);
  }
  if (normalized.includes('sec') || /\d+\s*s\b/.test(normalized)) {
    return Math.max(30, Math.round(num));
  }
  return Math.max(30, Math.round(num * 60));
};

/**
 * Computes the session time budget (in seconds) from an explicit limit or question list.
 */
const computeSessionTimeLimitSeconds = (questions = [], explicitLimitSeconds = null) => {
  if (
    explicitLimitSeconds !== undefined &&
    explicitLimitSeconds !== null &&
    Number.isFinite(Number(explicitLimitSeconds)) &&
    Number(explicitLimitSeconds) > 0
  ) {
    return Math.max(
      MIN_SESSION_TIME_LIMIT_SECONDS,
      Math.min(MAX_SESSION_TIME_LIMIT_SECONDS, Math.round(Number(explicitLimitSeconds)))
    );
  }

  const safeQuestions = Array.isArray(questions) ? questions : [];
  if (safeQuestions.length === 0) {
    return DEFAULT_SESSION_TIME_LIMIT_SECONDS;
  }

  const hasAnyDuration = safeQuestions.some(
    (q) => q && (q.duration || q.durationSeconds || q.timeLimitSeconds)
  );
  if (!hasAnyDuration) {
    return DEFAULT_SESSION_TIME_LIMIT_SECONDS;
  }

  const totalSeconds = safeQuestions.reduce((sum, q) => {
    if (q?.timeLimitSeconds && Number(q.timeLimitSeconds) > 0) {
      return sum + Math.round(Number(q.timeLimitSeconds));
    }
    if (q?.durationSeconds && Number(q.durationSeconds) > 0) {
      return sum + Math.round(Number(q.durationSeconds));
    }
    return sum + parseQuestionDurationSeconds(q?.duration, DEFAULT_QUESTION_DURATION_SECONDS);
  }, 0);

  return Math.max(
    MIN_SESSION_TIME_LIMIT_SECONDS,
    Math.min(MAX_SESSION_TIME_LIMIT_SECONDS, totalSeconds)
  );
};

/**
 * Builds per-question recommended time budgets in seconds keyed by question index.
 */
const buildQuestionTimeBudgets = (questions = []) => {
  const safeQuestions = Array.isArray(questions) ? questions : [];
  const budgets = {};
  safeQuestions.forEach((q, idx) => {
    budgets[String(idx)] =
      q?.timeLimitSeconds && Number(q.timeLimitSeconds) > 0
        ? Math.round(Number(q.timeLimitSeconds))
        : parseQuestionDurationSeconds(q?.duration, DEFAULT_QUESTION_DURATION_SECONDS);
  });
  return budgets;
};

/**
 * Creates the initial timer state payload for a new mock interview session.
 */
const buildInitialTimerState = ({
  timeLimitSeconds = DEFAULT_SESSION_TIME_LIMIT_SECONDS,
  questions = [],
  now = new Date().toISOString(),
} = {}) => {
  const safeLimit = computeSessionTimeLimitSeconds(questions, timeLimitSeconds);
  return {
    status: 'running',
    timeLimitSeconds: safeLimit,
    elapsedSeconds: 0,
    remainingSeconds: safeLimit,
    pausedAt: null,
    totalPausedSeconds: 0,
    expiredAt: null,
    graceSecondsAdded: 0,
    lastSyncedAt: now,
    questionBudgets: buildQuestionTimeBudgets(questions),
  };
};

/**
 * Reconciles timer state transitions (sync, pause, resume, expire, reset)
 * and computes remaining/elapsed/paused durations safely.
 */
const reconcileTimerState = ({
  existingTimerState = {},
  timeLimitSeconds = null,
  elapsedSeconds = null,
  action = 'sync',
  sessionStatus = 'in_progress',
  questions = [],
  graceSeconds = 0,
  now = new Date().toISOString(),
} = {}) => {
  const prev =
    existingTimerState && typeof existingTimerState === 'object' ? existingTimerState : {};
  const normalizedAction = ALLOWED_TIMER_ACTIONS.includes(String(action || '').toLowerCase())
    ? String(action).toLowerCase()
    : 'sync';

  const baseLimit = computeSessionTimeLimitSeconds(
    questions,
    timeLimitSeconds !== null && timeLimitSeconds !== undefined
      ? timeLimitSeconds
      : prev.timeLimitSeconds
  );

  const extraGrace =
    Number.isFinite(Number(graceSeconds)) && Number(graceSeconds) > 0
      ? Math.round(Number(graceSeconds))
      : 0;
  const effectiveLimit = Math.min(
    MAX_SESSION_TIME_LIMIT_SECONDS,
    baseLimit + (normalizedAction === 'reset' ? 0 : extraGrace)
  );

  let nextElapsed =
    elapsedSeconds !== undefined && elapsedSeconds !== null && Number.isFinite(Number(elapsedSeconds))
      ? Math.max(0, Math.round(Number(elapsedSeconds)))
      : Math.max(0, Number(prev.elapsedSeconds) || 0);

  if (normalizedAction !== 'reset' && Number.isFinite(Number(prev.elapsedSeconds))) {
    nextElapsed = Math.max(Number(prev.elapsedSeconds) || 0, nextElapsed);
  }
  if (normalizedAction === 'reset') {
    nextElapsed = 0;
  }

  let nextStatus = ALLOWED_TIMER_STATUSES.includes(prev.status) ? prev.status : 'running';
  let pausedAt = prev.pausedAt || null;
  let totalPausedSeconds = Math.max(0, Number(prev.totalPausedSeconds) || 0);
  let expiredAt = prev.expiredAt || null;
  let graceSecondsAdded = Math.max(0, Number(prev.graceSecondsAdded) || 0) + extraGrace;

  if (normalizedAction === 'reset') {
    nextStatus = 'running';
    pausedAt = null;
    totalPausedSeconds = 0;
    expiredAt = null;
    graceSecondsAdded = 0;
  } else if (sessionStatus === 'completed' || sessionStatus === 'abandoned') {
    nextStatus = 'completed';
    pausedAt = null;
  } else if (normalizedAction === 'pause') {
    if (nextStatus !== 'paused') {
      pausedAt = now;
    }
    nextStatus = 'paused';
  } else if (normalizedAction === 'resume') {
    if (pausedAt) {
      const pausedDelta = Math.max(
        0,
        Math.round((new Date(now).getTime() - new Date(pausedAt).getTime()) / 1000)
      );
      if (Number.isFinite(pausedDelta)) {
        totalPausedSeconds += pausedDelta;
      }
    }
    pausedAt = null;
    nextStatus = 'running';
    if (extraGrace > 0) {
      expiredAt = null;
    }
  } else if (normalizedAction === 'expire') {
    nextStatus = 'expired';
    pausedAt = null;
    expiredAt = expiredAt || now;
    nextElapsed = Math.max(nextElapsed, effectiveLimit);
  }

  const remainingSeconds = Math.max(0, effectiveLimit - nextElapsed);
  if (
    remainingSeconds === 0 &&
    nextStatus === 'running' &&
    sessionStatus === 'in_progress'
  ) {
    nextStatus = 'expired';
    expiredAt = expiredAt || now;
  }

  return {
    status: nextStatus,
    timeLimitSeconds: effectiveLimit,
    elapsedSeconds: nextElapsed,
    remainingSeconds,
    pausedAt,
    totalPausedSeconds,
    expiredAt,
    graceSecondsAdded,
    lastSyncedAt: now,
    questionBudgets:
      prev.questionBudgets && Object.keys(prev.questionBudgets).length > 0 && normalizedAction !== 'reset'
        ? prev.questionBudgets
        : buildQuestionTimeBudgets(questions),
  };
};

/**
 * Computes a derived timer summary with warning/critical/expired flags for UI & API consumers.
 */
const buildTimerSummary = ({
  timerState = {},
  timeLimitSeconds = DEFAULT_SESSION_TIME_LIMIT_SECONDS,
  durationSeconds = 0,
  status = 'in_progress',
  questions = [],
} = {}) => {
  const reconciled = reconcileTimerState({
    existingTimerState: timerState,
    timeLimitSeconds: timerState?.timeLimitSeconds || timeLimitSeconds,
    elapsedSeconds: Math.max(Number(durationSeconds) || 0, Number(timerState?.elapsedSeconds) || 0),
    action: 'sync',
    sessionStatus: status,
    questions,
    now: timerState?.lastSyncedAt || new Date().toISOString(),
  });

  const limit = Math.max(1, reconciled.timeLimitSeconds);
  const percentUsed = Math.min(100, Math.round((reconciled.elapsedSeconds / limit) * 100));
  const percentRemaining = Math.max(0, 100 - percentUsed);
  const warningThresholdSeconds = Math.min(180, Math.round(limit * 0.2));
  const criticalThresholdSeconds = Math.min(60, Math.round(limit * 0.1));

  return {
    status: reconciled.status,
    timeLimitSeconds: reconciled.timeLimitSeconds,
    elapsedSeconds: reconciled.elapsedSeconds,
    remainingSeconds: reconciled.remainingSeconds,
    percentUsed,
    percentRemaining,
    isPaused: reconciled.status === 'paused',
    isExpired: reconciled.status === 'expired' || reconciled.remainingSeconds === 0,
    isWarning:
      reconciled.remainingSeconds > 0 &&
      reconciled.remainingSeconds <= warningThresholdSeconds,
    isCritical:
      reconciled.remainingSeconds > 0 &&
      reconciled.remainingSeconds <= criticalThresholdSeconds,
    totalPausedSeconds: reconciled.totalPausedSeconds,
    graceSecondsAdded: reconciled.graceSecondsAdded,
    questionBudgets: reconciled.questionBudgets,
  };
};

module.exports = {
  DEFAULT_SESSION_TIME_LIMIT_SECONDS,
  DEFAULT_QUESTION_DURATION_SECONDS,
  MIN_SESSION_TIME_LIMIT_SECONDS,
  MAX_SESSION_TIME_LIMIT_SECONDS,
  ALLOWED_TIMER_STATUSES,
  ALLOWED_TIMER_ACTIONS,
  parseQuestionDurationSeconds,
  computeSessionTimeLimitSeconds,
  buildQuestionTimeBudgets,
  buildInitialTimerState,
  reconcileTimerState,
  buildTimerSummary,
};
