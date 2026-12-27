const candidateModel = require("../models/candidateModel");
const { extractTextFromUrl } = require("../services/cvTextService");
const { buildCVInsightsInput } = require("../services/cvInsightsInput");
const { compareCvToJob } = require("../services/geminiService");
const { successResponse, errorResponse } = require("../utils/response");

const compareJob = async (req, res, next) => {
  const cvId = Number(req.params.id);
  const { jobDescription } = req.body || {};
  if (!Number.isSafeInteger(cvId) || cvId <= 0) {
    return errorResponse(res, "Valid CV ID is required.", 400);
  }
  if (typeof jobDescription !== "string" || !jobDescription.trim() || jobDescription.length > 15_000) {
    return errorResponse(res, "Job description must be between 1 and 15000 characters.", 400);
  }

  const abort = new AbortController();
  const timeoutError = Object.assign(new Error("Job comparison timed out. Please try again."), { status: 504 });
  let timer;
  try {
    const work = (async () => {
      const candidate = await candidateModel.findCandidateByUserId(req.user.id);
      abort.signal.throwIfAborted();
      if (!candidate) return errorResponse(res, "Candidate profile not found.", 404);
      const cv = await candidateModel.findCVById(cvId, candidate.id);
      abort.signal.throwIfAborted();
      if (!cv) return errorResponse(res, "CV not found.", 404);
      let text = cv.raw_text;
      if (!text && cv.cv_url) {
        text = await extractTextFromUrl(cv.cv_url, abort.signal);
        abort.signal.throwIfAborted();
        if (text) {
          await candidateModel.updateCVRawText(cv.id, candidate.id, text);
          abort.signal.throwIfAborted();
        }
      }
      const cvInput = await buildCVInsightsInput(text, candidate, null, abort.signal);
      abort.signal.throwIfAborted();
      const comparison = await compareCvToJob({
        cv: cvInput,
        job: { description: jobDescription.trim() },
      }, abort.signal);
      abort.signal.throwIfAborted();
      return successResponse(res, "Job comparison generated successfully.", { comparison });
    })();
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        abort.abort(timeoutError);
        reject(timeoutError);
      }, 45_000);
    });
    return await Promise.race([work, timeout]);
  } catch (error) {
    return next(error);
  } finally {
    clearTimeout(timer);
  }
};

module.exports = { compareJob };
