process.env.JWT_SECRET = 'comparison-integration-test-secret';

jest.mock('../../models/candidateModel');
jest.mock('../../services/cvInsightsInput');
jest.mock('../../services/geminiService');

const request = require('supertest');
const app = require('../../app');
const candidateModel = require('../../models/candidateModel');
const { buildCVInsightsInput } = require('../../services/cvInsightsInput');
const { compareCvToJob, generateCVInsights, chatWithCVAssistant } = require('../../services/geminiService');
const { signToken } = require('../../services/tokenService');

const authorization = `Bearer ${signToken({ id: 12, role: 'candidate' })}`;
const endpoint = '/auth/candidate/cvs/5/compare-job';

beforeEach(() => {
  jest.resetAllMocks();
  candidateModel.findCandidateByUserId.mockResolvedValue({ id: 2 });
  candidateModel.findCVById.mockResolvedValue({ id: 5, raw_text: 'Readable CV text' });
  buildCVInsightsInput.mockResolvedValue({ text: 'Readable CV text' });
});

test('preserves authenticated insights and chat routes and existing CV management paths', async () => {
  generateCVInsights.mockResolvedValue({ strengths: [], weaknesses: [] });
  chatWithCVAssistant.mockResolvedValue('CV response');
  for (const prefix of ['/auth', '/cv']) {
    const insights = `${prefix}/candidate/cvs/5/insights`;
    const chat = `${prefix}/candidate/cvs/5/chat`;
    expect((await request(app).get(insights)).status).toBe(401);
    expect((await request(app).post(chat).send({ message: 'Hello' })).status).toBe(401);
    expect((await request(app).get(insights).set('Authorization', authorization)).status).toBe(200);
    const response = await request(app).post(chat).set('Authorization', authorization).send({ message: 'Hello' });
    expect(response.status).toBe(200);
    expect(response.body.reply).toBe('CV response');
  }
  expect((await request(app).get('/auth/candidate/cvs')).status).toBe(401);
});

test('requires authentication and compares the candidate CV with the pasted description', async () => {
  expect((await request(app).post(endpoint).send({ jobDescription: 'Build software with React.' })).status).toBe(401);
  const comparison = { requirements: [{ requirement: 'React', evidence: 'React project', status: 'matched' }] };
  compareCvToJob.mockResolvedValue(comparison);
  const response = await request(app).post(endpoint).set('Authorization', authorization).send({ jobDescription: '  Build software with React.  ' });
  expect(response.status).toBe(200);
  expect(response.body.comparison).toEqual(comparison);
  expect(candidateModel.findCVById).toHaveBeenCalledWith(5, 2);
  expect(compareCvToJob).toHaveBeenCalledWith(expect.objectContaining({
    job: { description: 'Build software with React.' },
  }), expect.any(AbortSignal));
});

test('rejects empty or oversized descriptions and unowned CVs', async () => {
  for (const jobDescription of ['', '   ', 'x'.repeat(15001)]) {
    const response = await request(app).post(endpoint).set('Authorization', authorization).send({ jobDescription });
    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/15000/);
  }
  candidateModel.findCVById.mockResolvedValue(null);
  expect((await request(app).post(endpoint).set('Authorization', authorization).send({ jobDescription: 'React developer' })).status).toBe(404);
  expect(compareCvToJob).not.toHaveBeenCalled();
});

test('accepts a description at the 15000 character limit', async () => {
  compareCvToJob.mockResolvedValue({ requirements: [] });
  const jobDescription = 'x'.repeat(15000);
  const response = await request(app).post(endpoint).set('Authorization', authorization).send({ jobDescription });
  expect(response.status).toBe(200);
  expect(compareCvToJob).toHaveBeenCalledWith(
    expect.objectContaining({ job: { description: jobDescription } }),
    expect.any(AbortSignal)
  );
});

test('propagates extraction failures without fabricating a result', async () => {
  buildCVInsightsInput.mockRejectedValue(Object.assign(new Error('CV text unavailable.'), { status: 422 }));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const response = await request(app).post(endpoint).set('Authorization', authorization).send({ jobDescription: 'React developer' });
    expect(response.status).toBe(422);
    expect(compareCvToJob).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
