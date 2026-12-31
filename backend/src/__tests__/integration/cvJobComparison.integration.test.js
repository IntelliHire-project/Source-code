// Exercise Express routes with a test token and mocked persistence and AI services.
process.env.JWT_SECRET = 'comparison-integration-test-secret';

jest.mock('../../models/candidateModel');
jest.mock('../../services/cvInsightsInput');
jest.mock('../../services/geminiService');

const request = require('supertest');
const app = require('../../app');
const candidateModel = require('../../models/candidateModel');
const { buildCVInsightsInput, extractCVSkills } = require('../../services/cvInsightsInput');
const { generateCVInsights, chatWithCVAssistant } = require('../../services/geminiService');
const { signToken } = require('../../services/tokenService');

const authorization = `Bearer ${signToken({ id: 12, role: 'candidate' })}`;
const skillsEndpoint = '/auth/candidate/cvs/active/skills';

beforeEach(() => {
  jest.resetAllMocks();
  candidateModel.findCandidateByUserId.mockResolvedValue({ id: 2 });
  candidateModel.findCVById.mockResolvedValue({ id: 5, raw_text: 'Readable CV text' });
  candidateModel.findActiveCVSkillsCache.mockResolvedValue({ skills_cache: null });
  candidateModel.saveActiveCVSkillsCache.mockResolvedValue({ id: 5 });
  buildCVInsightsInput.mockResolvedValue({ text: 'Readable CV text' });
});

test('preserves authenticated insights and chat routes and existing CV management paths', async () => {
  generateCVInsights.mockResolvedValue({ weaknesses: [], suggestions: [] });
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

test('does not expose the retired job-description comparison route', async () => {
  for (const prefix of ['/auth', '/cv']) {
    const response = await request(app).post(`${prefix}/candidate/cvs/5/compare-job`)
      .set('Authorization', authorization).send({ jobDescription: 'React developer' });
    expect(response.status).toBe(404);
  }
});

test('returns only the authenticated candidate active CV and extracted skills', async () => {
  // The endpoint returns the CV identity and skills, never its raw text.
  expect((await request(app).get(skillsEndpoint)).status).toBe(401);
  candidateModel.findCandidateByUserId.mockResolvedValue({
    id: 2, activeCv: { id: 5, cv_name: 'Resume.pdf', raw_text: 'Readable CV text with React experience' },
  });
  extractCVSkills.mockResolvedValue(['React', 'Python']);
  const response = await request(app).get(skillsEndpoint).set('Authorization', authorization);
  expect(response.status).toBe(200);
  expect(response.body.activeCV).toEqual({ id: 5, name: 'Resume.pdf' });
  expect(response.body.skills).toEqual(['React', 'Python']);
  expect(response.body).not.toHaveProperty('raw_text');
  expect(candidateModel.findCandidateByUserId).toHaveBeenCalledWith(12);
  expect(extractCVSkills).toHaveBeenCalledWith('Readable CV text with React experience', expect.any(AbortSignal));
  expect(candidateModel.saveActiveCVSkillsCache).toHaveBeenCalledWith(
    5, 2, null, 'Readable CV text with React experience', { version: 1, skills: ['React', 'Python'] }
  );
});

test('reuses the cached skills for the active CV on later requests', async () => {
  // Simulate persistence across two requests and check that NLP runs only once.
  const rawText = 'Readable CV text with React experience';
  candidateModel.findCandidateByUserId.mockResolvedValue({ id: 2, activeCv: { id: 5, cv_name: 'Resume.pdf', raw_text: rawText } });
  let cache = null;
  candidateModel.findActiveCVSkillsCache.mockImplementation(async () => ({ skills_cache: cache }));
  candidateModel.saveActiveCVSkillsCache.mockImplementation(async (id, candidateId, url, text, value) => {
    cache = value;
    return { id };
  });
  extractCVSkills.mockResolvedValue(['React']);

  const first = await request(app).get(skillsEndpoint).set('Authorization', authorization);
  const second = await request(app).get(skillsEndpoint).set('Authorization', authorization);
  expect(first.body.skills).toEqual(['React']);
  expect(second.body.skills).toEqual(['React']);
  expect(extractCVSkills).toHaveBeenCalledTimes(1);
  expect(candidateModel.saveActiveCVSkillsCache).toHaveBeenCalledTimes(1);
});

test('uses a cached empty list without running extraction again', async () => {
  // An empty successful extraction is still a valid cached result.
  candidateModel.findCandidateByUserId.mockResolvedValue({ id: 2, activeCv: { id: 5, cv_name: 'CV.pdf', raw_text: 'CV text' } });
  candidateModel.findActiveCVSkillsCache.mockResolvedValue({ skills_cache: { version: 1, skills: [] } });
  const response = await request(app).get(skillsEndpoint).set('Authorization', authorization);
  expect(response.status).toBe(200);
  expect(response.body.skills).toEqual([]);
  expect(extractCVSkills).not.toHaveBeenCalled();
});

test('keeps separate caches when switching between active CVs', async () => {
  // Switching back to a CV should reuse that CV's own cached skills.
  const firstCV = { id: 5, cv_name: 'First.pdf', raw_text: 'First CV text' };
  const secondCV = { id: 6, cv_name: 'Second.pdf', raw_text: 'Second CV text' };
  candidateModel.findCandidateByUserId
    .mockResolvedValueOnce({ id: 2, activeCv: firstCV })
    .mockResolvedValueOnce({ id: 2, activeCv: secondCV })
    .mockResolvedValueOnce({ id: 2, activeCv: firstCV });
  const caches = new Map();
  candidateModel.findActiveCVSkillsCache.mockImplementation(async (id) => ({ skills_cache: caches.get(id) || null }));
  candidateModel.saveActiveCVSkillsCache.mockImplementation(async (id, candidateId, url, text, value) => {
    caches.set(id, value);
    return { id };
  });
  extractCVSkills.mockResolvedValueOnce(['React']).mockResolvedValueOnce(['Python']);

  const first = await request(app).get(skillsEndpoint).set('Authorization', authorization);
  const second = await request(app).get(skillsEndpoint).set('Authorization', authorization);
  const firstAgain = await request(app).get(skillsEndpoint).set('Authorization', authorization);
  expect(first.body.skills).toEqual(['React']);
  expect(second.body.skills).toEqual(['Python']);
  expect(firstAgain.body.skills).toEqual(['React']);
  expect(extractCVSkills).toHaveBeenCalledTimes(2);
});

// A stale CV snapshot must not be used before or after extraction.
test('reports when the active CV changes before the cache is read', async () => {
  candidateModel.findCandidateByUserId.mockResolvedValue({ id: 2, activeCv: { id: 5, cv_name: 'CV.pdf', raw_text: 'CV text' } });
  candidateModel.findActiveCVSkillsCache.mockResolvedValue(null);
  const response = await request(app).get(skillsEndpoint).set('Authorization', authorization);
  expect(response.status).toBe(409);
  expect(extractCVSkills).not.toHaveBeenCalled();
});

test('does not return or cache skills when the active CV changes during extraction', async () => {
  candidateModel.findCandidateByUserId.mockResolvedValue({ id: 2, activeCv: { id: 5, cv_name: 'CV.pdf', raw_text: 'CV text' } });
  extractCVSkills.mockResolvedValue(['React']);
  candidateModel.saveActiveCVSkillsCache.mockResolvedValue(null);
  const response = await request(app).get(skillsEndpoint).set('Authorization', authorization);
  expect(response.status).toBe(409);
  expect(response.body).not.toHaveProperty('skills');
});

test('regenerates a cache from an older extraction version', async () => {
  // Old cache formats must be replaced with results from the current extractor.
  candidateModel.findCandidateByUserId.mockResolvedValue({ id: 2, activeCv: { id: 5, cv_name: 'CV.pdf', raw_text: 'CV text' } });
  candidateModel.findActiveCVSkillsCache.mockResolvedValue({ skills_cache: { version: 0, skills: ['Old'] } });
  extractCVSkills.mockResolvedValue(['React']);
  const response = await request(app).get(skillsEndpoint).set('Authorization', authorization);
  expect(response.status).toBe(200);
  expect(response.body.skills).toEqual(['React']);
  expect(candidateModel.saveActiveCVSkillsCache).toHaveBeenCalledWith(
    5, 2, null, 'CV text', { version: 1, skills: ['React'] }
  );
});

test('returns a distinct no-active-CV state and reports extraction failures', async () => {
  // No active CV is different from an extraction failure; neither saves a cache.
  candidateModel.findCandidateByUserId.mockResolvedValue({ id: 2, activeCv: null });
  const empty = await request(app).get(skillsEndpoint).set('Authorization', authorization);
  expect(empty.status).toBe(200);
  expect(empty.body.activeCV).toBeNull();
  expect(extractCVSkills).not.toHaveBeenCalled();
  expect(candidateModel.findActiveCVSkillsCache).not.toHaveBeenCalled();

  candidateModel.findCandidateByUserId.mockResolvedValue({ id: 2, activeCv: { id: 5, cv_name: 'CV.pdf', raw_text: 'some text' } });
  extractCVSkills.mockRejectedValue(Object.assign(new Error('Extraction unavailable.'), { status: 503 }));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const failed = await request(app).get(skillsEndpoint).set('Authorization', authorization);
    expect(failed.status).toBe(503);
    expect(failed.body.message).toBe('Extraction unavailable.');
    expect(failed.body).not.toHaveProperty('skills');
    expect(candidateModel.saveActiveCVSkillsCache).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
