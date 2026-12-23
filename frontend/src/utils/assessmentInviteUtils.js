/**
 * Splits a single or comma/newline-separated email string into unique email entries.
 * @param {string} [rawInput='']
 * @returns {string[]}
 */
export const parseEmailEntries = (rawInput = '') => {
  const seen = new Set();
  const emails = [];
  String(rawInput)
    .split(/[\s,;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .forEach((entry) => {
      const key = entry.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        emails.push(entry);
      }
    });
  return emails;
};

/**
 * Safely copies text to the browser clipboard without throwing in restricted contexts.
 * @param {string} text
 */
export const copyToClipboard = (text) => {
  if (!text || typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return;
  }
  Promise.resolve(navigator.clipboard.writeText(text)).catch(() => {});
};

/**
 * Builds either a single-candidate or batch invitation API payload.
 * @param {object} options
 * @param {string[]} options.emails
 * @param {string} [options.candidateName='']
 * @param {string} [options.mode='Optional']
 * @param {number} [options.expiresInHours=72]
 * @returns {object}
 */
export const buildInvitePayload = ({
  emails = [],
  candidateName = '',
  mode = 'Optional',
  expiresInHours = 72,
}) => {
  const hours = Number(expiresInHours) || 72;
  if (emails.length === 1) {
    return {
      email: emails[0],
      name: candidateName.trim() || undefined,
      mode,
      expiresInHours: hours,
    };
  }
  return {
    recipients: emails.map((email) => ({ email })),
    mode,
    expiresInHours: hours,
  };
};

const ASSESSMENT_DRAFT_PREFIX = 'intellihire_assessment_draft';

/**
 * Checks whether an answer value represents a completed response.
 * @param {*} value
 * @returns {boolean}
 */
export const isQuestionAnswered = (value) => {
  if (Array.isArray(value)) return value.length > 0;
  return value !== undefined && value !== '';
};

/**
 * Builds a deterministic localStorage key scoped by user and assessment identifier.
 * @param {object} [options]
 * @param {string|number|null} [options.userId=null]
 * @param {string|number|null} [options.assessmentId='']
 * @returns {string}
 */
export const buildAssessmentDraftKey = ({ userId = null, assessmentId = '' } = {}) => {
  const userPart = userId != null && String(userId).trim() ? String(userId).trim() : 'anon';
  const idPart = String(assessmentId || 'default').trim().toLowerCase();
  return `${ASSESSMENT_DRAFT_PREFIX}:${userPart}:${idPart}`;
};

/**
 * Safely reads a saved assessment draft from localStorage.
 * @param {string} key
 * @returns {object|null}
 */
export const loadAssessmentDraft = (key) => {
  if (!key || typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
};

/**
 * Safely saves an assessment draft snapshot to localStorage.
 * @param {string} key
 * @param {object} draft
 * @returns {boolean}
 */
export const saveAssessmentDraft = (key, draft) => {
  if (!key || typeof window === 'undefined' || !window.localStorage || !draft) return false;
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({ ...draft, updatedAt: new Date().toISOString() })
    );
    return true;
  } catch {
    return false;
  }
};

/**
 * Safely removes a saved assessment draft from localStorage.
 * @param {string} key
 */
export const clearAssessmentDraft = (key) => {
  if (!key || typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage quota or security errors
  }
};
