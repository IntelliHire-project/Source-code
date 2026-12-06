const { generateVerificationToken, hashToken } = require('./verificationToken');

const DEFAULT_INVITE_EXPIRY_HOURS = 72;
const INVITE_TOKEN_TTL_MS = DEFAULT_INVITE_EXPIRY_HOURS * 60 * 60 * 1000;

const VALID_INVITE_MODES = Object.freeze({
  mandatory: 'Mandatory',
  optional: 'Optional',
  skip: 'Skip',
});

const INVITE_STATUSES = Object.freeze({
  SENT: 'Sent',
  OPENED: 'Opened',
  STARTED: 'Started',
  COMPLETED: 'Completed',
  EXPIRED: 'Expired',
  SKIPPED: 'Skipped',
});

/**
 * Creates an Error object annotated with an HTTP status code.
 * @param {string} message
 * @param {number} [statusCode=400]
 * @returns {Error}
 */
const createHttpError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

/**
 * Trims, lowercases, and validates a candidate email address.
 * @param {string} email
 * @returns {string}
 */
const normalizeEmail = (email) => {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw createHttpError('A valid candidate email address is required.', 400);
  }
  return normalized;
};

/**
 * Normalizes an invitation delivery mode to its canonical label.
 * @param {string} [mode='Optional']
 * @returns {'Mandatory'|'Optional'|'Skip'}
 */
const normalizeInviteMode = (mode = 'Optional') => {
  if (mode === undefined || mode === null || String(mode).trim() === '') {
    return 'Optional';
  }
  const canonical = VALID_INVITE_MODES[String(mode).trim().toLowerCase()];
  if (!canonical) {
    throw createHttpError("Invalid invite mode. Expected 'Mandatory', 'Optional', or 'Skip'.", 400);
  }
  return canonical;
};

/**
 * Resolves the expiration timestamp for an assessment invitation.
 * Defaults to 72 hours from `now`.
 * @param {object} [options]
 * @param {Date|string|null} [options.expiresAt=null]
 * @param {number} [options.expiresInHours=72]
 * @param {Date} [options.now=new Date()]
 * @returns {Date}
 */
const resolveInviteExpiry = ({
  expiresAt = null,
  expiresInHours = DEFAULT_INVITE_EXPIRY_HOURS,
  now = new Date(),
} = {}) => {
  if (expiresAt != null && expiresAt !== '') {
    const parsed = new Date(expiresAt);
    if (Number.isNaN(parsed.getTime())) {
      throw createHttpError('Invalid invitation expiration date.', 400);
    }
    if (parsed <= now) {
      throw createHttpError('Invitation expiration date must be in the future.', 400);
    }
    return parsed;
  }

  const hours = Number(expiresInHours);
  if (!Number.isFinite(hours) || hours <= 0) {
    throw createHttpError('Invitation expiry hours must be a positive number.', 400);
  }
  return new Date(now.getTime() + hours * 60 * 60 * 1000);
};

/**
 * Generates a raw invitation token, its SHA-256 database hash, and its expiry timestamp.
 * @param {object} [options]
 * @returns {{ rawToken: string, tokenHash: string, expiresAt: Date }}
 */
const createInviteToken = (options = {}) => {
  const expiresAt = resolveInviteExpiry(options);
  const rawToken = generateVerificationToken();
  const tokenHash = hashToken(rawToken);
  return { rawToken, tokenHash, expiresAt };
};

/**
 * Safely normalizes and hashes an incoming raw invitation token for DB lookup.
 * Returns null if the input is blank or not a string.
 * @param {string} rawToken
 * @returns {string|null}
 */
const hashInviteToken = (rawToken) => {
  if (typeof rawToken !== 'string') return null;
  const trimmed = rawToken.trim();
  if (!trimmed) return null;
  return hashToken(trimmed);
};

/**
 * Builds the candidate assessment link to embed in invitation emails.
 * @param {string} appUrl
 * @param {string|number} assessmentCode
 * @param {string} [rawToken]
 * @returns {string}
 */
const buildAssessmentInviteUrl = (appUrl, assessmentCode, rawToken = '') => {
  const baseUrl = String(appUrl || '').trim().replace(/\/+$/, '');
  const code = String(assessmentCode || '').trim();
  if (!code) {
    throw createHttpError('Assessment code is required to build an invite link.', 400);
  }

  const path = `${baseUrl}/a/${encodeURIComponent(code)}`;
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  return token ? `${path}?invite=${encodeURIComponent(token)}` : path;
};

/**
 * Validates business rules before sending or resending an assessment invitation.
 * - Blocks inviting when assessment is in Draft or non-active status
 * - Blocks resending when an existing invitation is already Completed
 * @param {object|null} assessment
 * @param {object|null} [existingInvitation=null]
 * @returns {{ allowed: true }}
 */
const validateInvitationForSend = (assessment, existingInvitation = null) => {
  if (!assessment) {
    throw createHttpError('Assessment not found.', 404);
  }

  const assessmentStatus = String(assessment.status || '').trim().toLowerCase();
  if (assessmentStatus === 'draft') {
    throw createHttpError(
      'Cannot send invitations while the assessment is in Draft status. Publish the assessment first.',
      400
    );
  }
  if (assessmentStatus !== 'active' && assessmentStatus !== 'published') {
    throw createHttpError('Invitations can only be sent for active assessments.', 400);
  }

  if (existingInvitation && String(existingInvitation.status || '').trim() === INVITE_STATUSES.COMPLETED) {
    throw createHttpError(
      'Cannot resend invitation because the candidate has already completed this assessment.',
      409
    );
  }

  return { allowed: true };
};

/**
 * Validates whether a candidate may view/open/submit an invitation token.
 * Enforces token presence, status checks, expiration, and candidate account ownership.
 * @param {object|null} invitation
 * @param {object} [options]
 * @param {object|null} [options.candidateUser=null]
 * @param {Date} [options.now=new Date()]
 * @returns {{ valid: true, isCompleted: boolean, isExpired: false }}
 */
const validateInvitationAccess = (invitation, { candidateUser = null, now = new Date() } = {}) => {
  if (!invitation) {
    throw createHttpError('Invalid assessment invitation link.', 404);
  }

  const status = String(invitation.status || '').trim();
  if (status === INVITE_STATUSES.SKIPPED) {
    throw createHttpError('This assessment invitation is no longer active.', 403);
  }

  if (candidateUser) {
    const role = String(candidateUser.role || '').trim().toLowerCase();
    if (role && role !== 'candidate' && role !== 'admin') {
      throw createHttpError('Please sign in with a candidate account to access this assessment.', 403);
    }

    if (role !== 'admin') {
      if (
        invitation.candidateUserId != null &&
        candidateUser.id != null &&
        Number(invitation.candidateUserId) !== Number(candidateUser.id)
      ) {
        throw createHttpError('This invitation belongs to a different candidate account.', 403);
      }

      if (invitation.candidateEmail && candidateUser.email) {
        const invitedEmail = String(invitation.candidateEmail).trim().toLowerCase();
        const userEmail = String(candidateUser.email).trim().toLowerCase();
        if (invitedEmail !== userEmail) {
          throw createHttpError(
            'This invitation was sent to a different email address. Please sign in with the invited account.',
            403
          );
        }
      }
    }
  }

  if (status === INVITE_STATUSES.COMPLETED) {
    return { valid: true, isCompleted: true, isExpired: false };
  }

  const expiresAtValue = invitation.expiresAt ?? invitation.expires_at ?? null;
  const expiresAt = expiresAtValue ? new Date(expiresAtValue) : null;
  const isExpiredByDate = expiresAt && !Number.isNaN(expiresAt.getTime()) && expiresAt <= now;

  if (status === INVITE_STATUSES.EXPIRED || isExpiredByDate) {
    throw createHttpError(
      'This assessment invitation link has expired. Please ask the recruiter to resend it.',
      410
    );
  }

  return { valid: true, isCompleted: false, isExpired: false };
};

module.exports = {
  DEFAULT_INVITE_EXPIRY_HOURS,
  INVITE_TOKEN_TTL_MS,
  VALID_INVITE_MODES,
  INVITE_STATUSES,
  normalizeEmail,
  normalizeInviteMode,
  resolveInviteExpiry,
  createInviteToken,
  hashInviteToken,
  buildAssessmentInviteUrl,
  validateInvitationForSend,
  validateInvitationAccess,
};
