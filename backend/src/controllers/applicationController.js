const { createApplication, findApplications, findExistingApplication } = require('../models/applicationModel');
const { successResponse, errorResponse } = require('../utils/response');

const createApplicationHandler = async (req, res) => {
  const { vacancyId } = req.body || {};
  if (typeof vacancyId !== 'string' || !vacancyId.trim()) {
    return errorResponse(res, 'Vacancy ID is required.', 400);
  }

  try {
    const application = await createApplication(req.user.id, vacancyId.trim());
    if (application) {
      return successResponse(res, 'Application submitted successfully.', { application }, 201);
    }
    // A missing insert can mean either a duplicate or an unavailable job/profile.
    if (await findExistingApplication(req.user.id, vacancyId.trim())) {
      return errorResponse(res, 'You have already applied for this job.', 409);
    }
    return errorResponse(res, 'Job is unavailable or your candidate profile was not found.', 404);
  } catch (error) {
    console.error('Error submitting application:', error);
    return errorResponse(res, 'Failed to submit application.', 500);
  }
};

const getApplicationsHandler = async (req, res) => {
  try {
    const applications = await findApplications(req.user.id);
    return successResponse(res, 'Applications retrieved successfully.', { applications });
  } catch (error) {
    console.error('Error fetching applications:', error);
    return errorResponse(res, 'Failed to retrieve applications.', 500);
  }
};

const getApplicationHandler = async (req, res) => {
  try {
    const [application] = await findApplications(req.user.id, req.params.id);
    if (!application) return errorResponse(res, 'Application not found.', 404);
    return successResponse(res, 'Application retrieved successfully.', { application });
  } catch (error) {
    console.error('Error fetching application:', error);
    return errorResponse(res, 'Failed to retrieve application.', 500);
  }
};

module.exports = { createApplicationHandler, getApplicationsHandler, getApplicationHandler };
