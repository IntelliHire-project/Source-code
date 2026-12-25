const {
  createVacancy,
  findVacancyByIdOrCode,
  findAllVacancies,
  updateVacancy,
  closeVacancy,
} = require('../models/vacancyModel');
const { findRecruiterByUserId } = require('../models/recruiterModel');
const { successResponse, errorResponse } = require('../utils/response');

// Candidate responses use an explicit field list so recruiter workflow data stays private.
const publicVacancy = (vacancy) => {
  const {
    id, title, company, location, workMode, jobType, salaryRange, createdAt,
    description, requirements, responsibilities, skills, experienceLevel, deadline,
  } = vacancy;
  return {
    id, title, company, location, workMode, jobType, salaryRange, createdAt,
    description, requirements, responsibilities, skills, experienceLevel, deadline,
  };
};

// The job board only lists published vacancies and paginates after applying its filters.
const getPublishedVacanciesHandler = async (req, res) => {
  try {
    const { search = '', jobType, experienceLevel, location, page = 1, limit = 20 } = req.query;
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
    if ([search, jobType, experienceLevel, location].some((value) => value !== undefined && typeof value !== 'string')) {
      return errorResponse(res, 'Invalid vacancy filters.', 400);
    }
    // Hide jobs already applied to before pagination, without requiring guests to sign in.
    const result = await findAllVacancies({
      status: 'published',
      search,
      jobType,
      experienceLevel,
      location,
      searchCompanyAndSkills: true,
      excludeAppliedByUserId: req.user?.role === 'candidate' ? req.user.id : null,
      limit: limitNum,
      offset: (pageNum - 1) * limitNum,
    });
    return successResponse(res, 'Vacancies retrieved successfully.', {
      vacancies: result.vacancies.map(publicVacancy),
      total: result.total,
      page: pageNum,
      totalPages: Math.ceil(result.total / limitNum),
    });
  } catch (error) {
    console.error('Error fetching published vacancies:', error);
    return errorResponse(res, 'Failed to retrieve vacancies.', 500);
  }
};

// Treat unpublished vacancies like missing ones so their details are not exposed.
const getPublishedVacancyHandler = async (req, res) => {
  try {
    const vacancy = await findVacancyByIdOrCode(req.params.id);
    if (!vacancy || vacancy.status?.toLowerCase() !== 'published') {
      return errorResponse(res, 'Vacancy not found.', 404);
    }
    return successResponse(res, 'Vacancy retrieved successfully.', { vacancy: publicVacancy(vacancy) });
  } catch (error) {
    console.error('Error fetching published vacancy:', error);
    return errorResponse(res, 'Failed to retrieve vacancy.', 500);
  }
};

const ALLOWED_EDUCATION_LEVELS = new Set(['Bachelor', 'Master', 'PhD', 'Diploma', 'None']);

/**
 * Validates vacancy creation and update payloads while keeping draft saves backward-compatible.
 */
const validateVacancyPayload = (body = {}, { isCreate = true, existing = null } = {}) => {
  const rawTitle = body.jobTitle !== undefined ? body.jobTitle : body.title;
  if (isCreate && (!rawTitle || !String(rawTitle).trim())) {
    return 'Job title is required.';
  }
  if (!isCreate && rawTitle !== undefined && !String(rawTitle).trim()) {
    return 'Job title cannot be empty.';
  }

  const targetStatus = body.status || (existing ? existing.status : 'draft');

  if (body.skills !== undefined) {
    if (!Array.isArray(body.skills)) {
      return 'Skills must be provided as an array.';
    }
    const seen = new Set();
    for (const item of body.skills) {
      let skillName = '';
      if (typeof item === 'string') {
        skillName = item.trim();
        if (!skillName) {
          return 'Skill name cannot be empty.';
        }
      } else if (item && typeof item === 'object') {
        skillName = String(item.name || item.skill || item.skill_name || '').trim();
        if (!skillName) {
          return 'Each skill must include a non-empty name.';
        }
        const rawWeight = item.importance_weight ?? item.weight;
        if (rawWeight !== undefined && rawWeight !== null && rawWeight !== '') {
          const weight = Number(rawWeight);
          if (!Number.isFinite(weight) || weight < 1 || weight > 5) {
            return `Skill "${skillName}" importance weight must be between 1 and 5.`;
          }
        }
        if (item.is_required !== undefined && typeof item.is_required !== 'boolean') {
          return `Skill "${skillName}" is_required must be a boolean.`;
        }
      } else {
        return 'Invalid skill item format.';
      }

      const lower = skillName.toLowerCase();
      if (seen.has(lower)) {
        return `Duplicate skill detected: "${skillName}".`;
      }
      seen.add(lower);
    }
  }

  const rawMinExp = body.min_experience_years ?? body.minExperienceYears;
  if (rawMinExp !== undefined && rawMinExp !== null && rawMinExp !== '') {
    const minExp = Number(rawMinExp);
    if (!Number.isFinite(minExp) || minExp < 0) {
      return 'Minimum experience years must be 0 or greater.';
    }
  }

  const rawEduLevel = body.required_education_level ?? body.requiredEducationLevel;
  if (rawEduLevel !== undefined && rawEduLevel !== null && String(rawEduLevel).trim() !== '') {
    if (!ALLOWED_EDUCATION_LEVELS.has(String(rawEduLevel).trim())) {
      return 'Required education level must be one of: Bachelor, Master, PhD, Diploma, None.';
    }
  }

  const rawSkillWeight = body.skill_weight ?? body.skillWeight;
  const rawEduWeight = body.education_weight ?? body.educationWeight;
  const rawExpWeight = body.experience_weight ?? body.experienceWeight;
  const rawProjWeight = body.project_weight ?? body.projectWeight;

  const hasAnyWeight =
    rawSkillWeight !== undefined ||
    rawEduWeight !== undefined ||
    rawExpWeight !== undefined ||
    rawProjWeight !== undefined;

  if (hasAnyWeight || targetStatus !== 'draft') {
    const sw = rawSkillWeight !== undefined ? Number(rawSkillWeight) : Number(existing?.skill_weight ?? 50);
    const ew = rawEduWeight !== undefined ? Number(rawEduWeight) : Number(existing?.education_weight ?? 20);
    const xw = rawExpWeight !== undefined ? Number(rawExpWeight) : Number(existing?.experience_weight ?? 20);
    const pw = rawProjWeight !== undefined ? Number(rawProjWeight) : Number(existing?.project_weight ?? 10);

    const weights = [sw, ew, xw, pw];
    if (weights.some((w) => !Number.isFinite(w) || w < 0 || w > 100)) {
      return 'Each criterion scoring weight must be a number between 0 and 100.';
    }
    const totalWeight = sw + ew + xw + pw;
    if (Math.abs(totalWeight - 100) >= 0.01) {
      return 'Criterion scoring weights must sum to exactly 100%.';
    }
  }

  if (targetStatus !== 'draft') {
    const rawDesc =
      body.jobDescription !== undefined
        ? body.jobDescription
        : body.description !== undefined
        ? body.description
        : existing?.description;
    if (!rawDesc || !String(rawDesc).trim()) {
      return 'Job description is required.';
    }

    const skillsToCheck = body.skills !== undefined ? body.skills : existing?.skills;
    if (!Array.isArray(skillsToCheck) || skillsToCheck.length === 0) {
      return 'At least one skill requirement is required.';
    }
  }

  return null;
};

/**
 * Creates a new vacancy.
 */
const createVacancyHandler = async (req, res) => {
  try {
    const validationError = validateVacancyPayload(req.body, { isCreate: true });
    if (validationError) {
      return errorResponse(res, validationError, 400);
    }

    const userId = req.user ? req.user.id : null;
    let recruiterId = null;

    if (userId) {
      const recruiter = await findRecruiterByUserId(userId);
      if (recruiter) {
        recruiterId = recruiter.id;
      }
    }

    const vacancy = await createVacancy(req.body, userId, recruiterId);
    return successResponse(res, 'Vacancy created successfully.', { vacancy }, 201);
  } catch (error) {
    console.error('Error creating vacancy:', error);
    return errorResponse(res, 'Failed to create vacancy.', 500);
  }
};

/**
 * Gets a vacancy by its ID or vacancy code (e.g. VAC-001).
 */
const getVacancyHandler = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return errorResponse(res, 'Vacancy ID is required.', 400);
    }

    const vacancy = await findVacancyByIdOrCode(id);
    if (!vacancy) {
      return errorResponse(res, 'Vacancy not found.', 404);
    }

    return successResponse(res, 'Vacancy retrieved successfully.', { vacancy });
  } catch (error) {
    console.error('Error fetching vacancy:', error);
    return errorResponse(res, 'Failed to retrieve vacancy.', 500);
  }
};

/**
 * Gets a list of vacancies with filtering, searching, and sorting.
 */
const getVacanciesHandler = async (req, res) => {
  try {
    const {
      status,
      department,
      search,
      sortBy = 'dateDesc',
      page = 1,
      limit = 20,
      myVacancies = 'false',
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
    const offset = (pageNum - 1) * limitNum;

    let recruiterId = null;
    let userId = null;

    if (myVacancies === 'true' && req.user) {
      userId = req.user.id;
      const recruiter = await findRecruiterByUserId(userId);
      if (recruiter) {
        recruiterId = recruiter.id;
      }
    }

    const result = await findAllVacancies({
      recruiterId,
      userId,
      status,
      department,
      search,
      sortBy,
      limit: limitNum,
      offset,
    });

    return successResponse(res, 'Vacancies retrieved successfully.', {
      vacancies: result.vacancies,
      total: result.total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(result.total / limitNum) || 1,
    });
  } catch (error) {
    console.error('Error fetching vacancies:', error);
    return errorResponse(res, 'Failed to retrieve vacancies.', 500);
  }
};

/**
 * Updates an existing vacancy.
 */
const updateVacancyHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await findVacancyByIdOrCode(id);
    if (!existing) {
      return errorResponse(res, 'Vacancy not found.', 404);
    }

    const validationError = validateVacancyPayload(req.body, {
      isCreate: false,
      existing,
    });
    if (validationError) {
      return errorResponse(res, validationError, 400);
    }

    const updated = await updateVacancy(id, req.body);
    return successResponse(res, 'Vacancy updated successfully.', { vacancy: updated });
  } catch (error) {
    console.error('Error updating vacancy:', error);
    return errorResponse(res, 'Failed to update vacancy.', 500);
  }
};

/**
 * Closes an existing vacancy.
 */
const closeVacancyHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const closed = await closeVacancy(id);
    if (!closed) {
      return errorResponse(res, 'Vacancy not found.', 404);
    }

    return successResponse(res, 'Vacancy closed successfully.', { vacancy: closed });
  } catch (error) {
    console.error('Error closing vacancy:', error);
    return errorResponse(res, 'Failed to close vacancy.', 500);
  }
};

module.exports = {
  getPublishedVacanciesHandler,
  getPublishedVacancyHandler,
  createVacancyHandler,
  getVacancyHandler,
  getVacanciesHandler,
  updateVacancyHandler,
  closeVacancyHandler,
};
