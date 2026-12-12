jest.mock('../../config/db', () => ({ query: jest.fn() }));
const db = require('../../config/db');
const { findAllVacancies } = require('../../models/vacancyModel');

test('searches published vacancies and returns the recruiter company', async () => {
  // The model executes a count query followed by the paginated results query.
  db.query
    .mockResolvedValueOnce({ rows: [{ total: '1' }] })
    .mockResolvedValueOnce({ rows: [{
      id: 1, vacancy_code: 'VAC-001', title: 'Engineer', company_name: 'Acme',
      status: 'published', skills: ['React'],
    }] });

  const result = await findAllVacancies({
    status: 'published', search: 'React', jobType: 'full-time',
    experienceLevel: 'junior', location: 'remote', searchCompanyAndSkills: true, limit: 10, offset: 20,
  });

  // Verify that both queries share the filters before pagination is applied.
  const [countSql, countValues] = db.query.mock.calls[0];
  const [listSql, listValues] = db.query.mock.calls[1];
  expect(countSql).toContain('LEFT JOIN recruiters r');
  expect(countSql).toContain('LOWER(v.status)');
  expect(countSql).toContain('LOWER(v.job_type)');
  expect(countSql).toContain('LOWER(v.experience_level)');
  expect(countSql).toContain('LOWER(v.work_mode)');
  expect(countSql).toContain('r.company_name');
  expect(countSql).toContain('v.skills::text');
  expect(countValues).toEqual(['published', 'full-time', 'junior', '%remote%', '%react%']);
  expect(listSql).toContain('LIMIT $6 OFFSET $7');
  expect(listValues).toEqual([...countValues, 10, 20]);
  expect(result.total).toBe(1);
  expect(result.vacancies[0]).toEqual(expect.objectContaining({ id: 'VAC-001', company: 'Acme' }));
});

test('excludes the candidate applications in both the count and paginated query', async () => {
  db.query.mockReset();
  db.query.mockResolvedValueOnce({ rows: [{ total: '0' }] }).mockResolvedValueOnce({ rows: [] });
  await findAllVacancies({ status: 'published', excludeAppliedByUserId: 12, limit: 10, offset: 0 });

  const [countSql, countValues] = db.query.mock.calls[0];
  const [listSql, listValues] = db.query.mock.calls[1];
  expect(countSql).toContain('a.vacancy_id = v.id AND c.user_id = $1');
  expect(listSql).toContain('a.vacancy_id = v.id AND c.user_id = $1');
  expect(countValues).toEqual([12, 'published']);
  expect(listValues).toEqual([12, 'published', 10, 0]);
});
