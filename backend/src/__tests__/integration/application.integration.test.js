process.env.JWT_SECRET = 'application-integration-test-secret';

jest.mock('../../models/applicationModel', () => ({
  createApplication: jest.fn(),
  findApplications: jest.fn(),
  findExistingApplication: jest.fn(),
}));

const express = require('express');
const request = require('supertest');
const applicationRoutes = require('../../routes/applicationRoutes');
const model = require('../../models/applicationModel');
const { signToken } = require('../../services/tokenService');

const app = express();
app.use(express.json());
app.use('/applications', applicationRoutes);
const candidateToken = signToken({ id: 12, role: 'candidate' });
const recruiterToken = signToken({ id: 13, role: 'recruiter' });

beforeEach(() => jest.resetAllMocks());

test('requires a candidate account for applications', async () => {
  expect((await request(app).get('/applications')).status).toBe(401);
  expect((await request(app).get('/applications').set('Authorization', `Bearer ${recruiterToken}`)).status).toBe(403);
  expect(model.findApplications).not.toHaveBeenCalled();
});

test('submits using the authenticated candidate and returns the persisted application', async () => {
  const application = { id: 8, vacancyId: 'VAC-123', status: 'applied' };
  model.createApplication.mockResolvedValue(application);
  const response = await request(app).post('/applications')
    .set('Authorization', `Bearer ${candidateToken}`)
    .send({ vacancyId: 'VAC-123', candidateId: 99 });
  expect(response.status).toBe(201);
  expect(response.body.application).toEqual(application);
  expect(model.createApplication).toHaveBeenCalledWith(12, 'VAC-123');
});

test('rejects duplicate and unavailable vacancies', async () => {
  model.createApplication.mockResolvedValue(null);
  model.findExistingApplication.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  const submit = () => request(app).post('/applications')
    .set('Authorization', `Bearer ${candidateToken}`).send({ vacancyId: 'VAC-123' });
  expect((await submit()).status).toBe(409);
  expect((await submit()).status).toBe(404);
  expect((await request(app).post('/applications')
    .set('Authorization', `Bearer ${candidateToken}`).send({})).status).toBe(400);
});

test('only looks up applications for the authenticated candidate', async () => {
  model.findApplications.mockResolvedValueOnce([{ id: 8 }]).mockResolvedValueOnce([]);
  const list = await request(app).get('/applications').set('Authorization', `Bearer ${candidateToken}`);
  expect(list.body.applications).toEqual([{ id: 8 }]);
  const other = await request(app).get('/applications/9').set('Authorization', `Bearer ${candidateToken}`);
  expect(other.status).toBe(404);
  expect(model.findApplications).toHaveBeenNthCalledWith(1, 12);
  expect(model.findApplications).toHaveBeenNthCalledWith(2, 12, '9');
});
