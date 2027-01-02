const express = require('express');
const { verifyToken } = require('../services/tokenService');
const { uploadInterviewAudio } = require('../middlewares/uploadMiddleware');
const {
  validateCreateRole,
  validateUpdateRole,
  validateUserRoleAccess,
  validateCreateJobDescription,
  validateUpdateJobDescription,
  validateSaveJobDescription,
  validateAnalyzeJobDescription,
  validateGenerateQuestions,
  validateStartSession,
  validateUpdateSessionProgress,
  validateSessionTurn,
  validateSessionHint,
  validateCompleteSession,
  validateCaptureResponse,
  validateQuestionIndexParam,
  validateSessionTimer,
  validateLoadSessionJdQuestions,
  validateUploadAudio,
  validateTranscribeAudio,
  validateProcessTranscript,
  validateTextToSpeech,
} = require('../middlewares/mockInterviewValidation');
const {
  createJobRoleHandler,
  getJobRolesHandler,
  getAvailableRolesHandler,
  getJobRoleByIdHandler,
  getJobRoleCategoriesHandler,
  updateJobRoleHandler,
  deleteJobRoleHandler,
  storeSelectedRoleHandler,
  getSelectedRoleHandler,
  clearSelectedRoleHandler,
} = require('../controllers/mockInterviewRoleController');
const {
  createJobDescriptionHandler,
  getJobDescriptionsHandler,
  getJobDescriptionByIdHandler,
  getLatestJobDescriptionHandler,
  updateJobDescriptionHandler,
  deleteJobDescriptionHandler,
  saveMockInterviewJobDescriptionHandler,
  getRoleIntegratedJobDescriptionHandler,
  attachJobDescriptionToSelectedRoleHandler,
  updateSelectedRoleJobDescriptionHandler,
  analyzeJobDescriptionHandler,
  generateQuestionsFromJobDescriptionHandler,
} = require('../controllers/mockInterviewJobDescriptionController');
const {
  startInterviewSessionHandler,
  getInterviewSessionsHandler,
  getInterviewSessionByIdHandler,
  saveSessionProgressHandler,
  getSessionResponsesHandler,
  captureSessionResponseHandler,
  saveInterviewResponsesHandler,
  clearSessionResponseHandler,
  uploadSessionAudioHandler,
  getSessionAudioHandler,
  deleteSessionAudioHandler,
  transcribeAudioHandler,
  processTranscriptHandler,
  synthesizeSpeechHandler,
  getSessionTimerHandler,
  updateSessionTimerHandler,
  submitSessionTurnHandler,
  getSessionHintHandler,
  completeInterviewSessionHandler,
  abandonInterviewSessionHandler,
  loadJdQuestionsIntoSessionHandler,
  deleteInterviewSessionHandler,
} = require('../controllers/mockInterviewSessionController');

const router = express.Router();

/**
 * Optional authentication helper:
 * populates req.user if a valid Bearer token is provided.
 */
const optionalAuth = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const token = authHeader.split(' ')[1];
      const decoded = verifyToken(token);
      req.user = {
        id: decoded.id,
        email: decoded.email,
        fullName: decoded.fullName,
        role: decoded.role,
      };
    } catch (err) {
      // Invalid or expired token is ignored for optional endpoints
    }
  }
  next();
};

// 1. Categories (Must precede parameterized /:id routes)
router.get('/categories', optionalAuth, getJobRoleCategoriesHandler);
router.get('/roles/categories', optionalAuth, getJobRoleCategoriesHandler);

// 2. Available Roles endpoints (Must precede parameterized /:id routes)
router.get('/roles/available', optionalAuth, getAvailableRolesHandler);
router.get('/available', optionalAuth, getAvailableRolesHandler);
router.get('/available-roles', optionalAuth, getAvailableRolesHandler);

// 3. Selected Role endpoints (Must precede parameterized /:id routes)
router.post('/roles/selected', optionalAuth, storeSelectedRoleHandler);
router.get('/roles/selected', optionalAuth, getSelectedRoleHandler);
router.delete('/roles/selected', optionalAuth, clearSelectedRoleHandler);
router.post('/selected-role', optionalAuth, storeSelectedRoleHandler);
router.get('/selected-role', optionalAuth, getSelectedRoleHandler);
router.post('/select-role', optionalAuth, storeSelectedRoleHandler);

// Selected Role & Job Description Integration endpoints (Must precede /roles/:id)
router.get('/roles/selected/job-description', optionalAuth, getLatestJobDescriptionHandler);
router.post('/roles/selected/job-description', optionalAuth, validateUserRoleAccess, attachJobDescriptionToSelectedRoleHandler);
router.put('/roles/selected/job-description', optionalAuth, validateUserRoleAccess, updateSelectedRoleJobDescriptionHandler);
router.patch('/roles/selected/job-description', optionalAuth, validateUserRoleAccess, updateSelectedRoleJobDescriptionHandler);
router.get('/roles/:roleId/job-description', optionalAuth, getRoleIntegratedJobDescriptionHandler);
router.get('/job-descriptions/role/:roleId', optionalAuth, getRoleIntegratedJobDescriptionHandler);

// 4. Job Description & AI Question Generation endpoints (Must precede parameterized /:id routes)
router.post('/questions/generate', optionalAuth, validateUserRoleAccess, validateGenerateQuestions, generateQuestionsFromJobDescriptionHandler);
router.post('/job-descriptions/generate-questions', optionalAuth, validateUserRoleAccess, validateGenerateQuestions, generateQuestionsFromJobDescriptionHandler);
router.post('/job-description/generate-questions', optionalAuth, validateUserRoleAccess, validateGenerateQuestions, generateQuestionsFromJobDescriptionHandler);

router.post('/job-descriptions/analyze', optionalAuth, validateUserRoleAccess, validateAnalyzeJobDescription, analyzeJobDescriptionHandler);
router.post('/job-description/analyze', optionalAuth, validateUserRoleAccess, validateAnalyzeJobDescription, analyzeJobDescriptionHandler);

router.post('/job-descriptions/save', optionalAuth, validateUserRoleAccess, validateSaveJobDescription, saveMockInterviewJobDescriptionHandler);
router.post('/job-description/save', optionalAuth, validateUserRoleAccess, validateSaveJobDescription, saveMockInterviewJobDescriptionHandler);

router.get('/job-descriptions/latest', optionalAuth, getLatestJobDescriptionHandler);
router.get('/job-description/latest', optionalAuth, getLatestJobDescriptionHandler);

router.post('/job-descriptions', optionalAuth, validateUserRoleAccess, validateCreateJobDescription, createJobDescriptionHandler);
router.get('/job-descriptions', optionalAuth, getJobDescriptionsHandler);
router.get('/job-descriptions/:id', optionalAuth, getJobDescriptionByIdHandler);
router.put('/job-descriptions/:id', optionalAuth, validateUserRoleAccess, validateUpdateJobDescription, updateJobDescriptionHandler);
router.patch('/job-descriptions/:id', optionalAuth, validateUserRoleAccess, validateUpdateJobDescription, updateJobDescriptionHandler);
router.delete('/job-descriptions/:id', optionalAuth, validateUserRoleAccess, deleteJobDescriptionHandler);

router.post('/job-description', optionalAuth, validateUserRoleAccess, validateCreateJobDescription, createJobDescriptionHandler);
router.get('/job-description', optionalAuth, getJobDescriptionsHandler);
router.get('/job-description/:id', optionalAuth, getJobDescriptionByIdHandler);
router.put('/job-description/:id', optionalAuth, validateUserRoleAccess, validateUpdateJobDescription, updateJobDescriptionHandler);
router.patch('/job-description/:id', optionalAuth, validateUserRoleAccess, validateUpdateJobDescription, updateJobDescriptionHandler);
router.delete('/job-description/:id', optionalAuth, validateUserRoleAccess, deleteJobDescriptionHandler);

// 4a. Speech-to-Text, Text-to-Speech & Transcript Processing endpoints (Must precede parameterized /:id routes)
router.post('/speech-to-text', optionalAuth, uploadInterviewAudio, validateTranscribeAudio, transcribeAudioHandler);
router.post('/transcribe', optionalAuth, uploadInterviewAudio, validateTranscribeAudio, transcribeAudioHandler);
router.post('/text-to-speech', optionalAuth, validateTextToSpeech, synthesizeSpeechHandler);
router.post('/tts', optionalAuth, validateTextToSpeech, synthesizeSpeechHandler);
router.post('/transcripts/process', optionalAuth, validateProcessTranscript, processTranscriptHandler);

// 4b. Mock Interview Session API endpoints (Must precede parameterized /:id routes)
router.post('/sessions/start', optionalAuth, validateUserRoleAccess, validateStartSession, startInterviewSessionHandler);
router.post('/sessions', optionalAuth, validateUserRoleAccess, validateStartSession, startInterviewSessionHandler);
router.get('/sessions', optionalAuth, validateUserRoleAccess, getInterviewSessionsHandler);
router.get('/sessions/:id', optionalAuth, validateUserRoleAccess, getInterviewSessionByIdHandler);
router.put('/sessions/:id', optionalAuth, validateUserRoleAccess, validateUpdateSessionProgress, saveSessionProgressHandler);
router.patch('/sessions/:id', optionalAuth, validateUserRoleAccess, validateUpdateSessionProgress, saveSessionProgressHandler);
router.delete('/sessions/:id', optionalAuth, validateUserRoleAccess, deleteInterviewSessionHandler);
router.get('/sessions/:id/responses', optionalAuth, validateUserRoleAccess, getSessionResponsesHandler);
router.post('/sessions/:id/responses', optionalAuth, validateUserRoleAccess, validateCaptureResponse, captureSessionResponseHandler);
router.put('/sessions/:id/responses', optionalAuth, validateUserRoleAccess, validateCaptureResponse, saveInterviewResponsesHandler);
router.post('/sessions/:id/responses/save', optionalAuth, validateUserRoleAccess, validateCaptureResponse, saveInterviewResponsesHandler);
router.put('/sessions/:id/responses/:questionIndex', optionalAuth, validateUserRoleAccess, validateCaptureResponse, captureSessionResponseHandler);
router.patch('/sessions/:id/responses/:questionIndex', optionalAuth, validateUserRoleAccess, validateCaptureResponse, captureSessionResponseHandler);
router.delete('/sessions/:id/responses/:questionIndex', optionalAuth, validateUserRoleAccess, validateQuestionIndexParam, clearSessionResponseHandler);
router.post('/sessions/:id/audio', optionalAuth, validateUserRoleAccess, uploadInterviewAudio, validateUploadAudio, uploadSessionAudioHandler);
router.post('/sessions/:id/responses/:questionIndex/audio', optionalAuth, validateUserRoleAccess, validateQuestionIndexParam, uploadInterviewAudio, validateUploadAudio, uploadSessionAudioHandler);
router.get('/sessions/:id/responses/:questionIndex/audio', optionalAuth, validateUserRoleAccess, validateQuestionIndexParam, getSessionAudioHandler);
router.delete('/sessions/:id/responses/:questionIndex/audio', optionalAuth, validateUserRoleAccess, validateQuestionIndexParam, deleteSessionAudioHandler);
router.post('/sessions/:id/transcribe', optionalAuth, validateUserRoleAccess, uploadInterviewAudio, validateTranscribeAudio, transcribeAudioHandler);
router.post('/sessions/:id/responses/:questionIndex/transcribe', optionalAuth, validateUserRoleAccess, validateQuestionIndexParam, uploadInterviewAudio, validateTranscribeAudio, transcribeAudioHandler);
router.post('/sessions/:id/responses/:questionIndex/process-transcript', optionalAuth, validateUserRoleAccess, validateQuestionIndexParam, validateProcessTranscript, processTranscriptHandler);
router.post('/sessions/:id/text-to-speech', optionalAuth, validateUserRoleAccess, validateTextToSpeech, synthesizeSpeechHandler);
router.post('/sessions/:id/tts', optionalAuth, validateUserRoleAccess, validateTextToSpeech, synthesizeSpeechHandler);
router.get('/sessions/:id/timer', optionalAuth, validateUserRoleAccess, getSessionTimerHandler);
router.post('/sessions/:id/timer', optionalAuth, validateUserRoleAccess, validateSessionTimer, updateSessionTimerHandler);
router.patch('/sessions/:id/timer', optionalAuth, validateUserRoleAccess, validateSessionTimer, updateSessionTimerHandler);
router.post('/sessions/:id/respond', optionalAuth, validateUserRoleAccess, validateSessionTurn, submitSessionTurnHandler);
router.post('/sessions/:id/turn', optionalAuth, validateUserRoleAccess, validateSessionTurn, submitSessionTurnHandler);
router.post('/sessions/:id/hint', optionalAuth, validateUserRoleAccess, validateSessionHint, getSessionHintHandler);
router.post('/sessions/:id/complete', optionalAuth, validateUserRoleAccess, validateCompleteSession, completeInterviewSessionHandler);
router.post('/sessions/:id/submit', optionalAuth, validateUserRoleAccess, validateCompleteSession, completeInterviewSessionHandler);
router.post('/sessions/:id/abandon', optionalAuth, validateUserRoleAccess, abandonInterviewSessionHandler);
router.post('/sessions/:id/end', optionalAuth, validateUserRoleAccess, abandonInterviewSessionHandler);
router.post('/sessions/:id/load-jd-questions', optionalAuth, validateUserRoleAccess, validateLoadSessionJdQuestions, loadJdQuestionsIntoSessionHandler);
router.post('/sessions/:id/questions/load-jd', optionalAuth, validateUserRoleAccess, validateLoadSessionJdQuestions, loadJdQuestionsIntoSessionHandler);

// 5. Roles subpath endpoints (e.g. /mock-interviews/roles)
router.post('/roles', optionalAuth, validateUserRoleAccess, validateCreateRole, createJobRoleHandler);
router.get('/roles', optionalAuth, getJobRolesHandler);
router.get('/roles/:id', optionalAuth, getJobRoleByIdHandler);
router.put('/roles/:id', optionalAuth, validateUserRoleAccess, validateUpdateRole, updateJobRoleHandler);
router.delete('/roles/:id', optionalAuth, validateUserRoleAccess, deleteJobRoleHandler);

// 6. Direct endpoints when mounted directly on a path (e.g. /job-roles or /api/job-roles)
router.post('/', optionalAuth, validateUserRoleAccess, validateCreateRole, createJobRoleHandler);
router.get('/', optionalAuth, getJobRolesHandler);
router.get('/:id', optionalAuth, getJobRoleByIdHandler);
router.put('/:id', optionalAuth, validateUserRoleAccess, validateUpdateRole, updateJobRoleHandler);
router.delete('/:id', optionalAuth, validateUserRoleAccess, deleteJobRoleHandler);

module.exports = router;
