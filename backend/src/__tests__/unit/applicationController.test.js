jest.mock('../../models/vacancyModel', () => ({
  findVacancyByIdOrCode: jest.fn(),
}));

jest.mock('../../models/candidateModel', () => ({
  findCandidateByUserId: jest.fn(),
  createCandidate: jest.fn(),
}));

jest.mock('../../models/applicationModel', () => ({
  upsertApplicationWithScore: jest.fn(),
  findRankedApplicationsByVacancyId: jest.fn(),
  findApplicationsByCandidateId: jest.fn(),
}));

jest.mock('../../utils/response', () => ({
  successResponse: jest.fn((res, message, data, statusCode = 200) =>
    res.status(statusCode).json({ working: true, message, ...data })
  ),
  errorResponse: jest.fn((res, message, statusCode = 400) =>
    res.status(statusCode).json({ working: false, message })
  ),
}));

const { findVacancyByIdOrCode } = require('../../models/vacancyModel');
const candidateModel = require('../../models/candidateModel');
const applicationModel = require('../../models/applicationModel');
const { successResponse, errorResponse } = require('../../utils/response');
const {
  applyToVacancyHandler,
  getVacancyRankingsHandler,
  getMyApplicationsHandler,
} = require('../../controllers/applicationController');

describe('applicationController Unit Tests', () => {
  let req;
  let res;

  beforeEach(() => {
    req = {
      params: { id: 'VAC-001' },
      body: {},
      user: { id: 42, fullName: 'Alex Rivera', role: 'candidate' },
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    jest.clearAllMocks();
  });

  test('applyToVacancyHandler evaluates match score and saves application', async () => {
    findVacancyByIdOrCode.mockResolvedValueOnce({
      id: 'VAC-001',
      numericId: 1,
      title: 'Frontend Engineer',
      skill_weight: 50,
      education_weight: 20,
      experience_weight: 20,
      project_weight: 10,
      min_experience_years: 0,
      required_education_level: 'None',
      skills: [
        { name: 'React.js', importance_weight: 5, is_required: true },
        { name: 'Docker', importance_weight: 5, is_required: true },
      ],
    });

    candidateModel.findCandidateByUserId.mockResolvedValueOnce({
      id: 99,
      name: 'Alex Rivera',
      skills: ['React.js'],
      education: [],
      experience: [],
      cvs: [{ id: 7, cv_url: 'https://cdn.example.com/cv.pdf', raw_text: '' }],
      activeCv: { id: 7, cv_url: 'https://cdn.example.com/cv.pdf', raw_text: '' },
    });

    applicationModel.upsertApplicationWithScore.mockResolvedValueOnce({
      id: 501,
      overallScore: 75,
    });

    await applyToVacancyHandler(req, res);

    expect(applicationModel.upsertApplicationWithScore).toHaveBeenCalledWith(
      expect.objectContaining({
        vacancy_id: 1,
        candidate_id: 99,
        cv_id: 7,
        overall_score: 75,
        skills_score: 50,
        matched_skills: ['React.js'],
        missing_required_skills: ['Docker'],
      })
    );
    expect(successResponse).toHaveBeenCalledWith(
      res,
      'Application submitted and scored successfully.',
      expect.objectContaining({
        matchScore: 75,
        missingRequiredSkills: ['Docker'],
      }),
      201
    );
  });

  test('getVacancyRankingsHandler returns 404 when vacancy missing and 200 with rankings when found', async () => {
    findVacancyByIdOrCode.mockResolvedValueOnce(null);
    await getVacancyRankingsHandler(req, res);
    expect(errorResponse).toHaveBeenCalledWith(res, 'Vacancy not found.', 404);

    jest.clearAllMocks();
    findVacancyByIdOrCode.mockResolvedValueOnce({ id: 'VAC-001', numericId: 1 });
    applicationModel.findRankedApplicationsByVacancyId.mockResolvedValueOnce([
      { id: 1, dynamicRank: 1, overallScore: 92 },
    ]);

    await getVacancyRankingsHandler(req, res);
    expect(successResponse).toHaveBeenCalledWith(
      res,
      'Ranked applicants retrieved successfully.',
      {
        vacancy: { id: 'VAC-001', numericId: 1 },
        rankings: [{ id: 1, dynamicRank: 1, overallScore: 92 }],
        total: 1,
      }
    );
  });

  test('getMyApplicationsHandler returns candidate applications', async () => {
    candidateModel.findCandidateByUserId.mockResolvedValueOnce({ id: 99 });
    applicationModel.findApplicationsByCandidateId.mockResolvedValueOnce([{ id: 501 }]);

    await getMyApplicationsHandler(req, res);
    expect(successResponse).toHaveBeenCalledWith(
      res,
      'Applications retrieved successfully.',
      { applications: [{ id: 501 }] }
    );
  });
});
