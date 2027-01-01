/**
 * Helper utilities to build live KPI cards and recent activity items
 * for the Candidate Home Dashboard from real backend API responses.
 */

const EXCLUDED_INTERVIEW_STATUSES = new Set(['CANCELLED', 'CANCELED', 'REJECTED']);

const toArray = (value) => (Array.isArray(value) ? value : []);

const toTimestampMs = (dateInput) => {
  if (!dateInput) return 0;
  const ms = new Date(dateInput).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

const extractEntityList = (response, key) => {
  if (Array.isArray(response)) return response;
  if (response && Array.isArray(response[key])) return response[key];
  if (response?.data && Array.isArray(response.data[key])) return response.data[key];
  if (Array.isArray(response?.data)) return response.data;
  return [];
};

/**
 * Extracts a normalized CV list from `getCandidateCVs()` response shapes.
 * @param {object|Array|null} response
 * @returns {Array}
 */
export const extractCandidateCvsList = (response) => extractEntityList(response, 'cvs');

/**
 * Extracts a normalized applications list from `fetchApplications()` response shapes.
 * @param {object|Array|null} response
 * @returns {Array}
 */
export const extractCandidateApplicationsList = (response) =>
  extractEntityList(response, 'applications');

/**
 * Extracts a normalized interviews list from `fetchMyInterviews()` response shapes.
 * @param {object|Array|null} response
 * @returns {Array}
 */
export const extractCandidateInterviewsList = (response) =>
  extractEntityList(response, 'interviews');

/**
 * Formats an ISO timestamp or Date as a short relative label (e.g. "2 hours ago").
 * @param {string|Date|number|null} dateInput
 * @param {Date} [now=new Date()]
 * @returns {string}
 */
export const formatRelativeTime = (dateInput, now = new Date()) => {
  const ts = toTimestampMs(dateInput);
  if (!ts) return 'Recently';

  const diffSeconds = Math.floor((now.getTime() - ts) / 1000);
  if (diffSeconds < 0) {
    return new Date(ts).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  if (diffSeconds < 60) return 'Just now';

  const diffMins = Math.floor(diffSeconds / 60);
  if (diffMins < 60) return `${diffMins} min${diffMins === 1 ? '' : 's'} ago`;

  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours} hour${diffHours === 1 ? '' : 's'} ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays <= 7) return `${diffDays} day${diffDays === 1 ? '' : 's'} ago`;

  return new Date(ts).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const parseCvInsights = (rawInsights) => {
  if (!rawInsights) return null;
  if (typeof rawInsights !== 'string') return rawInsights;
  try {
    return JSON.parse(rawInsights);
  } catch {
    return null;
  }
};

/**
 * Resolves the candidate's active/latest CV readiness summary without inventing mock scores.
 * @param {Array} [cvs=[]]
 * @returns {{ hasCv: boolean, cvCount: number, activeCvName: string, atsScore: number|null, label: string, value: string }}
 */
export const resolveCvStatusSummary = (cvs = []) => {
  const list = toArray(cvs).filter(Boolean);
  if (list.length === 0) {
    return {
      hasCv: false,
      cvCount: 0,
      activeCvName: '',
      atsScore: null,
      label: 'CV Status',
      value: 'Not Uploaded',
    };
  }

  const activeCv = list.find((cv) => cv.is_active || cv.isActive) || list[0];
  const insights = parseCvInsights(activeCv?.insights);
  const rawScore =
    insights?.atsScore ?? insights?.overallScore ?? insights?.score ?? insights?.overall_score;
  const numericScore =
    rawScore !== null && rawScore !== undefined && Number.isFinite(Number(rawScore))
      ? Math.round(Number(rawScore))
      : null;

  return {
    hasCv: true,
    cvCount: list.length,
    activeCvName: activeCv?.cv_name || activeCv?.filename || 'CV Document.pdf',
    atsScore: numericScore,
    label: numericScore !== null ? 'CV Score' : 'CV Status',
    value: numericScore !== null ? `${numericScore}%` : 'Uploaded',
  };
};

/**
 * Builds the 4 live Candidate Home KPI cards (`0` / `Not Uploaded` for brand-new users).
 * @param {object} [params]
 * @param {Array} [params.applications=[]]
 * @param {Array} [params.interviews=[]]
 * @param {Array} [params.cvs=[]]
 * @param {Array} [params.pendingInvites=[]]
 * @returns {Array<{ key: string, label: string, value: string, variant: string, path: string }>}
 */
export const buildCandidateDashboardStats = ({
  applications = [],
  interviews = [],
  cvs = [],
  pendingInvites = [],
} = {}) => {
  const safeApplications = toArray(applications);
  const safeInterviews = toArray(interviews).filter((item) => {
    const status = String(item?.status || item?.allocationStatus || '').trim().toUpperCase();
    return !EXCLUDED_INTERVIEW_STATUSES.has(status);
  });
  const safePendingInvites = toArray(pendingInvites);
  const cvSummary = resolveCvStatusSummary(cvs);

  return [
    {
      key: 'applications',
      label: 'Applications Submitted',
      value: String(safeApplications.length),
      variant: 'gold',
      path: '/candidate/applications',
    },
    {
      key: 'interviews',
      label: 'Interviews Scheduled',
      value: String(safeInterviews.length),
      variant: 'blue',
      path: '/candidate/applications',
    },
    {
      key: 'cv',
      label: cvSummary.label,
      value: cvSummary.value,
      variant: 'gold',
      path: cvSummary.hasCv ? '/candidate/cv-insights' : '/candidate/cv-management',
    },
    {
      key: 'assessments',
      label: 'Pending Assessments',
      value: String(safePendingInvites.length),
      variant: 'green',
      path: '/candidate/assessments',
    },
  ];
};

/**
 * Builds a chronological Recent Activity feed from real candidate applications,
 * assessment invitations, scheduled interviews, and uploaded CVs (`[]` when brand new).
 * @param {object} [params]
 * @param {Array} [params.applications=[]]
 * @param {Array} [params.invitations=[]]
 * @param {Array} [params.interviews=[]]
 * @param {Array} [params.cvs=[]]
 * @param {number} [params.limit=6]
 * @param {Date} [params.now=new Date()]
 * @returns {Array<{ id: string, type: string, title: string, time: string, variant: string, path: string }>}
 */
export const buildCandidateRecentActivities = ({
  applications = [],
  invitations = [],
  interviews = [],
  cvs = [],
  limit = 6,
  now = new Date(),
} = {}) => {
  if (!Number.isFinite(limit) || limit <= 0) return [];
  const entries = [];

  toArray(applications).forEach((app, idx) => {
    if (!app) return;
    const timestamp = app.appliedAt || app.applied_at || app.createdAt || app.created_at;
    const roleTitle = app.title || app.jobTitle || app.vacancyTitle || 'Job Vacancy';
    const companySuffix = app.company ? ` @ ${app.company}` : '';
    entries.push({
      id: `app-${app.id || idx}`,
      type: 'application',
      title: `Applied to ${roleTitle}${companySuffix}`,
      timestampMs: toTimestampMs(timestamp),
      time: formatRelativeTime(timestamp, now),
      variant: 'gold',
      path: app.id ? `/candidate/applications/${app.id}` : '/candidate/applications',
    });
  });

  toArray(invitations).forEach((inv, idx) => {
    if (!inv || inv.status === 'Skipped') return;
    const isCompleted = inv.status === 'Completed';
    const timestamp = isCompleted
      ? inv.completedAt || inv.updatedAt || inv.sentAt
      : inv.sentAt || inv.createdAt;
    const code = inv.assessmentCode || (inv.assessmentId != null ? String(inv.assessmentId) : '');
    const titleText = inv.assessmentTitle || 'Technical Assessment';
    const companySuffix = inv.company ? ` (${inv.company})` : '';

    entries.push({
      id: `inv-${inv.id || code || idx}`,
      type: 'assessment',
      title: isCompleted
        ? `Completed assessment: ${titleText}${companySuffix}`
        : `Assessment invitation: ${titleText}${companySuffix}`,
      timestampMs: toTimestampMs(timestamp),
      time: formatRelativeTime(timestamp, now),
      variant: isCompleted ? 'green' : 'blue',
      path: !isCompleted && code && inv.status !== 'Expired' ? `/a/${code}` : '/candidate/assessments',
    });
  });

  toArray(interviews).forEach((iv, idx) => {
    if (!iv) return;
    const status = String(iv.status || '').trim().toUpperCase();
    if (EXCLUDED_INTERVIEW_STATUSES.has(status)) return;

    const timestamp = iv.interviewDate || iv.createdAt || iv.scheduledAt;
    const role = iv.jobPosition || iv.jobTitle || 'Interview';
    const slotText = [iv.displayDate || iv.interviewDate, iv.startTime].filter(Boolean).join(' • ');

    entries.push({
      id: `iv-${iv.allocationId || iv.slotId || idx}`,
      type: 'interview',
      title: slotText
        ? `Interview scheduled for ${role} (${slotText})`
        : `Interview scheduled for ${role}`,
      timestampMs: toTimestampMs(timestamp),
      time: formatRelativeTime(timestamp, now),
      variant: 'blue',
      path: '/candidate/applications',
    });
  });

  toArray(cvs).forEach((cv, idx) => {
    if (!cv) return;
    const timestamp = cv.created_at || cv.createdAt;
    const filename = cv.cv_name || cv.filename || 'Resume.pdf';
    entries.push({
      id: `cv-${cv.id || idx}`,
      type: 'cv',
      title: `Uploaded CV: ${filename}`,
      timestampMs: toTimestampMs(timestamp),
      time: formatRelativeTime(timestamp, now),
      variant: 'green',
      path: '/candidate/cv-management',
    });
  });

  return entries
    .sort((a, b) => b.timestampMs - a.timestampMs)
    .slice(0, limit)
    .map(({ timestampMs, ...rest }) => rest);
};
