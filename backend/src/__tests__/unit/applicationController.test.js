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
  updateApplicationStatus: jest.fn(),
  updateApplicationScores: jest.fn(),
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
  updateApplicationStatusHandler,
  recalculateVacancyRankingsHandler,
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
      status: 'published',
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

  // Different CV contents make it possible to detect accidental use of the active profile.
  test('uses the selected CV rather than the active CV profile', async () => {
    findVacancyByIdOrCode.mockResolvedValue({
      numericId: 1, status: 'published', skills: ['Python', 'React.js'],
    });
    candidateModel.findCandidateByUserId.mockResolvedValue({
      id: 99,
      skills: ['React.js'],
      activeCv: { id: 7, raw_text: 'React.js' },
      cvs: [{ id: 8, cv_name: 'Other.pdf', raw_text: 'Skills\nPython' }],
    });
    applicationModel.upsertApplicationWithScore.mockResolvedValue({ id: 501 });
    req.body.cvId = 8;

    await applyToVacancyHandler(req, res);
    expect(applicationModel.upsertApplicationWithScore).toHaveBeenCalledWith(
      expect.objectContaining({
        cv_id: 8,
        matched_skills: ['Python'],
        missing_required_skills: ['React.js'],
      })
    );
  });

  // Draft jobs and missing or unowned CVs must not reach the application insert.
  test('requires a valid owned CV and rejects unavailable jobs', async () => {
    findVacancyByIdOrCode.mockResolvedValueOnce({ numericId: 1, status: 'draft' })
      .mockResolvedValue({ numericId: 1, status: 'published' });
    await applyToVacancyHandler(req, res);
    expect(errorResponse).toHaveBeenCalledWith(res, 'Vacancy not found.', 404);
    candidateModel.findCandidateByUserId.mockResolvedValue({ id: 99, cvs: [], activeCv: null });
    await applyToVacancyHandler(req, res);
    expect(errorResponse).toHaveBeenCalledWith(res, 'Select a CV before applying.', 400);
    req.body.cvId = 8;
    await applyToVacancyHandler(req, res);
    expect(errorResponse).toHaveBeenCalledWith(res, 'Selected CV was not found for your account.', 404);
    expect(applicationModel.upsertApplicationWithScore).not.toHaveBeenCalled();
  });

  // A failed insert for a still-published job is reported as an existing application.
  test('rejects duplicate submissions', async () => {
    findVacancyByIdOrCode.mockResolvedValue({ numericId: 1, status: 'published' });
    candidateModel.findCandidateByUserId.mockResolvedValue({
      id: 99, activeCv: { id: 7, raw_text: '' }, cvs: [{ id: 7, raw_text: '' }],
    });
    applicationModel.upsertApplicationWithScore.mockResolvedValue(null);
    await applyToVacancyHandler(req, res);
    expect(errorResponse).toHaveBeenCalledWith(res, 'You have already applied for this job.', 409);
  });

  // Missing archived-CV text must not silently fall back to another CV's profile.
  test('does not score a different CV using the active profile when its text is missing', async () => {
    findVacancyByIdOrCode.mockResolvedValue({ numericId: 1, status: 'published' });
    candidateModel.findCandidateByUserId.mockResolvedValue({
      id: 99, activeCv: { id: 7 }, cvs: [{ id: 8, raw_text: '' }],
    });
    req.body.cvId = 8;
    await applyToVacancyHandler(req, res);
    expect(errorResponse).toHaveBeenCalledWith(
      res, 'This CV has no extracted text. Please upload it again before applying.', 400
    );
    expect(applicationModel.upsertApplicationWithScore).not.toHaveBeenCalled();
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

  test('updateApplicationStatusHandler validates status and updates application', async () => {
    req.params = { id: 'VAC-001', applicationId: '501' };
    req.body = { status: 'invalid' };
    await updateApplicationStatusHandler(req, res);
    expect(errorResponse).toHaveBeenCalledWith(
      res,
      'Status must be applied, shortlisted, or rejected.',
      400
    );

    jest.clearAllMocks();
    req.body = { status: 'shortlisted' };
    findVacancyByIdOrCode.mockResolvedValueOnce({ id: 'VAC-001', numericId: 1 });
    applicationModel.updateApplicationStatus.mockResolvedValueOnce({
      id: 501,
      status: 'shortlisted',
    });

    await updateApplicationStatusHandler(req, res);
    expect(applicationModel.updateApplicationStatus).toHaveBeenCalledWith(1, 501, 'shortlisted');
    expect(successResponse).toHaveBeenCalledWith(
      res,
      'Application status updated successfully.',
      { application: { id: 501, status: 'shortlisted' } }
    );
  });

  test('recalculateVacancyRankingsHandler re-scores applications and returns updated rankings', async () => {
    req.params = { id: 'VAC-001' };
    const vacancy = {
      id: 'VAC-001',
      numericId: 1,
      skill_weight: 50,
      education_weight: 20,
      experience_weight: 20,
      project_weight: 10,
      min_experience_years: 0,
      required_education_level: 'None',
      skills: [{ name: 'React.js', importance_weight: 5, is_required: true }],
    };
    findVacancyByIdOrCode.mockResolvedValueOnce(vacancy);
    applicationModel.findRankedApplicationsByVacancyId
      .mockResolvedValueOnce([
        {
          applicationId: 501,
          extractedData: { skills: ['React.js'], education: [], experience: [] },
          rawText: 'React.js',
        },
      ])
      .mockResolvedValueOnce([
        { applicationId: 501, dynamicRank: 1, overallScore: 100 },
      ]);
    applicationModel.updateApplicationScores.mockResolvedValueOnce({ applicationId: 501 });

    await recalculateVacancyRankingsHandler(req, res);

    expect(applicationModel.updateApplicationScores).toHaveBeenCalledWith(
      501,
      expect.objectContaining({ overallScore: 100 })
    );
    expect(successResponse).toHaveBeenCalledWith(
      res,
      'Rankings recalculated successfully.',
      {
        vacancy,
        rankings: [{ applicationId: 501, dynamicRank: 1, overallScore: 100 }],
        total: 1,
      }
    );
  });
});
