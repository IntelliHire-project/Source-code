const candidateModel = require("../models/candidateModel");
const { extractTextFromUrl } = require("../services/cvTextService");
const { extractCVSkills } = require("../services/cvInsightsInput");
const { successResponse, errorResponse } = require("../utils/response");

// Increment when extraction changes make previously cached skills obsolete.
const SKILLS_CACHE_VERSION = 1;

/**
 Provides the active CV's extracted skills for the job detail comparison.
 The existing NLP service extracts the skills; the frontend compares their
 Names with the job's target skills. Successful results are cached per CV;
 this handler does not call Gemini.
 */
const getActiveCVSkills = async (req, res, next) => {
  const abort = new AbortController();
  const timeoutError = Object.assign(new Error("CV skill extraction timed out. Please try again."), { status: 504 });
  let timer;
  try {
    const work = (async () => {
      // The authenticated user determines which candidate and CVs can be read.
      const candidate = await candidateModel.findCandidateByUserId(req.user.id);
      abort.signal.throwIfAborted();
      if (!candidate) return errorResponse(res, "Candidate profile not found.", 404);

      // Select the active CV on the server; no active CV is a separate state,
      // not a claim that the candidate has no skills.
      const cv = candidate.activeCv;
      if (!cv) return successResponse(res, "No active CV.", { activeCV: null, skills: [] });

      const cvUrl = cv.cv_url ?? null;
      const rawText = cv.raw_text ?? null;
      const current = await candidateModel.findActiveCVSkillsCache(cv.id, candidate.id, cvUrl, rawText);
      abort.signal.throwIfAborted();
      if (!current) {
        return errorResponse(res, "Active CV changed. Please try again.", 409);
      }

      // Reuse a valid cache, including an empty skill list, for this CV.
      const cache = current.skills_cache;
      if (cache?.version === SKILLS_CACHE_VERSION &&
          Array.isArray(cache.skills) &&
          cache.skills.every((skill) => typeof skill === "string" && skill.trim())) {
        return successResponse(res, "CV skills retrieved successfully.", {
          activeCV: { id: cv.id, name: cv.cv_name },
          skills: cache.skills,
        });
      }
      if (cache && cache.version === SKILLS_CACHE_VERSION) {
        console.warn("Ignoring invalid cached CV skills.");
      }

      // Reuse saved text when available; otherwise download and parse the PDF.
      let text = cv.raw_text;
      if (!text && cv.cv_url) {
        text = await extractTextFromUrl(cv.cv_url, abort.signal);
        abort.signal.throwIfAborted();
      }

      // Extract and validate skill names. Store them only if the same CV and
      // text are still active; replacement or CV switching requires a retry.
      const skills = await extractCVSkills(text, abort.signal);
      abort.signal.throwIfAborted();
      const saved = await candidateModel.saveActiveCVSkillsCache(
        cv.id, candidate.id, cvUrl, rawText, { version: SKILLS_CACHE_VERSION, skills }
      );
      abort.signal.throwIfAborted();
      if (!saved) {
        return errorResponse(res, "Active CV changed. Please try again.", 409);
      }
      // Return CV identification and skills, but never the full CV text.
      return successResponse(res, "CV skills extracted successfully.", {
        activeCV: { id: cv.id, name: cv.cv_name },
        skills,
      });
    })();
    // Race the complete request against a 30-second limit. The signal cancels
    // supported downstream operations, and the checks above prevent late results
    // from sending a second response even if an operation cannot be cancelled.
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        abort.abort(timeoutError);
        reject(timeoutError);
      }, 30_000);
    });
    return await Promise.race([work, timeout]);
  } catch (error) {
    return next(error);
  } finally {
    // Clear the timer whether the request succeeds, fails, or times out.
    clearTimeout(timer);
  }
};

module.exports = { getActiveCVSkills };
