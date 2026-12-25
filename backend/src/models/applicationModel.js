const db = require('../config/db');

const formatRankedRow = (row) => ({
  id: row.id,
  applicationId: row.id,
  vacancyId: row.vacancy_id,
  candidateId: row.candidate_id,
  cvId: row.cv_id,
  dynamicRank: Number(row.dynamic_rank || 1),
  candidateName: row.candidate_name || row.user_name || 'Candidate',
  candidateEmail: row.user_email || null,
  headline: row.headline || null,
  cvUrl: row.cv_url || null,
  rawText: row.raw_text || '',
  extractedData: row.extracted_data || {},
  overallScore: Number(row.overall_score || 0),
  skillsScore: Number(row.skills_score || 0),
  educationScore: Number(row.education_score || 0),
  experienceScore: Number(row.experience_score || 0),
  projectsScore: Number(row.projects_score || 0),
  matchedSkills: Array.isArray(row.matched_skills) ? row.matched_skills : [],
  missingRequiredSkills: Array.isArray(row.missing_required_skills)
    ? row.missing_required_skills
    : [],
  missingPreferredSkills: Array.isArray(row.missing_preferred_skills)
    ? row.missing_preferred_skills
    : [],
  scoreBreakdown: row.score_breakdown || {},
  matchingExplanation: row.matching_explanation || '',
  status: row.status || 'applied',
  appliedAt: row.created_at,
  updatedAt: row.updated_at,
});

/**
 * Inserts or updates an application along with its deterministic matching scores.
 */
const upsertApplicationWithScore = async (data) => {
  const query = `
    INSERT INTO applications (
      vacancy_id, candidate_id, cv_id, candidate_name, cv_url, raw_text, extracted_data,
      overall_score, skills_score, education_score, experience_score, projects_score,
      matched_skills, missing_required_skills, missing_preferred_skills,
      score_breakdown, matching_explanation, status, created_at, updated_at
    )
    VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9, $10, $11, $12,
      $13, $14, $15,
      $16, $17, $18, NOW(), NOW()
    )
    ON CONFLICT (vacancy_id, candidate_id) DO UPDATE SET
      cv_id = EXCLUDED.cv_id,
      candidate_name = EXCLUDED.candidate_name,
      cv_url = EXCLUDED.cv_url,
      raw_text = EXCLUDED.raw_text,
      extracted_data = EXCLUDED.extracted_data,
      overall_score = EXCLUDED.overall_score,
      skills_score = EXCLUDED.skills_score,
      education_score = EXCLUDED.education_score,
      experience_score = EXCLUDED.experience_score,
      projects_score = EXCLUDED.projects_score,
      matched_skills = EXCLUDED.matched_skills,
      missing_required_skills = EXCLUDED.missing_required_skills,
      missing_preferred_skills = EXCLUDED.missing_preferred_skills,
      score_breakdown = EXCLUDED.score_breakdown,
      matching_explanation = EXCLUDED.matching_explanation,
      updated_at = NOW()
    RETURNING *;
  `;

  const values = [
    data.vacancy_id,
    data.candidate_id,
    data.cv_id || null,
    data.candidate_name || null,
    data.cv_url || null,
    data.raw_text || '',
    JSON.stringify(data.extracted_data || {}),
    data.overall_score ?? 0,
    data.skills_score ?? 0,
    data.education_score ?? 0,
    data.experience_score ?? 0,
    data.projects_score ?? 0,
    JSON.stringify(data.matched_skills || []),
    JSON.stringify(data.missing_required_skills || []),
    JSON.stringify(data.missing_preferred_skills || []),
    JSON.stringify(data.score_breakdown || {}),
    data.matching_explanation || '',
    data.status || 'applied',
  ];

  const result = await db.query(query, values);
  return formatRankedRow(result.rows[0]);
};

/**
 * Fetches dynamically ranked applicants for a vacancy using PostgreSQL DENSE_RANK().
 */
const findRankedApplicationsByVacancyId = async (vacancyNumericId) => {
  const query = `
    SELECT
      a.*,
      u.full_name AS user_name,
      u.email AS user_email,
      c.headline,
      DENSE_RANK() OVER (
        PARTITION BY a.vacancy_id
        ORDER BY a.overall_score DESC, a.created_at ASC
      ) AS dynamic_rank
    FROM applications a
    JOIN candidates c ON a.candidate_id = c.id
    JOIN users u ON c.user_id = u.id
    WHERE a.vacancy_id = $1
    ORDER BY dynamic_rank ASC, a.created_at ASC;
  `;

  const result = await db.query(query, [vacancyNumericId]);
  return result.rows.map(formatRankedRow);
};

/**
 * Fetches all applications submitted by a candidate along with vacancy titles and skill gaps.
 */
const findApplicationsByCandidateId = async (candidateId) => {
  const query = `
    SELECT
      a.*,
      v.vacancy_code,
      v.title AS vacancy_title,
      v.department AS vacancy_department,
      v.location AS vacancy_location
    FROM applications a
    JOIN vacancies v ON a.vacancy_id = v.id
    WHERE a.candidate_id = $1
    ORDER BY a.created_at DESC;
  `;

  const result = await db.query(query, [candidateId]);
  return result.rows.map((row) => ({
    ...formatRankedRow(row),
    vacancyCode: row.vacancy_code,
    vacancyTitle: row.vacancy_title,
    vacancyDepartment: row.vacancy_department,
    vacancyLocation: row.vacancy_location,
  }));
};

module.exports = {
  formatRankedRow,
  upsertApplicationWithScore,
  findRankedApplicationsByVacancyId,
  findApplicationsByCandidateId,
};
