jest.mock('../../models/candidateModel');
jest.mock('../../services/cvInsightsInput');
jest.mock('../../services/geminiService');
jest.mock('../../utils/response');

const candidateModel = require('../../models/candidateModel');
const { buildCVInsightsInput } = require('../../services/cvInsightsInput');
const { compareCvToJob } = require('../../services/geminiService');
const { successResponse } = require('../../utils/response');
const { compareJob } = require('../../controllers/cvJobComparisonController');

test('times out a slow comparison and ignores a late AI response', async () => {
  jest.useFakeTimers();
  candidateModel.findCandidateByUserId.mockResolvedValue({ id: 2 });
  candidateModel.findCVById.mockResolvedValue({ id: 5, raw_text: 'Readable CV text' });
  buildCVInsightsInput.mockResolvedValue({ text: 'Readable CV text' });
  let finish;
  compareCvToJob.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  const next = jest.fn();
  try {
    const pending = compareJob({ params: { id: '5' }, user: { id: 1 }, body: { jobDescription: 'React developer' } }, {}, next);
    await jest.advanceTimersByTimeAsync(0);
    expect(compareCvToJob).toHaveBeenCalled();
    const signal = compareCvToJob.mock.calls[0][1];
    await jest.advanceTimersByTimeAsync(45_000);
    await pending;
    expect(signal.aborted).toBe(true);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 504 }));
    finish({ requirements: [] });
    await Promise.resolve();
    expect(successResponse).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});
