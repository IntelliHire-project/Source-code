jest.mock('../../models/vacancyModel', () => ({
  createVacancy: jest.fn(),
  findVacancyByIdOrCode: jest.fn(),
  findAllVacancies: jest.fn(),
  updateVacancy: jest.fn(),
  closeVacancy: jest.fn(),
}));

jest.mock('../../models/recruiterModel', () => ({
  findRecruiterByUserId: jest.fn(),
}));

jest.mock('../../utils/response', () => ({
  successResponse: jest.fn((res, message, data, statusCode = 200) =>
    res.status(statusCode).json({ working: true, message, ...data })
  ),
  errorResponse: jest.fn((res, message, statusCode = 400) =>
    res.status(statusCode).json({ working: false, message })
  ),
}));

const {
  createVacancy,
  findVacancyByIdOrCode,
  updateVacancy,
} = require('../../models/vacancyModel');
const { findRecruiterByUserId } = require('../../models/recruiterModel');
const { successResponse, errorResponse } = require('../../utils/response');
const {
  createVacancyHandler,
  updateVacancyHandler,
} = require('../../controllers/vacancyController');

describe('vacancyController Unit Tests', () => {
  let req;
  let res;

  beforeEach(() => {
    req = {
      body: {},
      params: {},
      query: {},
      user: { id: 12, role: 'recruiter' },
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    jest.clearAllMocks();
  });

  describe('createVacancyHandler', () => {
    test('returns 400 when title is missing', async () => {
      req.body = { description: 'Some role' };

      await createVacancyHandler(req, res);

      expect(errorResponse).toHaveBeenCalledWith(res, 'Job title is required.', 400);
      expect(createVacancy).not.toHaveBeenCalled();
    });

    test('allows saving a draft with only a title for backward compatibility', async () => {
      req.body = { jobTitle: 'Draft Role', status: 'draft' };
      findRecruiterByUserId.mockResolvedValueOnce({ id: 7 });
      createVacancy.mockResolvedValueOnce({ id: 'VAC-010', title: 'Draft Role', status: 'draft' });

      await createVacancyHandler(req, res);

      expect(createVacancy).toHaveBeenCalledWith(req.body, 12, 7);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Vacancy created successfully.',
        { vacancy: { id: 'VAC-010', title: 'Draft Role', status: 'draft' } },
        201
      );
    });

    test('returns 400 when published vacancy is missing description', async () => {
      req.body = {
        title: 'Senior Full Stack Engineer',
        status: 'published',
        skills: [{ name: 'React.js', importance_weight: 5, is_required: true }],
      };

      await createVacancyHandler(req, res);

      expect(errorResponse).toHaveBeenCalledWith(res, 'Job description is required.', 400);
      expect(createVacancy).not.toHaveBeenCalled();
    });

    test('returns 400 when published vacancy has no skills', async () => {
      req.body = {
        title: 'Senior Full Stack Engineer',
        description: 'Build scalable web apps.',
        status: 'published',
        skills: [],
      };

      await createVacancyHandler(req, res);

      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'At least one skill requirement is required.',
        400
      );
      expect(createVacancy).not.toHaveBeenCalled();
    });

    test('returns 400 on duplicate skill names (case-insensitive)', async () => {
      req.body = {
        title: 'Senior Full Stack Engineer',
        description: 'Build scalable web apps.',
        status: 'published',
        skills: [
          { name: 'React.js', importance_weight: 5, is_required: true },
          { name: 'react.js', importance_weight: 3, is_required: false },
        ],
      };

      await createVacancyHandler(req, res);

      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'Duplicate skill detected: "react.js".',
        400
      );
      expect(createVacancy).not.toHaveBeenCalled();
    });

    test('returns 400 when criterion weights do not sum to 100%', async () => {
      req.body = {
        title: 'Senior Full Stack Engineer',
        description: 'Build scalable web apps.',
        status: 'published',
        skill_weight: 40,
        education_weight: 20,
        experience_weight: 20,
        project_weight: 10,
        skills: [{ name: 'React.js', importance_weight: 5, is_required: true }],
      };

      await createVacancyHandler(req, res);

      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'Criterion scoring weights must sum to exactly 100%.',
        400
      );
      expect(createVacancy).not.toHaveBeenCalled();
    });

    test('returns 400 when min_experience_years is negative or education level is invalid', async () => {
      req.body = {
        title: 'Backend Engineer',
        description: 'Node.js APIs',
        status: 'published',
        min_experience_years: -1,
        skills: [{ name: 'Node.js', importance_weight: 5, is_required: true }],
      };

      await createVacancyHandler(req, res);
      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'Minimum experience years must be 0 or greater.',
        400
      );

      jest.clearAllMocks();
      req.body = {
        title: 'Backend Engineer',
        description: 'Node.js APIs',
        status: 'published',
        min_experience_years: 2,
        required_education_level: 'HighSchool',
        skills: [{ name: 'Node.js', importance_weight: 5, is_required: true }],
      };

      await createVacancyHandler(req, res);
      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'Required education level must be one of: Bachelor, Master, PhD, Diploma, None.',
        400
      );
    });

    test('creates published vacancy with structured payload and returns 201', async () => {
      req.body = {
        title: 'Senior Full Stack Engineer',
        description: 'Build and maintain core services.',
        min_experience_years: 3,
        required_education_level: 'Bachelor',
        required_education_field: 'Computer Science',
        project_requirements: 'Microservices, REST APIs, Payment Gateway',
        certification_requirements: 'AWS Certified, CKA',
        skill_weight: 50,
        education_weight: 20,
        experience_weight: 20,
        project_weight: 10,
        skills: [{ name: 'React.js', importance_weight: 5, is_required: true }],
        status: 'published',
      };

      findRecruiterByUserId.mockResolvedValueOnce({ id: 9 });
      createVacancy.mockResolvedValueOnce({ id: 'VAC-011', ...req.body });

      await createVacancyHandler(req, res);

      expect(createVacancy).toHaveBeenCalledWith(req.body, 12, 9);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Vacancy created successfully.',
        { vacancy: { id: 'VAC-011', ...req.body } },
        201
      );
    });
  });

  describe('updateVacancyHandler', () => {
    test('validates partial weight updates against existing weights', async () => {
      req.params = { id: 'VAC-011' };
      req.body = { skill_weight: 60 };
      findVacancyByIdOrCode.mockResolvedValueOnce({
        id: 'VAC-011',
        numericId: 11,
        status: 'published',
        description: 'Existing desc',
        skills: [{ name: 'React.js', importance_weight: 5, is_required: true }],
        skill_weight: 50,
        education_weight: 20,
        experience_weight: 20,
        project_weight: 10,
      });

      await updateVacancyHandler(req, res);

      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'Criterion scoring weights must sum to exactly 100%.',
        400
      );
      expect(updateVacancy).not.toHaveBeenCalled();
    });
  });
});
