export const DEFAULT_SESSION_TIME_LIMIT_SECONDS = 15 * 60;
export const DEFAULT_QUESTION_DURATION_SECONDS = 3 * 60;
export const TIMER_GRACE_EXTENSION_SECONDS = 2 * 60;

/**
 * Parses a question duration label (e.g. "5 min", "90s", "10 minutes") into seconds.
 * @param {unknown} durationValue
 * @param {number} [fallbackSeconds=180]
 * @returns {number}
 */
export const parseQuestionDurationSeconds = (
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
 * Computes total session time limit in seconds from an explicit limit or question list.
 * @param {Array<object>} questions
 * @param {number|null} [explicitLimitSeconds]
 * @returns {number}
 */
export const computeTotalSessionTimeLimit = (questions = [], explicitLimitSeconds = null) => {
  if (
    explicitLimitSeconds !== undefined &&
    explicitLimitSeconds !== null &&
    Number.isFinite(Number(explicitLimitSeconds)) &&
    Number(explicitLimitSeconds) > 0
  ) {
    return Math.max(60, Math.min(7200, Math.round(Number(explicitLimitSeconds))));
  }

  const safeQuestions = Array.isArray(questions) ? questions : [];
  if (safeQuestions.length === 0) return DEFAULT_SESSION_TIME_LIMIT_SECONDS;

  const hasAnyDuration = safeQuestions.some(
    (q) => q && (q.duration || q.durationSeconds || q.timeLimitSeconds)
  );
  if (!hasAnyDuration) return DEFAULT_SESSION_TIME_LIMIT_SECONDS;

  const total = safeQuestions.reduce((sum, q) => {
    if (q?.timeLimitSeconds && Number(q.timeLimitSeconds) > 0) {
      return sum + Math.round(Number(q.timeLimitSeconds));
    }
    if (q?.durationSeconds && Number(q.durationSeconds) > 0) {
      return sum + Math.round(Number(q.durationSeconds));
    }
    return sum + parseQuestionDurationSeconds(q?.duration, DEFAULT_QUESTION_DURATION_SECONDS);
  }, 0);

  return Math.max(180, Math.min(5400, total));
};

/**
 * Formats seconds as MM:SS or HH:MM:SS for display.
 * @param {number} seconds
 * @returns {string}
 */
export const formatTimerClock = (seconds) => {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;

  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
};

/**
 * Determines the current timer visual/behavioral phase.
 */
export const getTimerPhase = ({
  remainingSeconds = 0,
  timeLimitSeconds = DEFAULT_SESSION_TIME_LIMIT_SECONDS,
  timerStatus = 'running',
}) => {
  if (timerStatus === 'paused') return 'paused';
  if (timerStatus === 'expired' || remainingSeconds <= 0) return 'expired';

  const limit = Math.max(1, Number(timeLimitSeconds) || DEFAULT_SESSION_TIME_LIMIT_SECONDS);
  const criticalThreshold = Math.min(60, Math.round(limit * 0.1));
  const warningThreshold = Math.min(180, Math.round(limit * 0.2));

  if (remainingSeconds <= criticalThreshold) return 'critical';
  if (remainingSeconds <= warningThreshold) return 'warning';
  return 'normal';
};

/**
 * Computes pacing metadata for an individual question against its recommended budget.
 */
export const getQuestionPaceStatus = (spentSeconds = 0, question = null) => {
  const targetSeconds =
    question?.timeLimitSeconds && Number(question.timeLimitSeconds) > 0
      ? Math.round(Number(question.timeLimitSeconds))
      : parseQuestionDurationSeconds(question?.duration, DEFAULT_QUESTION_DURATION_SECONDS);
  const spent = Math.max(0, Math.round(Number(spentSeconds) || 0));
  const percentUsed = Math.min(100, Math.round((spent / Math.max(1, targetSeconds)) * 100));
  const isOverBudget = spent > targetSeconds;

  return {
    targetSeconds,
    spentSeconds: spent,
    percentUsed,
    isOverBudget,
    label: isOverBudget ? 'Over Target Pace' : 'On Pace',
  };
};
