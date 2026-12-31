const { findVacancyByIdOrCode } = require('../models/vacancyModel');
const candidateModel = require('../models/candidateModel');
const {
  upsertApplicationWithScore,
  findRankedApplicationsByVacancyId,
  findApplicationsByCandidateId,
  updateApplicationStatus,
  updateApplicationScores,
} = require('../models/applicationModel');
const { evaluateCandidateMatch } = require('../services/matching/matchingEngine');
const { localExtractFallback } = require('../services/nlpService');
const { successResponse, errorResponse } = require('../utils/response');

/**
 * POST /vacancies/:id/apply
 * Evaluates the candidate's active/selected CV and profile against the vacancy and saves scores.
 */
const applyToVacancyHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const vacancy = await findVacancyByIdOrCode(id);
    // A direct API request must not apply to a draft or closed vacancy.
    if (!vacancy || vacancy.status?.toLowerCase() !== 'published') {
      return errorResponse(res, 'Vacancy not found.', 404);
    }

    const candidate = await candidateModel.findCandidateByUserId(req.user.id);
    if (!candidate) {
      return errorResponse(res, 'Upload a CV before applying.', 400);
    }

    // Resolve only the candidate's own CVs; omit cvId to use their active CV.
    const requestedCvId = req.body?.cvId;
    if (requestedCvId != null && (!/^\d+$/.test(String(requestedCvId)) || Number(requestedCvId) < 1)) {
      return errorResponse(res, 'Invalid CV ID.', 400);
    }
    const selectedCv = requestedCvId != null
      ? candidate.cvs?.find((cv) => String(cv.id) === String(requestedCvId))
      : candidate.activeCv;
    if (!selectedCv) {
      return errorResponse(res, requestedCvId != null
        ? 'Selected CV was not found for your account.'
        : 'Select a CV before applying.', requestedCvId != null ? 404 : 400);
    }

    // Another CV needs saved text because the candidate profile describes the active one.
    const isActiveCv = String(candidate.activeCv?.id) === String(selectedCv.id);
    if (!isActiveCv && !selectedCv.raw_text?.trim()) {
      return errorResponse(res, 'This CV has no extracted text. Please upload it again before applying.', 400);
    }
    // The candidate profile reflects the active CV, not an archived CV selected for one application.
    const extractedInput = isActiveCv
      ? candidate
      : localExtractFallback(selectedCv.raw_text, selectedCv.cv_name);

    const candidateData = {
      skills: extractedInput.skills || [],
      education: extractedInput.education || [],
      experience: extractedInput.experience || [],
      projects: extractedInput.projects || [],
      certifications: extractedInput.certifications || [],
      bio: extractedInput.bio || '',
      rawText: selectedCv.raw_text || '',
    };

    const matchResult = evaluateCandidateMatch(vacancy, candidateData);

    const application = await upsertApplicationWithScore({
      vacancy_id: vacancy.numericId,
      candidate_id: candidate.id,
      cv_id: selectedCv.id,
      candidate_name: candidate.name || req.user.fullName || 'Candidate',
      cv_url: selectedCv.cv_url,
      raw_text: candidateData.rawText,
      extracted_data: candidateData,
      overall_score: matchResult.overallScore,
      skills_score: matchResult.skillsScore,
      education_score: matchResult.educationScore,
      experience_score: matchResult.experienceScore,
      projects_score: matchResult.projectsScore,
      matched_skills: matchResult.matchedSkills,
      missing_required_skills: matchResult.missingRequiredSkills,
      missing_preferred_skills: matchResult.missingPreferredSkills,
      score_breakdown: matchResult.scoreBreakdown,
      matching_explanation: matchResult.explanation,
      status: 'applied',
    });

    // The atomic insert can reject a duplicate or a vacancy unpublished during the request.
    if (!application) {
      const currentVacancy = await findVacancyByIdOrCode(id);
      if (!currentVacancy || currentVacancy.status?.toLowerCase() !== 'published') {
        return errorResponse(res, 'Vacancy not found.', 404);
      }
      return errorResponse(res, 'You have already applied for this job.', 409);
    }

    return successResponse(
      res,
      'Application submitted and scored successfully.',
      {
        application,
        matchScore: matchResult.overallScore,
        missingRequiredSkills: matchResult.missingRequiredSkills,
        missingPreferredSkills: matchResult.missingPreferredSkills,
      },
      201
    );
  } catch (error) {
    console.error('Error applying to vacancy:', error);
    return errorResponse(res, 'Failed to submit application.', 500);
  }
};

/**
 * GET /vacancies/:id/rankings
 * Returns applicants dynamically ranked by overall_score using PostgreSQL DENSE_RANK().
 */
const getVacancyRankingsHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const vacancy = await findVacancyByIdOrCode(id);
    if (!vacancy) {
      return errorResponse(res, 'Vacancy not found.', 404);
    }

    const rankings = await findRankedApplicationsByVacancyId(vacancy.numericId);
    return successResponse(res, 'Ranked applicants retrieved successfully.', {
      vacancy,
      rankings,
      total: rankings.length,
    });
  } catch (error) {
    console.error('Error fetching vacancy rankings:', error);
    return errorResponse(res, 'Failed to retrieve vacancy rankings.', 500);
  }
};

/**
 * GET /applications/my
 * Returns the authenticated candidate's applications with match scores and skill gaps.
 */
const getMyApplicationsHandler = async (req, res) => {
  try {
    const candidate = await candidateModel.findCandidateByUserId(req.user.id);
    if (!candidate) {
      return successResponse(res, 'Applications retrieved successfully.', { applications: [] });
    }

    const applications = await findApplicationsByCandidateId(candidate.id);
    return successResponse(res, 'Applications retrieved successfully.', { applications });
  } catch (error) {
    console.error('Error fetching candidate applications:', error);
    return errorResponse(res, 'Failed to retrieve applications.', 500);
  }
};

// Look up details through the signed-in candidate so another user's application stays inaccessible.
const getMyApplicationHandler = async (req, res) => {
  try {
    const candidate = await candidateModel.findCandidateByUserId(req.user.id);
    const applications = candidate
      ? await findApplicationsByCandidateId(candidate.id, req.params.id)
      : [];
    if (!applications.length) return errorResponse(res, 'Application not found.', 404);
    return successResponse(res, 'Application retrieved successfully.', { application: applications[0] });
  } catch (error) {
    console.error('Error fetching candidate application:', error);
    return errorResponse(res, 'Failed to retrieve application.', 500);
  }
};

/**
 * PATCH /vacancies/:id/applications/:applicationId/status
 * Updates an applicant's status (applied, shortlisted, rejected).
 */
const updateApplicationStatusHandler = async (req, res) => {
  try {
    const { id, applicationId } = req.params;
    const { status } = req.body || {};
    if (!['applied', 'shortlisted', 'rejected'].includes(status)) {
      return errorResponse(res, 'Status must be applied, shortlisted, or rejected.', 400);
    }

    const vacancy = await findVacancyByIdOrCode(id);
    if (!vacancy) {
      return errorResponse(res, 'Vacancy not found.', 404);
    }

    const appId = parseInt(applicationId, 10);
    if (!Number.isInteger(appId) || appId < 1) {
      return errorResponse(res, 'Invalid application ID.', 400);
    }

    const updated = await updateApplicationStatus(vacancy.numericId, appId, status);
    if (!updated) {
      return errorResponse(res, 'Application not found.', 404);
    }

    return successResponse(res, 'Application status updated successfully.', { application: updated });
  } catch (error) {
    console.error('Error updating application status:', error);
    return errorResponse(res, 'Failed to update application status.', 500);
  }
};

/**
 * POST /vacancies/:id/rankings/recalculate
 * Re-evaluates all applications for a vacancy using its latest criteria/weights and returns dynamic rankings.
 */
const recalculateVacancyRankingsHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const vacancy = await findVacancyByIdOrCode(id);
    if (!vacancy) {
      return errorResponse(res, 'Vacancy not found.', 404);
    }

    const currentRankings = await findRankedApplicationsByVacancyId(vacancy.numericId);
    for (const app of currentRankings) {
      const candidateData = {
        skills: app.extractedData?.skills || [],
        education: app.extractedData?.education || [],
        experience: app.extractedData?.experience || [],
        projects: app.extractedData?.projects || [],
        certifications: app.extractedData?.certifications || [],
        bio: app.extractedData?.bio || '',
        rawText: app.rawText || '',
      };
      const matchResult = evaluateCandidateMatch(vacancy, candidateData);
      await updateApplicationScores(app.applicationId, matchResult);
    }

    const rankings = await findRankedApplicationsByVacancyId(vacancy.numericId);
    return successResponse(res, 'Rankings recalculated successfully.', {
      vacancy,
      rankings,
      total: rankings.length,
    });
  } catch (error) {
    console.error('Error recalculating vacancy rankings:', error);
    return errorResponse(res, 'Failed to recalculate vacancy rankings.', 500);
  }
};

module.exports = {
  applyToVacancyHandler,
  getVacancyRankingsHandler,
  getMyApplicationsHandler,
  getMyApplicationHandler,
  updateApplicationStatusHandler,
  recalculateVacancyRankingsHandler,
};
