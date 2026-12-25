// Exercise the real HTTP routes and authorization while isolating database access with mocks.
process.env.JWT_SECRET = 'application-integration-test-secret';

jest.mock('../../models/applicationModel', () => ({
  upsertApplicationWithScore: jest.fn(),
  findRankedApplicationsByVacancyId: jest.fn(),
  findApplicationsByCandidateId: jest.fn(),
}));
jest.mock('../../models/candidateModel', () => ({
  findCandidateByUserId: jest.fn(),
}));
jest.mock('../../models/vacancyModel', () => ({
  findVacancyByIdOrCode: jest.fn(),
}));

const express = require('express');
const request = require('supertest');
const applicationRoutes = require('../../routes/applicationRoutes');
const vacancyRoutes = require('../../routes/vacancyRoutes');
const applicationModel = require('../../models/applicationModel');
const candidateModel = require('../../models/candidateModel');
const vacancyModel = require('../../models/vacancyModel');
const { signToken } = require('../../services/tokenService');

const app = express();
app.use(express.json());
app.use('/applications', applicationRoutes);
app.use('/vacancies', vacancyRoutes);
const candidateToken = signToken({ id: 12, role: 'candidate' });
const recruiterToken = signToken({ id: 13, role: 'recruiter' });
const auth = `Bearer ${candidateToken}`;

beforeEach(() => {
  jest.resetAllMocks();
  vacancyModel.findVacancyByIdOrCode.mockResolvedValue({
    numericId: 1, status: 'published', skills: [],
  });
  candidateModel.findCandidateByUserId.mockResolvedValue({
    id: 99, activeCv: { id: 7, raw_text: '' }, cvs: [{ id: 7, raw_text: '' }],
  });
});

test('requires a candidate account for applications', async () => {
  expect((await request(app).get('/applications/my')).status).toBe(401);
  expect((await request(app).get('/applications/my').set('Authorization', `Bearer ${recruiterToken}`)).status).toBe(403);
  expect((await request(app).post('/vacancies/VAC-123/apply').set('Authorization', `Bearer ${recruiterToken}`)).status).toBe(403);
});

test('submits the owned CV and rejects a repeat submission', async () => {
  // The second insert returning no row represents the database duplicate guard.
  applicationModel.upsertApplicationWithScore.mockResolvedValueOnce({ id: 8 }).mockResolvedValueOnce(null);
  const submit = () => request(app).post('/vacancies/VAC-123/apply')
    .set('Authorization', auth).send({ cvId: 7 });
  expect((await submit()).status).toBe(201);
  expect(applicationModel.upsertApplicationWithScore).toHaveBeenCalledWith(
    expect.objectContaining({ candidate_id: 99, vacancy_id: 1, cv_id: 7 })
  );
  expect((await submit()).status).toBe(409);
});

test('scopes application list and details to the authenticated candidate', async () => {
  // Both endpoints must use the candidate resolved from the token, including detail lookups.
  applicationModel.findApplicationsByCandidateId.mockResolvedValueOnce([{ id: 8 }]).mockResolvedValueOnce([]);
  const list = await request(app).get('/applications/my').set('Authorization', auth);
  expect(list.body.applications).toEqual([{ id: 8 }]);
  const other = await request(app).get('/applications/9').set('Authorization', auth);
  expect(other.status).toBe(404);
  expect(candidateModel.findCandidateByUserId).toHaveBeenCalledWith(12);
  expect(applicationModel.findApplicationsByCandidateId).toHaveBeenNthCalledWith(1, 99);
  expect(applicationModel.findApplicationsByCandidateId).toHaveBeenNthCalledWith(2, 99, '9');
});
