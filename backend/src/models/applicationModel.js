const db = require('../config/db');

const applicationFields = `
  a.id, a.status, a.applied_at, v.title, v.location,
  COALESCE(v.vacancy_code, v.id::text) AS vacancy_identifier,
  r.company_name
`;

const formatApplication = (row) => ({
  id: row.id,
  vacancyId: row.vacancy_identifier,
  title: row.title,
  company: row.company_name || 'Company not specified',
  location: row.location || 'Remote',
  status: row.status,
  appliedAt: row.applied_at,
});

const createApplication = async (userId, vacancyId) => {
  // Prefer an exact vacancy code when a numeric code also matches another vacancy's ID.
  // The unique constraint makes concurrent submissions safe.
  const result = await db.query(`
    WITH target AS (
      SELECT id FROM vacancies
      WHERE vacancy_code = $2 OR id::text = $2
      ORDER BY CASE WHEN vacancy_code = $2 THEN 0 ELSE 1 END
      LIMIT 1
    ), inserted AS (
      INSERT INTO applications (candidate_id, vacancy_id)
      SELECT c.id, v.id
      FROM candidates c
      JOIN vacancies v ON v.id = (SELECT id FROM target)
      WHERE c.user_id = $1 AND LOWER(v.status) = 'published'
      ON CONFLICT (candidate_id, vacancy_id) DO NOTHING
      RETURNING *
    )
    SELECT ${applicationFields}
    FROM inserted a
    JOIN vacancies v ON v.id = a.vacancy_id
    LEFT JOIN recruiters r ON r.id = v.recruiter_id
  `, [userId, vacancyId]);
  return result.rows[0] ? formatApplication(result.rows[0]) : null;
};

const findApplications = async (userId, applicationId = null) => {
  // Scope both list and detail lookups to the authenticated candidate.
  const values = [userId];
  if (applicationId !== null) values.push(applicationId);
  const result = await db.query(`
    SELECT ${applicationFields}
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    JOIN vacancies v ON v.id = a.vacancy_id
    LEFT JOIN recruiters r ON r.id = v.recruiter_id
    WHERE c.user_id = $1 ${applicationId !== null ? 'AND a.id::text = $2' : ''}
    ORDER BY a.applied_at DESC, a.id DESC
  `, values);
  return result.rows.map(formatApplication);
};

const findExistingApplication = async (userId, vacancyId) => {
  // Use the same code-first resolution as createApplication when reporting duplicates.
  const result = await db.query(`
    SELECT 1
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    JOIN vacancies v ON v.id = a.vacancy_id
    WHERE c.user_id = $1 AND v.id = (
      SELECT id FROM vacancies
      WHERE vacancy_code = $2 OR id::text = $2
      ORDER BY CASE WHEN vacancy_code = $2 THEN 0 ELSE 1 END
      LIMIT 1
    )
  `, [userId, vacancyId]);
  return result.rows.length > 0;
};

module.exports = { createApplication, findApplications, findExistingApplication };
