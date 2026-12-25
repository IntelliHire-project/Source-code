const { findVacancyByIdOrCode } = require('../models/vacancyModel');
const candidateModel = require('../models/candidateModel');
const {
  upsertApplicationWithScore,
  findRankedApplicationsByVacancyId,
  findApplicationsByCandidateId,
} = require('../models/applicationModel');
const { evaluateCandidateMatch } = require('../services/matching/matchingEngine');
const { successResponse, errorResponse } = require('../utils/response');

/**
 * POST /vacancies/:id/apply
 * Evaluates the candidate's active/selected CV and profile against the vacancy and saves scores.
 */
const applyToVacancyHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const vacancy = await findVacancyByIdOrCode(id);
    if (!vacancy) {
      return errorResponse(res, 'Vacancy not found.', 404);
    }

    let candidate = await candidateModel.findCandidateByUserId(req.user.id);
    if (!candidate) {
      candidate = await candidateModel.createCandidate(req.user.id);
      candidate.cvs = [];
      candidate.activeCv = null;
    }

    const requestedCvId = req.body.cvId ? parseInt(req.body.cvId, 10) : null;
    let selectedCv = candidate.activeCv || null;
    if (requestedCvId && Array.isArray(candidate.cvs)) {
      const found = candidate.cvs.find((cv) => cv.id === requestedCvId);
      if (!found) {
        return errorResponse(res, 'Selected CV was not found for your account.', 404);
      }
      selectedCv = found;
    }

    const extractedInput = req.body.extractedData || {};
    const candidateData = {
      skills: Array.isArray(extractedInput.skills) ? extractedInput.skills : candidate.skills || [],
      education: Array.isArray(extractedInput.education)
        ? extractedInput.education
        : candidate.education || [],
      experience: Array.isArray(extractedInput.experience)
        ? extractedInput.experience
        : candidate.experience || [],
      projects: extractedInput.projects || [],
      certifications: extractedInput.certifications || [],
      bio: candidate.bio || '',
      rawText: extractedInput.rawText || selectedCv?.raw_text || '',
      totalExperienceYears: extractedInput.totalExperienceYears,
    };

    const matchResult = evaluateCandidateMatch(vacancy, candidateData);

    const application = await upsertApplicationWithScore({
      vacancy_id: vacancy.numericId,
      candidate_id: candidate.id,
      cv_id: selectedCv ? selectedCv.id : null,
      candidate_name: candidate.name || req.user.fullName || 'Candidate',
      cv_url: selectedCv ? selectedCv.cv_url : null,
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

module.exports = {
  applyToVacancyHandler,
  getVacancyRankingsHandler,
  getMyApplicationsHandler,
};
