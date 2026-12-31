jest.mock('../../models/candidateModel');
jest.mock('../../services/cvInsightsInput');
jest.mock('../../services/cvTextService');
jest.mock('../../utils/response');

const candidateModel = require('../../models/candidateModel');
const { extractCVSkills } = require('../../services/cvInsightsInput');
const { extractTextFromUrl } = require('../../services/cvTextService');
const { successResponse, errorResponse } = require('../../utils/response');
const { getActiveCVSkills } = require('../../controllers/cvJobComparisonController');

const candidateWith = (cv) => ({ id: 2, activeCv: { id: 5, cv_name: 'CV.pdf', ...cv } });

beforeEach(() => jest.resetAllMocks());

test('times out skill extraction and ignores a late result', async () => {
  // Keep NLP pending until after the timeout to verify no response or cache is written.
  jest.useFakeTimers();
  candidateModel.findCandidateByUserId.mockResolvedValue(candidateWith({ raw_text: 'Readable CV text' }));
  candidateModel.findActiveCVSkillsCache.mockResolvedValue({ skills_cache: null });
  let finish;
  extractCVSkills.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  const next = jest.fn();
  try {
    const pending = getActiveCVSkills({ user: { id: 1 } }, {}, next);
    await jest.advanceTimersByTimeAsync(0);
    const signal = extractCVSkills.mock.calls[0][1];
    await jest.advanceTimersByTimeAsync(30_000);
    await pending;
    expect(signal.aborted).toBe(true);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 504 }));
    finish(['React']);
    await Promise.resolve();
    expect(successResponse).not.toHaveBeenCalled();
    expect(candidateModel.saveActiveCVSkillsCache).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

test('returns 404 without reading a cache when the candidate profile is missing', async () => {
  candidateModel.findCandidateByUserId.mockResolvedValue(null);
  await getActiveCVSkills({ user: { id: 1 } }, {}, jest.fn());
  expect(errorResponse).toHaveBeenCalledWith({}, 'Candidate profile not found.', 404);
  expect(candidateModel.findActiveCVSkillsCache).not.toHaveBeenCalled();
});

test('downloads the PDF text when none is saved and caches against that CV snapshot', async () => {
  candidateModel.findCandidateByUserId.mockResolvedValue(candidateWith({ raw_text: null, cv_url: 'cv-url' }));
  candidateModel.findActiveCVSkillsCache.mockResolvedValue({ skills_cache: null });
  candidateModel.saveActiveCVSkillsCache.mockResolvedValue({ id: 5 });
  extractTextFromUrl.mockResolvedValue('Downloaded CV text');
  extractCVSkills.mockResolvedValue(['SQL']);
  await getActiveCVSkills({ user: { id: 1 } }, {}, jest.fn());
  expect(extractTextFromUrl).toHaveBeenCalledWith('cv-url', expect.any(AbortSignal));
  expect(extractCVSkills).toHaveBeenCalledWith('Downloaded CV text', expect.any(AbortSignal));
  // The cache is keyed on the stored (null) text, not the downloaded text.
  expect(candidateModel.saveActiveCVSkillsCache).toHaveBeenCalledWith(
    5, 2, 'cv-url', null, { version: 1, skills: ['SQL'] }
  );
});

test.each([
  ['a non-array', 'React'],
  ['non-text entries', [1]],
  ['blank entries', ['  ']],
])('extracts again when the cached skills contain %s', async (_, skills) => {
  candidateModel.findCandidateByUserId.mockResolvedValue(candidateWith({ raw_text: 'CV text' }));
  candidateModel.findActiveCVSkillsCache.mockResolvedValue({ skills_cache: { version: 1, skills } });
  candidateModel.saveActiveCVSkillsCache.mockResolvedValue({ id: 5 });
  extractCVSkills.mockResolvedValue(['React']);
  const log = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await getActiveCVSkills({ user: { id: 1 } }, {}, jest.fn());
    expect(log).toHaveBeenCalledWith('Ignoring invalid cached CV skills.');
    expect(successResponse).toHaveBeenCalledWith({}, expect.any(String), {
      activeCV: { id: 5, name: 'CV.pdf' }, skills: ['React'],
    });
  } finally {
    log.mockRestore();
  }
});

test('passes database failures to the error handler', async () => {
  const error = new Error('Database unavailable');
  candidateModel.findCandidateByUserId.mockRejectedValue(error);
  const next = jest.fn();
  await getActiveCVSkills({ user: { id: 1 } }, {}, next);
  expect(next).toHaveBeenCalledWith(error);
});
