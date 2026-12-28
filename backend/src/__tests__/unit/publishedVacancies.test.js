jest.mock('../../models/vacancyModel', () => ({
  findAllVacancies: jest.fn(),
  findVacancyByIdOrCode: jest.fn(),
}));
jest.mock('../../models/recruiterModel', () => ({}));

const express = require('express');
const request = require('supertest');
const { findAllVacancies, findVacancyByIdOrCode } = require('../../models/vacancyModel');
const vacancyRoutes = require('../../routes/vacancyRoutes');

const app = express();
app.use('/vacancies', vacancyRoutes);

// Exercise the real routes and controllers while isolating database access.
describe('published vacancies', () => {
  test('lists only published vacancies and omits recruiter-only fields', async () => {
    findAllVacancies.mockResolvedValue({
      vacancies: [{
        id: 'VAC-123', title: 'Engineer', company: 'Acme', status: 'published',
        skills: ['React'], activityLog: ['private'], recruiterId: 7,
      }],
      total: 25,
    });

    // A caller cannot override the public endpoint's published-only filter.
    const response = await request(app).get('/vacancies/published')
      .query({ status: 'draft', search: 'react', jobType: 'full-time', page: 2, limit: 10 });

    expect(response.status).toBe(200);
    expect(findAllVacancies).toHaveBeenCalledWith(expect.objectContaining({
      status: 'published', search: 'react', jobType: 'full-time', limit: 10, offset: 10,
    }));
    expect(response.body.totalPages).toBe(3);
    expect(response.body.vacancies).toEqual([{
      id: 'VAC-123', title: 'Engineer', company: 'Acme', skills: ['React'],
    }]);
  });

  test.each(['draft', 'pending', 'closed'])('does not expose %s vacancy details', async (status) => {
    findVacancyByIdOrCode.mockResolvedValue({ id: 'VAC-123', status });
    const response = await request(app).get('/vacancies/published/VAC-123');
    expect(response.status).toBe(404);
    expect(response.body.vacancy).toBeUndefined();
  });

  test('returns published vacancy details', async () => {
    findVacancyByIdOrCode.mockResolvedValue({
      id: 'VAC-123', title: 'Engineer', status: 'published', description: 'Build things', panels: ['private'],
    });
    const response = await request(app).get('/vacancies/published/VAC-123');
    expect(response.status).toBe(200);
    expect(response.body.vacancy).toEqual({ id: 'VAC-123', title: 'Engineer', description: 'Build things' });
  });
});
