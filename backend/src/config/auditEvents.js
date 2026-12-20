const crypto = require('crypto');

/**
 * Canonical Audit Log Modules across the IntelliHire platform.
 */
const AUDIT_MODULES = Object.freeze({
  AUTH_SERVICE: 'AUTH_SERVICE',
  USER_MANAGEMENT: 'USER_MANAGEMENT',
  RECRUITER_VERIFICATION: 'RECRUITER_VERIFICATION',
  VACANCY_SERVICE: 'VACANCY_SERVICE',
  PAYMENT_SERVICE: 'PAYMENT_SERVICE',
  ASSESSMENT_SERVICE: 'ASSESSMENT_SERVICE',
  INTERVIEW_SERVICE: 'INTERVIEW_SERVICE',
  MOCK_INTERVIEW_SERVICE: 'MOCK_INTERVIEW_SERVICE',
  CV_SERVICE: 'CV_SERVICE',
  COMMUNITY_MOD: 'COMMUNITY_MOD',
  SYSTEM_ADMIN: 'SYSTEM_ADMIN',
  DB_ADMIN: 'DB_ADMIN',
  REPORTS_SVC: 'REPORTS_SVC',
});

const AUDIT_STATUSES = Object.freeze(['success', 'failure', 'warning', 'pending']);
const AUDIT_SEVERITIES = Object.freeze(['info', 'low', 'medium', 'high', 'critical']);
const AUDIT_ACTOR_ROLES = Object.freeze([
  'admin',
  'recruiter',
  'candidate',
  'panel',
  'system',
  'anonymous',
]);

const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'newpassword',
  'oldpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'verificationtoken',
  'jwt',
  'secret',
  'apikey',
  'api_key',
  'authorization',
  'cookie',
]);

/**
 * Canonical Audit Event Catalog defining standard event types, human labels,
 * module origins, default severity/status, and target entity types.
 */
const AUDIT_EVENT_CATALOG = Object.freeze({
  // Authentication & Access Control
  AUTH_LOGIN_SUCCESS: {
    eventType: 'AUTH_LOGIN_SUCCESS',
    actionType: 'Login Attempt',
    module: AUDIT_MODULES.AUTH_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'user',
  },
  AUTH_LOGIN_FAILED: {
    eventType: 'AUTH_LOGIN_FAILED',
    actionType: 'Login Attempt',
    module: AUDIT_MODULES.AUTH_SERVICE,
    defaultSeverity: 'medium',
    defaultStatus: 'failure',
    targetType: 'user',
  },
  AUTH_ACCOUNT_CREATED: {
    eventType: 'AUTH_ACCOUNT_CREATED',
    actionType: 'Account Created',
    module: AUDIT_MODULES.AUTH_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'user',
  },
  AUTH_PASSWORD_RESET_REQUESTED: {
    eventType: 'AUTH_PASSWORD_RESET_REQUESTED',
    actionType: 'Password Reset Requested',
    module: AUDIT_MODULES.AUTH_SERVICE,
    defaultSeverity: 'low',
    defaultStatus: 'success',
    targetType: 'user',
  },
  AUTH_PASSWORD_RESET_COMPLETED: {
    eventType: 'AUTH_PASSWORD_RESET_COMPLETED',
    actionType: 'Password Reset Completed',
    module: AUDIT_MODULES.AUTH_SERVICE,
    defaultSeverity: 'medium',
    defaultStatus: 'success',
    targetType: 'user',
  },
  AUTH_UNAUTHORIZED_ACCESS: {
    eventType: 'AUTH_UNAUTHORIZED_ACCESS',
    actionType: 'Unauthorized Access',
    module: AUDIT_MODULES.AUTH_SERVICE,
    defaultSeverity: 'high',
    defaultStatus: 'failure',
    targetType: 'route',
  },
  PRIVILEGE_ESCALATION_ATTEMPT: {
    eventType: 'PRIVILEGE_ESCALATION_ATTEMPT',
    actionType: 'Privilege Escalation',
    module: AUDIT_MODULES.AUTH_SERVICE,
    defaultSeverity: 'critical',
    defaultStatus: 'failure',
    targetType: 'permission',
  },

  // User & Recruiter Administration
  USER_PROFILE_UPDATED: {
    eventType: 'USER_PROFILE_UPDATED',
    actionType: 'Update User Profile',
    module: AUDIT_MODULES.USER_MANAGEMENT,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'user',
  },
  USER_STATUS_UPDATED: {
    eventType: 'USER_STATUS_UPDATED',
    actionType: 'Update User Status',
    module: AUDIT_MODULES.USER_MANAGEMENT,
    defaultSeverity: 'medium',
    defaultStatus: 'success',
    targetType: 'user',
  },
  RECRUITER_APPROVAL_UPDATED: {
    eventType: 'RECRUITER_APPROVAL_UPDATED',
    actionType: 'Recruiter Verification',
    module: AUDIT_MODULES.RECRUITER_VERIFICATION,
    defaultSeverity: 'medium',
    defaultStatus: 'success',
    targetType: 'recruiter',
  },

  // Vacancies & Payments
  VACANCY_CREATED: {
    eventType: 'VACANCY_CREATED',
    actionType: 'Vacancy Created',
    module: AUDIT_MODULES.VACANCY_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'vacancy',
  },
  VACANCY_STATUS_UPDATED: {
    eventType: 'VACANCY_STATUS_UPDATED',
    actionType: 'Vacancy Status Updated',
    module: AUDIT_MODULES.VACANCY_SERVICE,
    defaultSeverity: 'low',
    defaultStatus: 'success',
    targetType: 'vacancy',
  },
  PAYMENT_SUBMITTED: {
    eventType: 'PAYMENT_SUBMITTED',
    actionType: 'Payment Submitted',
    module: AUDIT_MODULES.PAYMENT_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'pending',
    targetType: 'payment',
  },
  PAYMENT_REVIEWED: {
    eventType: 'PAYMENT_REVIEWED',
    actionType: 'Payment Reviewed',
    module: AUDIT_MODULES.PAYMENT_SERVICE,
    defaultSeverity: 'medium',
    defaultStatus: 'success',
    targetType: 'payment',
  },

  // Assessments & Interviews
  ASSESSMENT_CREATED: {
    eventType: 'ASSESSMENT_CREATED',
    actionType: 'Assessment Created',
    module: AUDIT_MODULES.ASSESSMENT_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'assessment',
  },
  ASSESSMENT_SUBMITTED: {
    eventType: 'ASSESSMENT_SUBMITTED',
    actionType: 'Assessment Submitted',
    module: AUDIT_MODULES.ASSESSMENT_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'assessment_submission',
  },
  INTERVIEW_SLOT_CREATED: {
    eventType: 'INTERVIEW_SLOT_CREATED',
    actionType: 'Interview Slot Created',
    module: AUDIT_MODULES.INTERVIEW_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'interview_slot',
  },
  INTERVIEW_ALLOCATED: {
    eventType: 'INTERVIEW_ALLOCATED',
    actionType: 'Candidate Interview Allocated',
    module: AUDIT_MODULES.INTERVIEW_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'interview_allocation',
  },
  INTERVIEW_RESCHEDULED: {
    eventType: 'INTERVIEW_RESCHEDULED',
    actionType: 'Interview Rescheduled',
    module: AUDIT_MODULES.INTERVIEW_SERVICE,
    defaultSeverity: 'low',
    defaultStatus: 'success',
    targetType: 'interview_slot',
  },

  // Mock Interviews & CV
  MOCK_INTERVIEW_SESSION_STARTED: {
    eventType: 'MOCK_INTERVIEW_SESSION_STARTED',
    actionType: 'Mock Interview Started',
    module: AUDIT_MODULES.MOCK_INTERVIEW_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'mock_interview_session',
  },
  MOCK_INTERVIEW_RESPONSE_SAVED: {
    eventType: 'MOCK_INTERVIEW_RESPONSE_SAVED',
    actionType: 'Mock Interview Response Saved',
    module: AUDIT_MODULES.MOCK_INTERVIEW_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'mock_interview_response',
  },
  MOCK_INTERVIEW_RESPONSE_SUBMITTED: {
    eventType: 'MOCK_INTERVIEW_RESPONSE_SUBMITTED',
    actionType: 'Mock Interview Response Submitted',
    module: AUDIT_MODULES.MOCK_INTERVIEW_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'mock_interview_response',
  },
  MOCK_INTERVIEW_AUDIO_UPLOADED: {
    eventType: 'MOCK_INTERVIEW_AUDIO_UPLOADED',
    actionType: 'Mock Interview Audio Uploaded',
    module: AUDIT_MODULES.MOCK_INTERVIEW_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'mock_interview_response',
  },
  MOCK_INTERVIEW_AUDIO_DELETED: {
    eventType: 'MOCK_INTERVIEW_AUDIO_DELETED',
    actionType: 'Mock Interview Audio Deleted',
    module: AUDIT_MODULES.MOCK_INTERVIEW_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'mock_interview_response',
  },
  MOCK_INTERVIEW_SESSION_COMPLETED: {
    eventType: 'MOCK_INTERVIEW_SESSION_COMPLETED',
    actionType: 'Mock Interview Completed',
    module: AUDIT_MODULES.MOCK_INTERVIEW_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'mock_interview_session',
  },
  MOCK_INTERVIEW_SESSION_ABANDONED: {
    eventType: 'MOCK_INTERVIEW_SESSION_ABANDONED',
    actionType: 'Mock Interview Ended Early',
    module: AUDIT_MODULES.MOCK_INTERVIEW_SERVICE,
    defaultSeverity: 'low',
    defaultStatus: 'warning',
    targetType: 'mock_interview_session',
  },
  MOCK_INTERVIEW_JD_ANALYZED: {
    eventType: 'MOCK_INTERVIEW_JD_ANALYZED',
    actionType: 'Job Description Analyzed',
    module: AUDIT_MODULES.MOCK_INTERVIEW_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'mock_interview_jd',
  },
  CV_UPLOADED: {
    eventType: 'CV_UPLOADED',
    actionType: 'CV Uploaded',
    module: AUDIT_MODULES.CV_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'cv',
  },
  CV_INSIGHTS_GENERATED: {
    eventType: 'CV_INSIGHTS_GENERATED',
    actionType: 'CV Insights Generated',
    module: AUDIT_MODULES.CV_SERVICE,
    defaultSeverity: 'info',
    defaultStatus: 'success',
    targetType: 'cv',
  },

  // Moderation & System Operations
  COMMUNITY_CONTENT_MODERATED: {
    eventType: 'COMMUNITY_CONTENT_MODERATED',
    actionType: 'Content Moderated',
    module: AUDIT_MODULES.COMMUNITY_MOD,
    defaultSeverity: 'medium',
    defaultStatus: 'success',
    targetType: 'community_post',
  },
  USER_WARNING_ISSUED: {
    eventType: 'USER_WARNING_ISSUED',
    actionType: 'User Warned',
    module: AUDIT_MODULES.COMMUNITY_MOD,
    defaultSeverity: 'medium',
    defaultStatus: 'warning',
    targetType: 'user',
  },
  AUDIT_LOG_EXPORTED: {
    eventType: 'AUDIT_LOG_EXPORTED',
    actionType: 'Export Report',
    module: AUDIT_MODULES.REPORTS_SVC,
    defaultSeverity: 'low',
    defaultStatus: 'success',
    targetType: 'audit_log',
  },
  CONFIG_CHANGED: {
    eventType: 'CONFIG_CHANGED',
    actionType: 'Config Change',
    module: AUDIT_MODULES.SYSTEM_ADMIN,
    defaultSeverity: 'high',
    defaultStatus: 'success',
    targetType: 'system_config',
  },
});

const generateAuditEventId = () =>
  `AUD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

/**
 * Recursively redacts sensitive fields (passwords, tokens, secrets) from audit payloads.
 */
const sanitizeAuditPayload = (value, depth = 0) => {
  if (depth > 5 || value === undefined || value === null) return value ?? null;
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeAuditPayload(item, depth + 1));
  }
  if (typeof value === 'object') {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      const normalizedKey = String(key).toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (REDACTED_KEYS.has(normalizedKey)) {
        clean[key] = '[REDACTED]';
      } else {
        clean[key] = sanitizeAuditPayload(val, depth + 1);
      }
    }
    return clean;
  }
  if (typeof value === 'string' && value.length > 2000) {
    return `${value.slice(0, 2000)}...`;
  }
  return value;
};

/**
 * Extracts actor and network/request metadata from an Express request object.
 */
const extractRequestContext = (req = null) => {
  if (!req || typeof req !== 'object') {
    return {
      actor: null,
      ipAddress: null,
      userAgent: null,
      requestMethod: null,
      requestPath: null,
      correlationId: null,
    };
  }

  const headers = req.headers || {};
  const forwarded = headers['x-forwarded-for'];
  const ipAddress =
    (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) ||
    req.ip ||
    req.socket?.remoteAddress ||
    null;

  const actor = req.user
    ? {
        userId: req.user.id ?? null,
        name: req.user.fullName || req.user.name || req.user.email || 'Authenticated User',
        email: req.user.email || null,
        role: req.user.role || 'candidate',
      }
    : null;

  return {
    actor,
    ipAddress,
    userAgent: typeof headers['user-agent'] === 'string' ? headers['user-agent'].slice(0, 500) : null,
    requestMethod: req.method || null,
    requestPath: req.originalUrl || req.url || null,
    correlationId:
      (typeof headers['x-correlation-id'] === 'string' && headers['x-correlation-id'].trim()) ||
      (typeof headers['x-request-id'] === 'string' && headers['x-request-id'].trim()) ||
      null,
  };
};

const normalizeActor = (actorInput = {}, reqContext = {}) => {
  const source = actorInput || reqContext.actor || {};
  const rawRole = String(source.role || (source.userId ? 'candidate' : 'system')).toLowerCase();
  const role = AUDIT_ACTOR_ROLES.includes(rawRole) ? rawRole : 'system';

  return {
    userId: source.userId !== undefined && source.userId !== null ? Number(source.userId) : null,
    name:
      typeof source.name === 'string' && source.name.trim()
        ? source.name.trim()
        : typeof source.fullName === 'string' && source.fullName.trim()
          ? source.fullName.trim()
          : role === 'anonymous'
            ? 'Unknown User'
            : 'System',
    email: typeof source.email === 'string' && source.email.trim() ? source.email.trim().toLowerCase() : null,
    role,
  };
};

const normalizeTarget = (targetInput = {}, catalogEntry = null) => ({
  type:
    (typeof targetInput?.type === 'string' && targetInput.type.trim()) ||
    catalogEntry?.targetType ||
    null,
  id:
    targetInput?.id !== undefined && targetInput?.id !== null && String(targetInput.id).trim() !== ''
      ? String(targetInput.id).trim()
      : null,
  label:
    typeof targetInput?.label === 'string' && targetInput.label.trim()
      ? targetInput.label.trim().slice(0, 250)
      : null,
});

/**
 * Builds a canonical, sanitized Audit Event object ready for persistence or streaming.
 * @param {object} input
 * @returns {object}
 */
const buildAuditEvent = (input = {}) => {
  const catalogEntry = input.eventType ? AUDIT_EVENT_CATALOG[input.eventType] || null : null;
  const reqContext = extractRequestContext(input.req);

  const eventType = String(input.eventType || catalogEntry?.eventType || 'SYSTEM_EVENT')
    .trim()
    .toUpperCase();
  const actionType =
    (typeof input.actionType === 'string' && input.actionType.trim()) ||
    catalogEntry?.actionType ||
    eventType.replace(/_/g, ' ');
  const module =
    (typeof input.module === 'string' && input.module.trim().toUpperCase()) ||
    catalogEntry?.module ||
    AUDIT_MODULES.SYSTEM_ADMIN;

  const rawStatus = String(input.status || catalogEntry?.defaultStatus || 'success').toLowerCase();
  const status = AUDIT_STATUSES.includes(rawStatus) ? rawStatus : 'success';

  const rawSeverity = String(input.severity || catalogEntry?.defaultSeverity || 'info').toLowerCase();
  const severity = AUDIT_SEVERITIES.includes(rawSeverity) ? rawSeverity : 'info';

  const actor = normalizeActor(input.actor, reqContext);
  const target = normalizeTarget(input.target, catalogEntry);

  const changes =
    input.changes && typeof input.changes === 'object'
      ? sanitizeAuditPayload({
          before: input.changes.before ?? null,
          after: input.changes.after ?? null,
          fields: Array.isArray(input.changes.fields) ? input.changes.fields : undefined,
        })
      : {};

  const metadata =
    input.metadata && typeof input.metadata === 'object'
      ? sanitizeAuditPayload(input.metadata)
      : {};

  return {
    eventId: (typeof input.eventId === 'string' && input.eventId.trim()) || generateAuditEventId(),
    eventType,
    actionType,
    module,
    severity,
    status,
    actor,
    target,
    request: {
      ipAddress: input.ipAddress ?? reqContext.ipAddress ?? null,
      userAgent: input.userAgent ?? reqContext.userAgent ?? null,
      method: input.requestMethod ?? reqContext.requestMethod ?? null,
      path: input.requestPath ?? reqContext.requestPath ?? null,
      correlationId: input.correlationId ?? reqContext.correlationId ?? null,
    },
    description:
      typeof input.description === 'string' && input.description.trim()
        ? input.description.trim().slice(0, 1000)
        : null,
    changes,
    metadata,
    occurredAt: input.occurredAt ? new Date(input.occurredAt).toISOString() : new Date().toISOString(),
  };
};

/**
 * Validates that an audit event conforms to the required event structure.
 * @param {object} event
 * @returns {{ valid: boolean, errors: string[] }}
 */
const validateAuditEvent = (event = {}) => {
  const errors = [];
  if (!event || typeof event !== 'object') {
    return { valid: false, errors: ['Audit event must be an object.'] };
  }
  if (!event.eventType || typeof event.eventType !== 'string') {
    errors.push('eventType is required.');
  }
  if (!event.actionType || typeof event.actionType !== 'string') {
    errors.push('actionType is required.');
  }
  if (!event.module || typeof event.module !== 'string') {
    errors.push('module is required.');
  }
  if (!AUDIT_STATUSES.includes(event.status)) {
    errors.push(`status must be one of: ${AUDIT_STATUSES.join(', ')}.`);
  }
  if (!AUDIT_SEVERITIES.includes(event.severity)) {
    errors.push(`severity must be one of: ${AUDIT_SEVERITIES.join(', ')}.`);
  }
  if (!event.actor || typeof event.actor.name !== 'string' || !event.actor.name.trim()) {
    errors.push('actor.name is required.');
  }

  return { valid: errors.length === 0, errors };
};

module.exports = {
  AUDIT_MODULES,
  AUDIT_STATUSES,
  AUDIT_SEVERITIES,
  AUDIT_ACTOR_ROLES,
  AUDIT_EVENT_CATALOG,
  REDACTED_KEYS,
  generateAuditEventId,
  sanitizeAuditPayload,
  extractRequestContext,
  buildAuditEvent,
  validateAuditEvent,
};
