const db = require('../config/db');
const { findAssessmentByIdOrCode } = require('./assessmentModel');
const {
  INVITE_STATUSES,
  normalizeEmail,
  normalizeInviteMode,
  createInviteToken,
  hashInviteToken,
  validateInvitationForSend,
} = require('../utils/assessmentInviteToken');

const INVITATION_SELECT_QUERY = `
  SELECT
    ai.*,
    a.assessment_code,
    a.title AS assessment_title,
    a.description AS assessment_description,
    a.job_role,
    a.difficulty,
    a.duration AS assessment_duration,
    a.passing_score,
    a.total_points,
    a.status AS assessment_status,
    CASE
      WHEN jsonb_typeof(a.questions) = 'array' THEN jsonb_array_length(a.questions)
      ELSE 0
    END AS question_count,
    r.company_name,
    u_cand.full_name AS candidate_user_name,
    u_inv.full_name AS invited_by_name,
    sub.submission_code,
    sub.status AS submission_status,
    sub.auto_score AS submission_auto_score,
    sub.final_score AS submission_final_score
  FROM assessment_invitations ai
  JOIN assessments a ON ai.assessment_id = a.id
  LEFT JOIN recruiters r ON a.recruiter_id = r.id
  LEFT JOIN users u_cand ON ai.candidate_user_id = u_cand.id
  LEFT JOIN users u_inv ON ai.invited_by_user_id = u_inv.id
  LEFT JOIN assessment_submissions sub ON ai.submission_id = sub.id
`;

/**
 * Computes the effective invitation status, reflecting expiration when past deadline.
 * @param {object} row
 * @param {Date} [now=new Date()]
 * @returns {string}
 */
const computeEffectiveStatus = (row, now = new Date()) => {
  const rawStatus = row?.status || INVITE_STATUSES.SENT;
  if (
    rawStatus === INVITE_STATUSES.COMPLETED ||
    rawStatus === INVITE_STATUSES.SKIPPED ||
    rawStatus === INVITE_STATUSES.EXPIRED
  ) {
    return rawStatus;
  }

  if (row?.expires_at) {
    const expiresAt = new Date(row.expires_at);
    if (!Number.isNaN(expiresAt.getTime()) && expiresAt <= now) {
      return INVITE_STATUSES.EXPIRED;
    }
  }

  return rawStatus;
};

/**
 * Formats a raw assessment_invitations row into camelCase output without exposing token_hash.
 * @param {object|null} row
 * @returns {object|null}
 */
const formatInvitationRow = (row) => {
  if (!row) return null;

  return {
    id: row.invitation_code || String(row.id),
    numericId: row.id,
    invitationCode: row.invitation_code || null,
    assessmentId: row.assessment_id,
    assessmentCode: row.assessment_code || null,
    assessmentTitle: row.assessment_title || 'Technical Assessment',
    assessmentDescription: row.assessment_description || '',
    jobRole: row.job_role || '',
    difficulty: row.difficulty || 'Mid-level',
    duration: row.assessment_duration != null ? Number(row.assessment_duration) : 60,
    passingScore: row.passing_score != null ? Number(row.passing_score) : 70,
    totalPoints: row.total_points != null ? Number(row.total_points) : 0,
    questionCount: row.question_count != null ? Number(row.question_count) : 0,
    assessmentStatus: row.assessment_status || 'Draft',
    company: row.company_name || 'IntelliHire',
    candidateUserId: row.candidate_user_id || null,
    candidateId: row.candidate_id || null,
    candidateEmail: row.candidate_email,
    candidateName: row.candidate_name || row.candidate_user_name || '',
    invitedByUserId: row.invited_by_user_id || null,
    invitedByName: row.invited_by_name || null,
    submissionId: row.submission_id || null,
    submissionCode: row.submission_code || null,
    submissionStatus: row.submission_status || null,
    submissionAutoScore: row.submission_auto_score != null ? Number(row.submission_auto_score) : null,
    submissionFinalScore: row.submission_final_score != null ? Number(row.submission_final_score) : null,
    inviteMode: row.invite_mode || 'Optional',
    status: computeEffectiveStatus(row),
    rawStatus: row.status || INVITE_STATUSES.SENT,
    expiresAt: row.expires_at,
    sentAt: row.sent_at,
    openedAt: row.opened_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
};

/**
 * Generates the next sequential invitation code (e.g., INV-1001, INV-1002...).
 * @param {object} [executor=db]
 * @returns {Promise<string>}
 */
const generateNextInvitationCode = async (executor = db) => {
  try {
    const result = await executor.query(`
      SELECT invitation_code
      FROM assessment_invitations
      WHERE invitation_code ~ '^INV-[0-9]+$'
      ORDER BY LENGTH(invitation_code) DESC, invitation_code DESC
      LIMIT 1
    `);

    let nextNum = 1001;
    if (result.rows && result.rows.length > 0 && result.rows[0].invitation_code) {
      const match = result.rows[0].invitation_code.match(/^INV-(\d+)$/);
      if (match) {
        nextNum = parseInt(match[1], 10) + 1;
      }
    }

    return `INV-${nextNum}`;
  } catch (err) {
    return `INV-${Date.now().toString().slice(-4)}`;
  }
};

/**
 * Resolves optional user and candidate profile IDs for an invited email address.
 * @param {string} normalizedEmail
 * @param {string|null} candidateName
 * @param {object} [executor=db]
 * @returns {Promise<{ candidateUserId: number|null, candidateId: number|null, candidateName: string|null }>}
 */
const resolveCandidateContact = async (normalizedEmail, candidateName = null, executor = db) => {
  const providedName = typeof candidateName === 'string' && candidateName.trim() ? candidateName.trim() : null;

  const result = await executor.query(
    `
      SELECT
        u.id AS user_id,
        u.full_name,
        u.role,
        c.id AS candidate_id
      FROM users u
      LEFT JOIN candidates c ON c.user_id = u.id
      WHERE LOWER(u.email) = LOWER($1)
      LIMIT 1
    `,
    [normalizedEmail]
  );

  const matched = result.rows && result.rows[0] ? result.rows[0] : null;
  if (!matched || String(matched.role || '').toLowerCase() !== 'candidate') {
    return {
      candidateUserId: null,
      candidateId: null,
      candidateName: providedName,
    };
  }

  return {
    candidateUserId: matched.user_id || null,
    candidateId: matched.candidate_id || null,
    candidateName: providedName || matched.full_name || null,
  };
};

/**
 * Finds a single invitation by numeric ID or invitation_code (e.g., INV-1001).
 * @param {string|number} identifier
 * @param {object} [executor=db]
 * @returns {Promise<object|null>}
 */
const findInvitationByIdOrCode = async (identifier, executor = db) => {
  if (!identifier) return null;
  const strId = String(identifier).trim();
  const isNumeric = /^\d+$/.test(strId);

  const query = `
    ${INVITATION_SELECT_QUERY}
    WHERE ${isNumeric ? 'ai.id = $1 OR ai.invitation_code = $2' : 'ai.invitation_code = $1'}
    LIMIT 1
  `;

  const values = isNumeric ? [parseInt(strId, 10), strId] : [strId];
  const result = await executor.query(query, values);
  if (!result.rows || result.rows.length === 0) return null;
  return formatInvitationRow(result.rows[0]);
};

/**
 * Finds an invitation by assessment numeric ID and candidate email.
 * @param {number} assessmentNumericId
 * @param {string} email
 * @param {object} [executor=db]
 * @returns {Promise<object|null>}
 */
const findInvitationByAssessmentAndEmail = async (assessmentNumericId, email, executor = db) => {
  if (!assessmentNumericId || !email) return null;

  const query = `
    ${INVITATION_SELECT_QUERY}
    WHERE ai.assessment_id = $1
      AND LOWER(ai.candidate_email) = LOWER($2)
    LIMIT 1
  `;

  const result = await executor.query(query, [assessmentNumericId, String(email).trim().toLowerCase()]);
  if (!result.rows || result.rows.length === 0) return null;
  return formatInvitationRow(result.rows[0]);
};

/**
 * Finds an invitation using a raw query token by matching its SHA-256 hash.
 * @param {string} rawToken
 * @param {object} [executor=db]
 * @returns {Promise<object|null>}
 */
const findInvitationByToken = async (rawToken, executor = db) => {
  const tokenHash = hashInviteToken(rawToken);
  if (!tokenHash) return null;

  const query = `
    ${INVITATION_SELECT_QUERY}
    WHERE ai.token_hash = $1
    LIMIT 1
  `;

  const result = await executor.query(query, [tokenHash]);
  if (!result.rows || result.rows.length === 0) return null;
  return formatInvitationRow(result.rows[0]);
};

/**
 * Creates or refreshes an assessment invitation for a candidate email.
 * Enforces Draft assessment blocking and Completed re-invite blocking.
 * @param {object} payload
 * @param {object} [executor=db]
 * @returns {Promise<{ invitation: object, rawToken: string, isResend: boolean }>}
 */
const upsertAssessmentInvitation = async (
  {
    assessmentIdentifier,
    candidateEmail,
    candidateName = null,
    invitedByUserId = null,
    inviteMode = 'Optional',
    expiresAt = null,
    expiresInHours = 72,
  },
  executor = db
) => {
  const normalizedEmail = normalizeEmail(candidateEmail);
  const normalizedMode = normalizeInviteMode(inviteMode);

  const assessment = await findAssessmentByIdOrCode(assessmentIdentifier, executor);
  validateInvitationForSend(assessment, null);

  const existing = await findInvitationByAssessmentAndEmail(assessment.numericId, normalizedEmail, executor);
  validateInvitationForSend(assessment, existing);

  const { rawToken, tokenHash, expiresAt: resolvedExpiry } = createInviteToken({
    expiresAt,
    expiresInHours,
  });

  const resolvedContact = await resolveCandidateContact(normalizedEmail, candidateName, executor);
  const candidateUserId = resolvedContact.candidateUserId ?? existing?.candidateUserId ?? null;
  const candidateId = resolvedContact.candidateId ?? existing?.candidateId ?? null;
  const resolvedName = resolvedContact.candidateName ?? (existing?.candidateName || null);

  const nextStatus = normalizedMode === 'Skip' ? INVITE_STATUSES.SKIPPED : INVITE_STATUSES.SENT;
  const invitationCode = existing?.invitationCode || (await generateNextInvitationCode(executor));

  const query = `
    INSERT INTO assessment_invitations (
      invitation_code,
      assessment_id,
      candidate_user_id,
      candidate_id,
      invited_by_user_id,
      candidate_email,
      candidate_name,
      invite_mode,
      token_hash,
      status,
      expires_at,
      sent_at,
      created_at,
      updated_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW(), NOW()
    )
    ON CONFLICT (assessment_id, candidate_email) DO UPDATE SET
      candidate_user_id = COALESCE(EXCLUDED.candidate_user_id, assessment_invitations.candidate_user_id),
      candidate_id = COALESCE(EXCLUDED.candidate_id, assessment_invitations.candidate_id),
      invited_by_user_id = COALESCE(EXCLUDED.invited_by_user_id, assessment_invitations.invited_by_user_id),
      candidate_name = COALESCE(EXCLUDED.candidate_name, assessment_invitations.candidate_name),
      invite_mode = EXCLUDED.invite_mode,
      token_hash = EXCLUDED.token_hash,
      status = EXCLUDED.status,
      expires_at = EXCLUDED.expires_at,
      sent_at = NOW(),
      opened_at = NULL,
      started_at = NULL,
      updated_at = NOW()
    RETURNING id
  `;

  const values = [
    invitationCode,
    assessment.numericId,
    candidateUserId,
    candidateId,
    invitedByUserId,
    normalizedEmail,
    resolvedName,
    normalizedMode,
    tokenHash,
    nextStatus,
    resolvedExpiry,
  ];

  const result = await executor.query(query, values);
  const savedId = result.rows[0]?.id;
  const invitation = await findInvitationByIdOrCode(savedId, executor);

  return {
    invitation,
    rawToken,
    isResend: Boolean(existing),
  };
};

/**
 * Lists all invitations for a given assessment ID or code.
 * @param {string|number} assessmentIdentifier
 * @param {object} [executor=db]
 * @returns {Promise<object[]>}
 */
const findInvitationsByAssessment = async (assessmentIdentifier, executor = db) => {
  const assessment = await findAssessmentByIdOrCode(assessmentIdentifier, executor);
  if (!assessment) return [];

  const query = `
    ${INVITATION_SELECT_QUERY}
    WHERE ai.assessment_id = $1
    ORDER BY ai.updated_at DESC, ai.id DESC
  `;

  const result = await executor.query(query, [assessment.numericId]);
  return (result.rows || []).map(formatInvitationRow);
};

/**
 * Lists all non-skipped invitations assigned to a candidate by userId and/or email.
 * @param {{ userId?: number|null, email?: string|null }} criteria
 * @param {object} [executor=db]
 * @returns {Promise<object[]>}
 */
const findInvitationsForCandidate = async ({ userId = null, email = null } = {}, executor = db) => {
  const matchers = [];
  const values = [];
  let paramIndex = 1;

  if (userId != null) {
    matchers.push(`ai.candidate_user_id = $${paramIndex}`);
    values.push(userId);
    paramIndex += 1;
  }

  if (email && String(email).trim()) {
    matchers.push(`LOWER(ai.candidate_email) = LOWER($${paramIndex})`);
    values.push(String(email).trim().toLowerCase());
    paramIndex += 1;
  }

  if (matchers.length === 0) return [];

  const query = `
    ${INVITATION_SELECT_QUERY}
    WHERE (${matchers.join(' OR ')})
      AND LOWER(ai.status) <> 'skipped'
    ORDER BY ai.sent_at DESC, ai.id DESC
  `;

  const result = await executor.query(query, values);
  return (result.rows || []).map(formatInvitationRow);
};

/**
 * Backfills candidate_user_id and candidate_id onto email-only invitations once a candidate signs in.
 * @param {{ userId: number, email: string, candidateId?: number|null }} payload
 * @param {object} [executor=db]
 * @returns {Promise<number>} Count of linked rows
 */
const linkCandidateUserToInvitations = async ({ userId, email, candidateId = null }, executor = db) => {
  if (!userId || !email) return 0;

  const result = await executor.query(
    `
      UPDATE assessment_invitations
      SET
        candidate_user_id = $1,
        candidate_id = COALESCE(candidate_id, $2),
        updated_at = NOW()
      WHERE LOWER(candidate_email) = LOWER($3)
        AND candidate_user_id IS NULL
      RETURNING id
    `,
    [userId, candidateId, String(email).trim().toLowerCase()]
  );

  return result.rows ? result.rows.length : 0;
};

/**
 * Marks a Sent invitation as Opened (no-op if already Opened/Started/Completed).
 * @param {number} invitationNumericId
 * @param {object} [executor=db]
 * @returns {Promise<object|null>}
 */
const markInvitationOpened = async (invitationNumericId, executor = db) => {
  if (!invitationNumericId) return null;

  await executor.query(
    `
      UPDATE assessment_invitations
      SET
        status = CASE WHEN status = 'Sent' THEN 'Opened' ELSE status END,
        opened_at = COALESCE(opened_at, NOW()),
        updated_at = NOW()
      WHERE id = $1
        AND status IN ('Sent', 'Opened')
    `,
    [invitationNumericId]
  );

  return findInvitationByIdOrCode(invitationNumericId, executor);
};

/**
 * Marks a Sent or Opened invitation as Started.
 * @param {number} invitationNumericId
 * @param {object} [executor=db]
 * @returns {Promise<object|null>}
 */
const markInvitationStarted = async (invitationNumericId, executor = db) => {
  if (!invitationNumericId) return null;

  await executor.query(
    `
      UPDATE assessment_invitations
      SET
        status = 'Started',
        opened_at = COALESCE(opened_at, NOW()),
        started_at = COALESCE(started_at, NOW()),
        updated_at = NOW()
      WHERE id = $1
        AND status IN ('Sent', 'Opened', 'Started')
    `,
    [invitationNumericId]
  );

  return findInvitationByIdOrCode(invitationNumericId, executor);
};

/**
 * Marks an invitation Completed and links the submission record.
 * @param {number} invitationNumericId
 * @param {{ submissionId?: number|null, candidateUserId?: number|null, candidateId?: number|null }} [details]
 * @param {object} [executor=db]
 * @returns {Promise<object|null>}
 */
const markInvitationCompleted = async (
  invitationNumericId,
  { submissionId = null, candidateUserId = null, candidateId = null } = {},
  executor = db
) => {
  if (!invitationNumericId) return null;

  await executor.query(
    `
      UPDATE assessment_invitations
      SET
        status = 'Completed',
        opened_at = COALESCE(opened_at, NOW()),
        started_at = COALESCE(started_at, NOW()),
        completed_at = COALESCE(completed_at, NOW()),
        submission_id = COALESCE($2, submission_id),
        candidate_user_id = COALESCE($3, candidate_user_id),
        candidate_id = COALESCE($4, candidate_id),
        updated_at = NOW()
      WHERE id = $1
        AND LOWER(status) <> 'skipped'
    `,
    [invitationNumericId, submissionId, candidateUserId, candidateId]
  );

  return findInvitationByIdOrCode(invitationNumericId, executor);
};

/**
 * Marks any matching invitation row Completed when a candidate submits an assessment.
 * @param {{ assessmentId: number, candidateUserId: number, candidateEmail?: string|null, submissionId?: number|null, candidateId?: number|null }} payload
 * @param {object} [executor=db]
 * @returns {Promise<object|null>}
 */
const markInvitationCompletedForSubmission = async (
  { assessmentId, candidateUserId, candidateEmail = null, submissionId = null, candidateId = null },
  executor = db
) => {
  if (!assessmentId || !candidateUserId) return null;

  const normalizedEmail = candidateEmail ? String(candidateEmail).trim().toLowerCase() : null;

  const result = await executor.query(
    `
      UPDATE assessment_invitations
      SET
        status = 'Completed',
        opened_at = COALESCE(opened_at, NOW()),
        started_at = COALESCE(started_at, NOW()),
        completed_at = COALESCE(completed_at, NOW()),
        submission_id = COALESCE($4, submission_id),
        candidate_user_id = COALESCE($2, candidate_user_id),
        candidate_id = COALESCE($5, candidate_id),
        updated_at = NOW()
      WHERE assessment_id = $1
        AND (
          candidate_user_id = $2
          OR ($3::text IS NOT NULL AND LOWER(candidate_email) = $3)
        )
        AND LOWER(status) <> 'skipped'
      RETURNING id
    `,
    [assessmentId, candidateUserId, normalizedEmail, submissionId, candidateId]
  );

  if (!result.rows || result.rows.length === 0) return null;
  return findInvitationByIdOrCode(result.rows[0].id, executor);
};

module.exports = {
  computeEffectiveStatus,
  formatInvitationRow,
  generateNextInvitationCode,
  resolveCandidateContact,
  findInvitationByIdOrCode,
  findInvitationByAssessmentAndEmail,
  findInvitationByToken,
  upsertAssessmentInvitation,
  findInvitationsByAssessment,
  findInvitationsForCandidate,
  linkCandidateUserToInvitations,
  markInvitationOpened,
  markInvitationStarted,
  markInvitationCompleted,
  markInvitationCompletedForSubmission,
};
