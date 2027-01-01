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

/**
 * Formats an optional ISO date string into a short readable date (e.g., "Nov 1, 2026").
 * @param {string|Date|null} value
 * @returns {string|null}
 */
const formatShortDate = (value) => {
  if (!value) return null;
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

/**
 * Builds candidate score text from either a submission record or a completed invitation.
 * @param {object|null} sub
 * @param {object|null} inv
 * @returns {string}
 */
const resolveScoreText = (sub, inv) => {
  const finalScore = sub?.finalScore ?? inv?.submissionFinalScore;
  if (finalScore != null) return `${finalScore}%`;
  return null;
};

/**
 * Merges live candidate invitations, submissions, and assessment metadata
 * into deduplicated assessment cards for CandidateAssessmentsListPage.
 * By default (`includePublic = false`), only assessments the candidate was
 * invited to or already submitted are included.
 * @param {object} [params]
 * @param {Array} [params.assessments=[]]
 * @param {Array} [params.submissions=[]]
 * @param {Array} [params.invitations=[]]
 * @param {string|number|null} [params.userId=null]
 * @param {boolean} [params.includePublic=false]
 * @returns {Array}
 */
export const mergeCandidateAssessments = ({
  assessments = [],
  submissions = [],
  invitations = [],
  userId = null,
  includePublic = false,
} = {}) => {
  const submissionMap = new Map();
  submissions.forEach((sub) => {
    if (sub?.assessmentCode) submissionMap.set(String(sub.assessmentCode).toLowerCase(), sub);
    if (sub?.assessmentId != null) submissionMap.set(`id:${sub.assessmentId}`, sub);
  });

  const allAssessByCode = new Map();
  const allAssessById = new Map();
  assessments.forEach((item) => {
    if (!item) return;
    const code = item.assessmentCode || item.id;
    if (code != null) allAssessByCode.set(String(code).toLowerCase(), item);
    if (item.numericId != null) allAssessById.set(`id:${item.numericId}`, item);
  });

  const publishedAssessments = assessments.filter((item) => {
    const st = String(item?.status || '').toLowerCase();
    return st === 'active' || st === 'published';
  });

  const entries = [];
  const seenCodes = new Set();
  const seenIds = new Set();

  const registerSeen = (rawCode, numericId) => {
    const codeKey =
      rawCode != null && String(rawCode).trim() !== '' ? String(rawCode).toLowerCase() : null;
    const numKey = numericId != null ? `id:${numericId}` : null;

    if ((codeKey && seenCodes.has(codeKey)) || (numKey && seenIds.has(numKey))) {
      return { seen: true, codeKey, numKey };
    }
    if (codeKey) seenCodes.add(codeKey);
    if (numKey) seenIds.add(numKey);
    return { seen: false, codeKey, numKey };
  };

  const lookupLiveAssessment = (codeKey, numKey) =>
    (codeKey && allAssessByCode.get(codeKey)) || (numKey && allAssessById.get(numKey)) || null;

  // 1. Prioritize direct candidate invitations (excluding Skipped)
  invitations.forEach((inv) => {
    if (!inv || inv.status === 'Skipped') return;
    const rawCode = inv.assessmentCode || (inv.assessmentId != null ? String(inv.assessmentId) : null);
    const { seen, codeKey, numKey } = registerSeen(rawCode, inv.assessmentId);
    if (seen) return;

    entries.push({ inv, sub: null, liveAssess: lookupLiveAssessment(codeKey, numKey) });
  });

  // 2. Include candidate submissions even when no invitation record exists
  submissions.forEach((sub) => {
    if (!sub) return;
    const rawCode = sub.assessmentCode || (sub.assessmentId != null ? String(sub.assessmentId) : null);
    const { seen, codeKey, numKey } = registerSeen(rawCode, sub.assessmentId);
    if (seen) return;

    entries.push({ inv: null, sub, liveAssess: lookupLiveAssessment(codeKey, numKey) });
  });

  // 3. Optionally include remaining uninvited published assessments
  if (includePublic) {
    publishedAssessments.forEach((item) => {
      const rawCode = item.assessmentCode || item.id;
      const { seen } = registerSeen(rawCode, item.numericId);
      if (seen) return;

      entries.push({ inv: null, sub: null, liveAssess: item });
    });
  }

  return entries.map(({ inv, sub, liveAssess }) => {
    const id =
      liveAssess?.assessmentCode ||
      inv?.assessmentCode ||
      sub?.assessmentCode ||
      liveAssess?.id ||
      inv?.assessmentId ||
      sub?.assessmentId;
    const numericId = liveAssess?.numericId ?? inv?.assessmentId ?? sub?.assessmentId ?? null;
    const codeKey = id != null ? String(id).toLowerCase() : null;
    const numKey = numericId != null ? `id:${numericId}` : null;

    const matchedSub =
      sub ||
      (codeKey && submissionMap.get(codeKey)) ||
      (numKey && submissionMap.get(numKey)) ||
      null;

    const hasDraft = Boolean(loadAssessmentDraft(buildAssessmentDraftKey({ userId, assessmentId: id })));
    const inviteStatus = inv?.status || null;
    const isCompleted = Boolean(matchedSub || inviteStatus === 'Completed');
    const isExpired = !isCompleted && inviteStatus === 'Expired';

    let status = liveAssess?.candidateStatus || 'Pending';
    let scoreAchieved = null;

    if (isCompleted) {
      status = 'Completed';
      scoreAchieved = resolveScoreText(matchedSub, inv);
    } else if (isExpired) {
      status = 'Expired';
    } else if (inviteStatus === 'Started' || hasDraft) {
      status = 'In Progress';
    }

    const fallbackDueDate = liveAssess?.createdAt
      ? formatShortDate(new Date(liveAssess.createdAt).getTime() + 7 * 24 * 60 * 60 * 1000)
      : 'Flexible';
    const dueDate = formatShortDate(inv?.expiresAt) || fallbackDueDate || 'Flexible';

    return {
      id,
      numericId,
      title:
        liveAssess?.title ||
        liveAssess?.name ||
        inv?.assessmentTitle ||
        matchedSub?.assessmentTitle ||
        'Technical Assessment',
      jobRole:
        liveAssess?.jobRole ||
        liveAssess?.role ||
        liveAssess?.vacancy ||
        inv?.jobRole ||
        matchedSub?.jobRole ||
        'Software Engineering',
      company: liveAssess?.company || inv?.company || matchedSub?.company || 'IntelliHire Partner',
      dueDate,
      duration: `${liveAssess?.duration || inv?.duration || 60} mins`,
      questionsCount:
        liveAssess?.questionsCount ||
        inv?.questionCount ||
        (Array.isArray(liveAssess?.questions) ? liveAssess.questions.length : 0),
      passingScore: `${liveAssess?.passingScore || liveAssess?.passing || inv?.passingScore || 70}%`,
      status,
      isExpired,
      isInvited: Boolean(inv),
      invitationStatus: inviteStatus,
      invitationId: inv?.id || null,
      invitedDate: inv?.sentAt ? formatShortDate(inv.sentAt) : null,
      completedDate: isCompleted ? formatShortDate(matchedSub?.submittedAt || inv?.completedAt) : null,
      scoreAchieved,
      submissionId: matchedSub?.id || inv?.submissionCode || null,
      mode: inv?.inviteMode || 'Required',
      description:
        liveAssess?.description ||
        inv?.assessmentDescription ||
        'Complete this technical assessment to demonstrate your domain skills for this job application.',
    };
  });
};

/**
 * Checks whether a card subtitle (jobRole) already duplicates text inside the assessment title.
 * @param {string} title
 * @param {string} jobRole
 * @returns {boolean}
 */
export const isRoleRedundantInTitle = (title, jobRole) => {
  const cleanTitle = String(title || '').trim().toLowerCase();
  const cleanRole = String(jobRole || '').trim().toLowerCase();
  if (!cleanTitle || !cleanRole) return false;
  return cleanTitle.includes(cleanRole) || cleanRole.includes(cleanTitle);
};

/**
 * Computes item counts per status filter tab including Expired invitations.
 * @param {Array} [items=[]]
 * @returns {{ All: number, Pending: number, 'In Progress': number, Completed: number, Expired: number }}
 */
export const getStatusFilterCounts = (items = []) => {
  const counts = {
    All: items.length,
    Pending: 0,
    'In Progress': 0,
    Completed: 0,
    Expired: 0,
  };

  items.forEach((item) => {
    const st = item?.status;
    if (st && Object.prototype.hasOwnProperty.call(counts, st)) {
      counts[st] += 1;
    }
  });

  return counts;
};

/**
 * Matches a candidate's live invitation to an application detail record by company or role.
 * @param {Array} [invitations=[]]
 * @param {object|null} [application=null]
 * @returns {object|null}
 */
export const matchInvitationForApplication = (invitations = [], application = null) => {
  if (!Array.isArray(invitations) || invitations.length === 0 || !application) return null;

  const appCompany = String(application.company || '').trim().toLowerCase();
  const appTitle = String(application.title || '').trim().toLowerCase();

  return (
    invitations.find((inv) => {
      if (!inv || inv.status === 'Skipped') return false;
      const invCompany = String(inv.company || '').trim().toLowerCase();
      const invRole = String(inv.jobRole || '').trim().toLowerCase();
      const companyMatch = Boolean(appCompany && invCompany && invCompany === appCompany);
      const roleMatch = Boolean(
        appTitle && invRole && (invRole.includes(appTitle) || appTitle.includes(invRole))
      );
      return companyMatch || roleMatch;
    }) || null
  );
};

const PENDING_INVITE_STATUSES = new Set(['Sent', 'Opened', 'Started']);

/**
 * Returns active pending invitations (Sent, Opened, or Started), sorted newest-first.
 * @param {Array} [invitations=[]]
 * @returns {Array}
 */
export const filterPendingAssessmentInvites = (invitations = []) => {
  if (!Array.isArray(invitations)) return [];
  return [...invitations]
    .filter((inv) => inv && PENDING_INVITE_STATUSES.has(inv.status))
    .sort((a, b) => new Date(b.sentAt || b.createdAt || 0) - new Date(a.sentAt || a.createdAt || 0));
};

/**
 * Maps assessment invitations into notification items for the TopBar bell dropdown and Notifications page.
 * @param {Array} [invitations=[]]
 * @returns {Array}
 */
export const buildAssessmentNotifications = (invitations = []) => {
  if (!Array.isArray(invitations)) return [];

  return invitations
    .filter((inv) => inv && inv.status !== 'Skipped')
    .sort((a, b) => new Date(b.sentAt || b.createdAt || 0) - new Date(a.sentAt || a.createdAt || 0))
    .map((inv) => {
      const status = inv.status || 'Sent';
      const isPending = PENDING_INVITE_STATUSES.has(status);
      const code = inv.assessmentCode || (inv.assessmentId != null ? String(inv.assessmentId) : '');
      const dueText = formatShortDate(inv.expiresAt);
      const sentText = formatShortDate(inv.sentAt || inv.createdAt);
      const completedText = formatShortDate(inv.completedAt);

      let message = 'Assessment invitation sent to your email and candidate portal.';
      let actionLabel = 'Start Assessment';
      if (status === 'Opened') {
        message = 'You opened this invitation — start whenever you are ready.';
      } else if (status === 'Started') {
        message = 'Assessment in progress — continue and submit before the deadline.';
        actionLabel = 'Continue Assessment';
      } else if (status === 'Completed') {
        message = 'Completed and submitted for recruiter evaluation.';
        actionLabel = 'View Assessments';
      } else if (status === 'Expired') {
        message = 'This invitation link has expired — ask the recruiter to resend.';
        actionLabel = 'Expired';
      }

      return {
        id: inv.id || String(inv.numericId || code),
        assessmentCode: code,
        title: inv.assessmentTitle || 'Technical Assessment',
        company: inv.company || 'IntelliHire',
        jobRole: inv.jobRole || 'Software Engineering',
        mode: inv.inviteMode || 'Optional',
        duration: inv.duration || 60,
        status,
        isPending,
        isUnread: isPending,
        dueText,
        sentText,
        completedText,
        message,
        actionLabel,
        targetPath: isPending && code ? `/a/${code}` : '/candidate/assessments',
      };
    });
};
