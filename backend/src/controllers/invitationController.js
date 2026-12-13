const keys = require('../../key');
const { findAssessmentByIdOrCode } = require('../models/assessmentModel');
const { findCandidateByUserId } = require('../models/candidateModel');
const { findRecruiterByUserId } = require('../models/recruiterModel');
const {
  upsertAssessmentInvitation,
  findInvitationsByAssessment,
  findInvitationByToken,
  findInvitationsForCandidate,
  linkCandidateUserToInvitations,
  markInvitationOpened,
  markInvitationStarted,
} = require('../models/invitationModel');
const { sendAssessmentInviteEmail } = require('../services/mailService');
const {
  normalizeEmail,
  normalizeInviteMode,
  validateInvitationForSend,
  validateInvitationAccess,
} = require('../utils/assessmentInviteToken');
const { successResponse, errorResponse } = require('../utils/response');

/**
 * Resolves the authenticated candidate's profile ID from a user ID (non-fatal).
 * @param {number|null} userId
 * @returns {Promise<number|null>}
 */
const resolveCandidateProfileId = async (userId) => {
  if (!userId) return null;
  try {
    const candidate = await findCandidateByUserId(userId);
    return candidate ? candidate.id : null;
  } catch {
    return null;
  }
};

/**
 * Resolves the authenticated recruiter's profile ID from req.user.
 * @param {object} req
 * @returns {Promise<{ userId: number|null, recruiterId: number|null }>}
 */
const resolveRecruiterId = async (req) => {
  const userId = req.user ? req.user.id : null;
  if (!userId) return { userId: null, recruiterId: null };

  let recruiterId = null;
  try {
    const recruiter = await findRecruiterByUserId(userId);
    if (recruiter) {
      recruiterId = recruiter.id;
    }
  } catch {
    recruiterId = null;
  }

  return { userId, recruiterId };
};

/**
 * Ensures the requesting recruiter (or admin) has permission to manage invitations for an assessment.
 * @param {object} req
 * @param {object} assessment
 */
const assertAssessmentInviteAccess = async (req, assessment) => {
  if (req.user?.role === 'admin') return;

  const { userId, recruiterId } = await resolveRecruiterId(req);

  if (recruiterId != null && assessment.recruiterId && assessment.recruiterId !== recruiterId) {
    const error = new Error('You do not have permission to manage invitations for this assessment.');
    error.statusCode = 403;
    throw error;
  }

  if (userId != null && assessment.userId && assessment.userId !== userId && !recruiterId) {
    const error = new Error('You do not have permission to manage invitations for this assessment.');
    error.statusCode = 403;
    throw error;
  }
};

/**
 * Picks a fallback frontend origin when APP_URL is not configured in environment variables.
 * @param {object} req
 * @returns {string|null}
 */
const resolveRequestAppUrl = (req) => {
  if (keys.appUrl && String(keys.appUrl).trim()) {
    return null;
  }
  const origin = req.headers?.origin;
  if (typeof origin === 'string' && /^https?:\/\/[^/\s]+$/i.test(origin.trim())) {
    return origin.trim();
  }
  return null;
};

/**
 * Normalizes single-recipient or batch-recipient invite payloads and deduplicates by email.
 * @param {object} body
 * @returns {{ isSingleRequest: boolean, recipients: Array<{ email: string, name: string|null, mode?: string }> }}
 */
const parseRecipientPayload = (body = {}) => {
  const batchInput = Array.isArray(body.recipients)
    ? body.recipients
    : Array.isArray(body.candidates)
      ? body.candidates
      : Array.isArray(body.emails)
        ? body.emails
        : null;

  const isSingleRequest = batchInput === null;
  const rawList = isSingleRequest
    ? [
        {
          email: body.email ?? body.candidateEmail,
          name: body.name ?? body.candidateName ?? null,
          mode: body.mode ?? body.inviteMode,
        },
      ].filter((item) => item.email !== undefined && item.email !== null && String(item.email).trim() !== '')
    : batchInput;

  if (!rawList || rawList.length === 0) {
    const error = new Error('At least one candidate email address is required.');
    error.statusCode = 400;
    throw error;
  }

  const seenEmails = new Set();
  const recipients = [];

  for (const entry of rawList) {
    const rawEmail = typeof entry === 'string' ? entry : (entry?.email ?? entry?.candidateEmail);
    const rawName = typeof entry === 'object' && entry !== null ? (entry.name ?? entry.candidateName ?? null) : null;
    const rawMode = typeof entry === 'object' && entry !== null ? (entry.mode ?? entry.inviteMode) : undefined;

    if (isSingleRequest) {
      const normalized = normalizeEmail(rawEmail);
      recipients.push({ email: normalized, name: rawName, mode: rawMode });
      continue;
    }

    // For batch payloads, preserve malformed entries so they surface in per-item failures.
    const trimmedKey = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : String(rawEmail ?? '');
    if (trimmedKey && seenEmails.has(trimmedKey)) continue;
    if (trimmedKey) seenEmails.add(trimmedKey);

    recipients.push({
      email: rawEmail,
      name: rawName,
      mode: rawMode,
    });
  }

  return { isSingleRequest, recipients };
};

/**
 * POST /api/assessments/:id/invite
 * Sends or resends assessment invitation email(s) to one or more candidates.
 */
const sendAssessmentInvitesHandler = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return errorResponse(res, 'Assessment ID or code is required.', 400);
    }

    const body = req.body || {};
    const defaultMode = normalizeInviteMode(body.inviteMode ?? body.mode ?? 'Optional');
    const { expiresAt = null, expiresInHours = 72 } = body;

    const assessment = await findAssessmentByIdOrCode(id);
    if (!assessment) {
      return errorResponse(res, 'Assessment not found.', 404);
    }

    await assertAssessmentInviteAccess(req, assessment);
    validateInvitationForSend(assessment, null);

    const { isSingleRequest, recipients } = parseRecipientPayload(body);
    const appUrl = resolveRequestAppUrl(req);

    const sent = [];
    const skipped = [];
    const failed = [];

    for (const recipient of recipients) {
      try {
        const effectiveMode = recipient.mode !== undefined ? normalizeInviteMode(recipient.mode) : defaultMode;

        const { invitation, rawToken, isResend } = await upsertAssessmentInvitation({
          assessmentIdentifier: assessment.numericId,
          candidateEmail: recipient.email,
          candidateName: recipient.name,
          invitedByUserId: req.user?.id || null,
          inviteMode: effectiveMode,
          expiresAt,
          expiresInHours,
        });

        if (effectiveMode === 'Skip') {
          skipped.push({ ...invitation, isResend, delivered: false });
          continue;
        }

        const mailResult = await sendAssessmentInviteEmail({
          to: invitation.candidateEmail,
          candidateName: invitation.candidateName,
          assessmentTitle: assessment.title,
          assessmentCode: assessment.assessmentCode || assessment.id,
          jobRole: assessment.jobRole,
          company: assessment.company,
          duration: assessment.duration,
          passingScore: assessment.passingScore,
          inviteMode: effectiveMode,
          expiresAt: invitation.expiresAt,
          rawToken,
          appUrl,
        });

        sent.push({
          ...invitation,
          isResend,
          delivered: Boolean(mailResult.delivered),
          ...(mailResult.delivered ? {} : { devInviteUrl: mailResult.inviteUrl }),
        });
      } catch (itemError) {
        if (isSingleRequest) {
          throw itemError;
        }
        failed.push({
          email: recipient.email,
          statusCode: itemError.statusCode || 500,
          message: itemError.message || 'Failed to send invitation.',
        });
      }
    }

    if (sent.length === 0 && skipped.length === 0 && failed.length > 0) {
      return errorResponse(res, failed[0].message, failed[0].statusCode || 400);
    }

    const invitations = [...sent, ...skipped];
    const message =
      sent.length > 0
        ? `Sent ${sent.length} assessment invitation${sent.length === 1 ? '' : 's'}.`
        : 'Assessment invitation status updated.';

    return successResponse(
      res,
      message,
      {
        assessmentId: assessment.id,
        sentCount: sent.length,
        skippedCount: skipped.length,
        failedCount: failed.length,
        invitation: invitations[0] || null,
        invitations,
        sent,
        skipped,
        failed,
      },
      sent.length > 0 ? 201 : 200
    );
  } catch (error) {
    console.error('Error sending assessment invitations:', error);
    const statusCode = error.statusCode || 500;
    return errorResponse(res, error.message || 'Failed to send assessment invitation.', statusCode);
  }
};

/**
 * GET /api/assessments/:id/invitations
 * Lists all candidate invitations and status tracking for an assessment.
 */
const getAssessmentInvitationsHandler = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return errorResponse(res, 'Assessment ID or code is required.', 400);
    }

    const assessment = await findAssessmentByIdOrCode(id);
    if (!assessment) {
      return errorResponse(res, 'Assessment not found.', 404);
    }

    await assertAssessmentInviteAccess(req, assessment);

    const invitations = await findInvitationsByAssessment(assessment.numericId);
    return successResponse(res, 'Assessment invitations retrieved successfully.', {
      assessmentId: assessment.id,
      invitations,
      total: invitations.length,
    });
  } catch (error) {
    console.error('Error fetching assessment invitations:', error);
    const statusCode = error.statusCode || 500;
    return errorResponse(res, error.message || 'Failed to retrieve assessment invitations.', statusCode);
  }
};

/**
 * Resolves an invitation by raw token, enforces access/expiry/ownership checks,
 * and links email-only invitations when a matching candidate user is authenticated.
 * @param {string} token
 * @param {object|null} [user=null]
 * @returns {Promise<{ invitation: object, access: { valid: true, isCompleted: boolean, isExpired: false } }>}
 */
const resolveAndValidateInviteForRequest = async (token, user = null) => {
  if (!token || !String(token).trim()) {
    const error = new Error('Invitation token is required.');
    error.statusCode = 400;
    throw error;
  }

  let invitation = await findInvitationByToken(token);
  const access = validateInvitationAccess(invitation, { candidateUser: user });

  if (
    user &&
    String(user.role || '').toLowerCase() === 'candidate' &&
    user.email &&
    invitation.candidateUserId == null
  ) {
    const candidateId = await resolveCandidateProfileId(user.id);
    const linkedCount = await linkCandidateUserToInvitations({
      userId: user.id,
      email: user.email,
      candidateId,
    });
    if (linkedCount > 0) {
      invitation = (await findInvitationByToken(token)) || invitation;
    }
  }

  return { invitation, access };
};

/**
 * GET /api/assessments/invite/:token
 * Validates an invitation link (with optional auth) and marks Sent invites as Opened.
 */
const resolveInvitationTokenHandler = async (req, res) => {
  try {
    const { token } = req.params;
    const { invitation, access } = await resolveAndValidateInviteForRequest(token, req.user || null);

    let resolvedInvitation = invitation;
    if (!access.isCompleted) {
      const opened = await markInvitationOpened(invitation.numericId);
      if (opened) {
        resolvedInvitation = opened;
      }
    }

    return successResponse(res, 'Assessment invitation resolved successfully.', {
      invitation: resolvedInvitation,
      requiresAuth: !req.user,
      isCompleted: access.isCompleted,
    });
  } catch (error) {
    console.error('Error resolving assessment invitation:', error);
    const statusCode = error.statusCode || 500;
    return errorResponse(res, error.message || 'Failed to resolve assessment invitation.', statusCode);
  }
};

/**
 * POST /api/assessments/invite/:token/start
 * Marks a valid invitation as Started once an authenticated candidate begins the assessment.
 */
const startInvitationHandler = async (req, res) => {
  try {
    if (!req.user) {
      return errorResponse(res, 'Authentication required to start this assessment.', 401);
    }

    const { token } = req.params;
    const { invitation, access } = await resolveAndValidateInviteForRequest(token, req.user);

    if (access.isCompleted) {
      return errorResponse(res, 'You have already completed this assessment.', 409);
    }

    const started = await markInvitationStarted(invitation.numericId);
    return successResponse(res, 'Assessment invitation started.', {
      invitation: started || invitation,
    });
  } catch (error) {
    console.error('Error starting assessment invitation:', error);
    const statusCode = error.statusCode || 500;
    return errorResponse(res, error.message || 'Failed to start assessment invitation.', statusCode);
  }
};

/**
 * GET /api/assessments/my-invitations
 * Lists all active invitations assigned to the authenticated candidate (linking email-only invites).
 */
const getMyInvitationsHandler = async (req, res) => {
  try {
    if (!req.user) {
      return errorResponse(res, 'Authentication required.', 401);
    }

    if (req.user.email) {
      const candidateId = await resolveCandidateProfileId(req.user.id);
      await linkCandidateUserToInvitations({
        userId: req.user.id,
        email: req.user.email,
        candidateId,
      });
    }

    const invitations = await findInvitationsForCandidate({
      userId: req.user.id,
      email: req.user.email || null,
    });

    return successResponse(res, 'Candidate invitations retrieved successfully.', {
      invitations,
      total: invitations.length,
    });
  } catch (error) {
    console.error('Error fetching candidate invitations:', error);
    const statusCode = error.statusCode || 500;
    return errorResponse(res, error.message || 'Failed to retrieve candidate invitations.', statusCode);
  }
};

module.exports = {
  sendAssessmentInvitesHandler,
  getAssessmentInvitationsHandler,
  resolveInvitationTokenHandler,
  startInvitationHandler,
  getMyInvitationsHandler,
};
