jest.mock('../../config/db', () => ({
  query: jest.fn(),
}));

const db = require('../../config/db');
const {
  formatVacancyRow,
  createVacancy,
  updateVacancy,
} = require('../../models/vacancyModel');

describe('vacancyModel Unit Tests', () => {
  let mockExecutor;

  beforeEach(() => {
    mockExecutor = {
      query: jest.fn(),
    };
    db.query.mockReset();
    jest.clearAllMocks();
  });

  describe('formatVacancyRow', () => {
    test('formats structured ranking fields and defaults safely', () => {
      const row = {
        id: 5,
        vacancy_code: 'VAC-005',
        title: 'Senior Backend Engineer',
        description: 'API platform',
        department: 'Engineering',
        location: 'Remote',
        work_mode: 'remote',
        job_type: 'full-time',
        experience_level: 'senior',
        openings: 2,
        skills: [{ name: 'Node.js', importance_weight: 5, is_required: true }],
        min_experience_years: '3.5',
        required_education_level: 'Bachelor',
        required_education_field: 'Computer Science',
        project_requirements: 'Microservices, REST APIs',
        certification_requirements: 'AWS Certified',
        skill_weight: '50.00',
        education_weight: '20.00',
        experience_weight: '20.00',
        project_weight: '10.00',
        status: 'published',
        created_at: '2026-12-25T00:00:00.000Z',
        updated_at: '2026-12-25T00:00:00.000Z',
      };

      const formatted = formatVacancyRow(row);

      expect(formatted.id).toBe('VAC-005');
      expect(formatted.min_experience_years).toBe(3.5);
      expect(formatted.required_education_level).toBe('Bachelor');
      expect(formatted.required_education_field).toBe('Computer Science');
      expect(formatted.project_requirements).toBe('Microservices, REST APIs');
      expect(formatted.certification_requirements).toBe('AWS Certified');
      expect(formatted.skill_weight).toBe(50);
      expect(formatted.education_weight).toBe(20);
      expect(formatted.experience_weight).toBe(20);
      expect(formatted.project_weight).toBe(10);
      expect(formatted.skills).toEqual([
        { name: 'Node.js', importance_weight: 5, is_required: true },
      ]);
    });
  });

  describe('createVacancy', () => {
    test('persists structured requirements, weighted skills, and scoring weights including 0 values', async () => {
      mockExecutor.query
        .mockResolvedValueOnce({ rows: [{ vacancy_code: 'VAC-009' }] })
        .mockResolvedValueOnce({
          rows: [
            {
              id: 10,
              vacancy_code: 'VAC-010',
              title: 'Junior Frontend Engineer',
              description: 'React UI development',
              skills: [{ name: 'React.js', importance_weight: 5, is_required: true }],
              min_experience_years: '0.0',
              required_education_level: 'Bachelor',
              required_education_field: 'Software Engineering',
              project_requirements: 'Portfolio App',
              certification_requirements: '',
              skill_weight: '60.00',
              education_weight: '20.00',
              experience_weight: '20.00',
              project_weight: '0.00',
              status: 'published',
              created_at: '2026-12-25T00:00:00.000Z',
              updated_at: '2026-12-25T00:00:00.000Z',
            },
          ],
        });

      const created = await createVacancy(
        {
          title: 'Junior Frontend Engineer',
          description: 'React UI development',
          min_experience_years: 0,
          required_education_level: 'Bachelor',
          required_education_field: 'Software Engineering',
          project_requirements: 'Portfolio App',
          certification_requirements: '',
          skill_weight: 60,
          education_weight: 20,
          experience_weight: 20,
          project_weight: 0,
          skills: [{ name: 'React.js', importance_weight: 5, is_required: true }],
          status: 'published',
        },
        1,
        2,
        mockExecutor
      );

      expect(mockExecutor.query).toHaveBeenCalledTimes(2);
      const insertArgs = mockExecutor.query.mock.calls[1][1];
      expect(insertArgs).toContain('VAC-010');
      expect(insertArgs).toContain(0);
      expect(insertArgs).toContain('Bachelor');
      expect(insertArgs).toContain('Software Engineering');
      expect(insertArgs).toContain(60);
      expect(created.min_experience_years).toBe(0);
      expect(created.project_weight).toBe(0);
    });
  });

  describe('updateVacancy', () => {
    test('updates structured fields including numeric 0', async () => {
      db.query
        .mockResolvedValueOnce({
          rows: [
            {
              id: 10,
              vacancy_code: 'VAC-010',
              title: 'Junior Frontend Engineer',
              status: 'published',
              min_experience_years: 2,
            },
          ],
        })
        .mockResolvedValueOnce({
          rows: [
            {
              id: 10,
              vacancy_code: 'VAC-010',
              title: 'Junior Frontend Engineer',
              status: 'published',
              min_experience_years: 0,
              skill_weight: 50,
              education_weight: 20,
              experience_weight: 20,
              project_weight: 10,
            },
          ],
        });

      const updated = await updateVacancy('VAC-010', {
        min_experience_years: 0,
        required_education_level: 'Diploma',
      });

      const updateSql = db.query.mock.calls[1][0];
      expect(updateSql).toContain('min_experience_years');
      expect(updateSql).toContain('required_education_level');
      expect(updated.min_experience_years).toBe(0);
    });
  });
});
