jest.mock('../../models/submissionModel', () => ({
  upsertAssessmentSubmission: jest.fn(),
  findSubmissionsByCandidateUserId: jest.fn(),
  findSubmissionsList: jest.fn(),
  findSubmissionByIdOrCode: jest.fn(),
  evaluateAssessmentSubmission: jest.fn(),
}));

jest.mock('../../models/invitationModel', () => ({
  findInvitationByToken: jest.fn(),
  markInvitationCompleted: jest.fn(),
  markInvitationCompletedForSubmission: jest.fn(),
}));

jest.mock('../../models/candidateModel', () => ({
  findCandidateByUserId: jest.fn(),
}));

jest.mock('../../models/recruiterModel', () => ({
  findRecruiterByUserId: jest.fn(),
}));

jest.mock('../../utils/response', () => ({
  successResponse: jest.fn((res, message, data, statusCode = 200) =>
    res.status(statusCode).json({ working: true, message, ...data })
  ),
  errorResponse: jest.fn((res, message, statusCode = 400) =>
    res.status(statusCode).json({ working: false, message })
  ),
}));

const { upsertAssessmentSubmission } = require('../../models/submissionModel');
const {
  findInvitationByToken,
  markInvitationCompleted,
  markInvitationCompletedForSubmission,
} = require('../../models/invitationModel');
const { findCandidateByUserId } = require('../../models/candidateModel');
const { submitAssessmentHandler } = require('../../controllers/submissionController');

describe('submissionController Unit Tests (Step 2.4)', () => {
  let req;
  let res;

  beforeEach(() => {
    req = {
      params: { id: 'A-1001' },
      body: { answers: { Q1: 0 }, timeSpentSeconds: 120 },
      user: { id: 42, email: 'alex@example.com', role: 'candidate' },
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    jest.clearAllMocks();
  });

  test('submits without inviteToken and marks matching invitation completed automatically', async () => {
    findCandidateByUserId.mockResolvedValueOnce({ id: 9 });
    upsertAssessmentSubmission.mockResolvedValueOnce({
      numericId: 55,
      id: 'SUB-1055',
      assessmentId: 10,
      autoScore: 100,
    });
    markInvitationCompletedForSubmission.mockResolvedValueOnce({
      id: 'INV-1001',
      status: 'Completed',
      submissionId: 55,
    });

    await submitAssessmentHandler(req, res);

    expect(markInvitationCompletedForSubmission).toHaveBeenCalledWith({
      assessmentId: 10,
      candidateUserId: 42,
      candidateEmail: 'alex@example.com',
      submissionId: 55,
      candidateId: 9,
    });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        working: true,
        submission: expect.objectContaining({ id: 'SUB-1055' }),
        invitation: expect.objectContaining({ id: 'INV-1001', status: 'Completed' }),
      })
    );
  });

  test('validates inviteToken and marks that invitation Completed on submission', async () => {
    req.body.inviteToken = 'tok-valid';
    findInvitationByToken.mockResolvedValueOnce({
      id: 'INV-1001',
      numericId: 7,
      assessmentId: 10,
      assessmentCode: 'A-1001',
      candidateUserId: 42,
      candidateEmail: 'alex@example.com',
      status: 'Started',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    });
    findCandidateByUserId.mockResolvedValueOnce({ id: 9 });
    upsertAssessmentSubmission.mockResolvedValueOnce({
      numericId: 55,
      id: 'SUB-1055',
      assessmentId: 10,
    });
    markInvitationCompleted.mockResolvedValueOnce({
      id: 'INV-1001',
      status: 'Completed',
      submissionId: 55,
    });

    await submitAssessmentHandler(req, res);

    expect(markInvitationCompleted).toHaveBeenCalledWith(7, {
      submissionId: 55,
      candidateUserId: 42,
      candidateId: 9,
    });
    expect(markInvitationCompletedForSubmission).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(201);
  });

  test('blocks submission when inviteToken belongs to another assessment, another user, or is already Completed', async () => {
    req.body.inviteToken = 'tok-wrong-assessment';
    findInvitationByToken.mockResolvedValueOnce({
      numericId: 7,
      assessmentId: 99,
      assessmentCode: 'A-9999',
      candidateUserId: 42,
      candidateEmail: 'alex@example.com',
      status: 'Opened',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    });

    await submitAssessmentHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(upsertAssessmentSubmission).not.toHaveBeenCalled();

    req.body.inviteToken = 'tok-completed';
    findInvitationByToken.mockResolvedValueOnce({
      numericId: 7,
      assessmentId: 10,
      assessmentCode: 'A-1001',
      candidateUserId: 42,
      candidateEmail: 'alex@example.com',
      status: 'Completed',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    });

    await submitAssessmentHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(upsertAssessmentSubmission).not.toHaveBeenCalled();
  });

  test('still returns 201 submission if non-fatal invite completion update throws', async () => {
    findCandidateByUserId.mockResolvedValueOnce({ id: 9 });
    upsertAssessmentSubmission.mockResolvedValueOnce({
      numericId: 55,
      id: 'SUB-1055',
      assessmentId: 10,
    });
    markInvitationCompletedForSubmission.mockRejectedValueOnce(new Error('DB hiccup'));

    await submitAssessmentHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        working: true,
        submission: expect.objectContaining({ id: 'SUB-1055' }),
      })
    );
  });
});
