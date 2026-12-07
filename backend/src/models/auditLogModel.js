const db = require('../config/db');
const { buildAuditEvent, validateAuditEvent } = require('../config/auditEvents');

const parseJsonObject = (value) => {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return {};
    }
  }
  return value;
};

/**
 * Formats a raw audit_logs database row into the standardized Audit Event structure.
 */
const formatAuditLogRow = (row) => {
  if (!row) return null;

  const actor = {
    userId: row.actor_user_id !== null && row.actor_user_id !== undefined ? Number(row.actor_user_id) : null,
    name: row.actor_name || 'System',
    email: row.actor_email || null,
    role: row.actor_role || 'system',
  };

  return {
    id: Number(row.id),
    eventId: row.event_id,
    eventType: row.event_type,
    actionType: row.action_type,
    module: row.module,
    severity: row.severity || 'info',
    status: row.status || 'success',
    actor,
    // UI-friendly alias aligned with ViewAuditLogs table
    user: {
      id: actor.userId,
      name: actor.name,
      email: actor.email || 'N/A',
      role: actor.role,
    },
    target: {
      type: row.target_type || null,
      id: row.target_id || null,
      label: row.target_label || null,
    },
    request: {
      ipAddress: row.ip_address || null,
      userAgent: row.user_agent || null,
      method: row.request_method || null,
      path: row.request_path || null,
      correlationId: row.correlation_id || null,
    },
    ip: row.ip_address || null,
    description: row.description || null,
    changes: parseJsonObject(row.changes),
    metadata: parseJsonObject(row.metadata),
    occurredAt: row.occurred_at || row.created_at || new Date().toISOString(),
    createdAt: row.created_at || new Date().toISOString(),
  };
};

/**
 * Builds, validates, and persists an Audit Event into audit_logs.
 * Returns null without throwing if DB persistence fails when options.silent !== false,
 * so audit logging never interrupts primary application workflows.
 */
const recordAuditEvent = async (eventInput = {}, executor = db, options = {}) => {
  const event = buildAuditEvent(eventInput);
  const { valid, errors } = validateAuditEvent(event);

  if (!valid) {
    const error = new Error(`Invalid audit event structure: ${errors.join(' ')}`);
    error.statusCode = 400;
    throw error;
  }

  try {
    const query = `
      INSERT INTO audit_logs (
        event_id, event_type, action_type, module, severity, status,
        actor_user_id, actor_name, actor_email, actor_role,
        target_type, target_id, target_label,
        ip_address, user_agent, request_method, request_path, correlation_id,
        description, changes, metadata, occurred_at, created_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10,
        $11, $12, $13,
        $14, $15, $16, $17, $18,
        $19, $20::jsonb, $21::jsonb, $22, NOW()
      )
      RETURNING *;
    `;
    const values = [
      event.eventId,
      event.eventType,
      event.actionType,
      event.module,
      event.severity,
      event.status,
      event.actor.userId,
      event.actor.name,
      event.actor.email,
      event.actor.role,
      event.target.type,
      event.target.id,
      event.target.label,
      event.request.ipAddress,
      event.request.userAgent,
      event.request.method,
      event.request.path,
      event.request.correlationId,
      event.description,
      JSON.stringify(event.changes || {}),
      JSON.stringify(event.metadata || {}),
      event.occurredAt,
    ];

    const result = await executor.query(query, values);
    if (result && result.rows && result.rows.length > 0) {
      return formatAuditLogRow(result.rows[0]);
    }
  } catch (err) {
    if (options.throwOnError) {
      throw err;
    }
    console.warn('Failed to persist audit event:', err.message);
  }

  return event;
};

/**
 * Queries audit_logs with flexible filtering, date-range scoping, search, and pagination.
 */
const findAuditLogs = async (filters = {}, executor = db) => {
  const {
    module,
    eventType,
    actionType,
    status,
    severity,
    actorUserId,
    actorRole,
    targetType,
    targetId,
    startDate,
    endDate,
    search,
    page = 1,
    limit = 25,
  } = filters;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 25));
  const offset = (pageNum - 1) * limitNum;

  const whereClauses = ['1=1'];
  const params = [];

  const pushFilter = (clauseBuilder, value) => {
    params.push(value);
    whereClauses.push(clauseBuilder(params.length));
  };

  if (module && module !== 'all') {
    pushFilter((i) => `UPPER(module) = UPPER($${i})`, String(module).trim());
  }
  if (eventType && eventType !== 'all') {
    pushFilter((i) => `UPPER(event_type) = UPPER($${i})`, String(eventType).trim());
  }
  if (actionType && actionType !== 'all') {
    pushFilter((i) => `LOWER(action_type) = LOWER($${i})`, String(actionType).trim());
  }
  if (status && status !== 'all') {
    pushFilter((i) => `LOWER(status) = LOWER($${i})`, String(status).trim());
  }
  if (severity && severity !== 'all') {
    pushFilter((i) => `LOWER(severity) = LOWER($${i})`, String(severity).trim());
  }
  if (actorUserId) {
    pushFilter((i) => `actor_user_id = $${i}`, Number(actorUserId));
  }
  if (actorRole && actorRole !== 'all') {
    pushFilter((i) => `LOWER(actor_role) = LOWER($${i})`, String(actorRole).trim());
  }
  if (targetType) {
    pushFilter((i) => `LOWER(target_type) = LOWER($${i})`, String(targetType).trim());
  }
  if (targetId) {
    pushFilter((i) => `target_id = $${i}`, String(targetId).trim());
  }
  if (startDate) {
    pushFilter((i) => `occurred_at >= $${i}`, new Date(startDate).toISOString());
  }
  if (endDate) {
    pushFilter((i) => `occurred_at <= $${i}`, new Date(endDate).toISOString());
  }
  if (search && String(search).trim()) {
    const pattern = `%${String(search).trim().toLowerCase()}%`;
    params.push(pattern);
    const i = params.length;
    whereClauses.push(
      `(LOWER(actor_name) LIKE $${i} OR LOWER(COALESCE(actor_email, '')) LIKE $${i} OR LOWER(action_type) LIKE $${i} OR LOWER(module) LIKE $${i} OR LOWER(COALESCE(ip_address, '')) LIKE $${i} OR LOWER(COALESCE(description, '')) LIKE $${i})`
    );
  }

  const whereSql = whereClauses.join(' AND ');
  const countQuery = `SELECT COUNT(*)::int AS total FROM audit_logs WHERE ${whereSql};`;
  const dataQuery = `
    SELECT * FROM audit_logs
    WHERE ${whereSql}
    ORDER BY occurred_at DESC, id DESC
    LIMIT $${params.length + 1} OFFSET $${params.length + 2};
  `;

  const [countRes, dataRes] = await Promise.all([
    executor.query(countQuery, params),
    executor.query(dataQuery, [...params, limitNum, offset]),
  ]);

  const total = countRes?.rows?.[0]?.total ?? 0;
  const logs = Array.isArray(dataRes?.rows) ? dataRes.rows.map(formatAuditLogRow) : [];

  return {
    logs,
    total,
    page: pageNum,
    limit: limitNum,
    totalPages: Math.max(1, Math.ceil(total / limitNum)),
  };
};

/**
 * Retrieves a single audit event by numeric id or event_id.
 */
const findAuditLogById = async (idOrEventId, executor = db) => {
  const lookup = String(idOrEventId || '').trim();
  if (!lookup) return null;

  const result = await executor.query(
    `SELECT * FROM audit_logs WHERE CAST(id AS TEXT) = $1 OR event_id = $1 LIMIT 1;`,
    [lookup]
  );

  return result?.rows?.[0] ? formatAuditLogRow(result.rows[0]) : null;
};

/**
 * Aggregates audit log KPIs (total events, active modules, critical/failure counts).
 */
const getAuditLogStats = async (executor = db) => {
  const result = await executor.query(`
    SELECT
      COUNT(*)::int AS total_events,
      COUNT(DISTINCT module)::int AS active_modules,
      COUNT(*) FILTER (WHERE status = 'failure')::int AS total_failures,
      COUNT(*) FILTER (WHERE severity IN ('high', 'critical'))::int AS critical_events
    FROM audit_logs;
  `);

  const row = result?.rows?.[0] || {};
  return {
    totalEvents: Number(row.total_events) || 0,
    activeModules: Number(row.active_modules) || 0,
    totalFailures: Number(row.total_failures) || 0,
    criticalEvents: Number(row.critical_events) || 0,
  };
};

module.exports = {
  formatAuditLogRow,
  recordAuditEvent,
  findAuditLogs,
  findAuditLogById,
  getAuditLogStats,
};
