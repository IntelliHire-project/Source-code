jest.mock('../../key', () => ({
  appUrl: '',
}));

jest.mock('../../models/assessmentModel', () => ({
  findAssessmentByIdOrCode: jest.fn(),
}));

jest.mock('../../models/recruiterModel', () => ({
  findRecruiterByUserId: jest.fn(),
}));

jest.mock('../../models/invitationModel', () => ({
  upsertAssessmentInvitation: jest.fn(),
  findInvitationsByAssessment: jest.fn(),
}));

jest.mock('../../services/mailService', () => ({
  sendAssessmentInviteEmail: jest.fn(),
}));

jest.mock('../../utils/response', () => ({
  successResponse: jest.fn((res, message, data, statusCode = 200) =>
    res.status(statusCode).json({ working: true, message, ...data })
  ),
  errorResponse: jest.fn((res, message, statusCode = 400) =>
    res.status(statusCode).json({ working: false, message })
  ),
}));

const keys = require('../../key');
const { findAssessmentByIdOrCode } = require('../../models/assessmentModel');
const { findRecruiterByUserId } = require('../../models/recruiterModel');
const {
  upsertAssessmentInvitation,
  findInvitationsByAssessment,
} = require('../../models/invitationModel');
const { sendAssessmentInviteEmail } = require('../../services/mailService');
const {
  sendAssessmentInvitesHandler,
  getAssessmentInvitationsHandler,
} = require('../../controllers/invitationController');

describe('invitationController Unit Tests (Step 2.2)', () => {
  let req;
  let res;

  beforeEach(() => {
    keys.appUrl = '';
    req = {
      params: { id: 'A-1001' },
      body: {},
      headers: { origin: 'http://localhost:8080' },
      user: { id: 10, email: 'recruiter@company.com', role: 'recruiter' },
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    jest.clearAllMocks();
  });

  describe('sendAssessmentInvitesHandler', () => {
    test('returns 404 when assessment does not exist', async () => {
      findAssessmentByIdOrCode.mockResolvedValueOnce(null);
      req.body = { email: 'alex@example.com' };

      await sendAssessmentInvitesHandler(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        working: false,
        message: 'Assessment not found.',
      });
    });

    test('returns 403 when a different recruiter owns the assessment', async () => {
      findAssessmentByIdOrCode.mockResolvedValueOnce({
        id: 'A-1001',
        numericId: 1,
        recruiterId: 99,
        status: 'Active',
      });
      findRecruiterByUserId.mockResolvedValueOnce({ id: 5 });
      req.body = { email: 'alex@example.com' };

      await sendAssessmentInvitesHandler(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(upsertAssessmentInvitation).not.toHaveBeenCalled();
    });

    test('blocks inviting candidates when assessment is in Draft status', async () => {
      findAssessmentByIdOrCode.mockResolvedValueOnce({
        id: 'A-1001',
        numericId: 1,
        recruiterId: 5,
        status: 'Draft',
      });
      findRecruiterByUserId.mockResolvedValueOnce({ id: 5 });
      req.body = { email: 'alex@example.com' };

      await sendAssessmentInvitesHandler(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        working: false,
        message: 'Cannot send invitations while the assessment is in Draft status. Publish the assessment first.',
      });
    });

    test('returns 409 when resending to an already-completed single candidate', async () => {
      findAssessmentByIdOrCode.mockResolvedValueOnce({
        id: 'A-1001',
        numericId: 1,
        recruiterId: 5,
        status: 'Active',
      });
      findRecruiterByUserId.mockResolvedValueOnce({ id: 5 });
      const err = new Error('Cannot resend invitation because the candidate has already completed this assessment.');
      err.statusCode = 409;
      upsertAssessmentInvitation.mockRejectedValueOnce(err);
      req.body = { email: 'alex@example.com' };

      await sendAssessmentInvitesHandler(req, res);

      expect(res.status).toHaveBeenCalledWith(409);
      expect(sendAssessmentInviteEmail).not.toHaveBeenCalled();
    });

    test('sends single invite and returns devInviteUrl in dev mode when SMTP is not configured', async () => {
      findAssessmentByIdOrCode.mockResolvedValueOnce({
        id: 'A-1001',
        numericId: 1,
        assessmentCode: 'A-1001',
        title: 'React Senior Test',
        jobRole: 'Frontend Engineer',
        company: 'TechFlow',
        duration: 45,
        passingScore: 70,
        recruiterId: 5,
        status: 'Active',
      });
      findRecruiterByUserId.mockResolvedValueOnce({ id: 5 });
      upsertAssessmentInvitation.mockResolvedValueOnce({
        invitation: {
          id: 'INV-1001',
          candidateEmail: 'alex@example.com',
          candidateName: 'Alex Rivera',
          inviteMode: 'Mandatory',
          status: 'Sent',
          expiresAt: '2026-12-09T00:00:00.000Z',
        },
        rawToken: 'raw-tok-123',
        isResend: false,
      });
      sendAssessmentInviteEmail.mockResolvedValueOnce({
        delivered: false,
        inviteUrl: 'http://localhost:8080/a/A-1001?invite=raw-tok-123',
      });

      req.body = { email: 'Alex@Example.com', name: 'Alex Rivera', mode: 'Mandatory' };

      await sendAssessmentInvitesHandler(req, res);

      expect(sendAssessmentInviteEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'alex@example.com',
          assessmentCode: 'A-1001',
          rawToken: 'raw-tok-123',
          appUrl: 'http://localhost:8080',
        })
      );
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          working: true,
          sentCount: 1,
          invitation: expect.objectContaining({
            id: 'INV-1001',
            delivered: false,
            devInviteUrl: 'http://localhost:8080/a/A-1001?invite=raw-tok-123',
          }),
        })
      );
    });

    test('marks Skip mode without sending email and omits devInviteUrl when SMTP delivers', async () => {
      findAssessmentByIdOrCode.mockResolvedValueOnce({
        id: 'A-1001',
        numericId: 1,
        assessmentCode: 'A-1001',
        recruiterId: 5,
        status: 'Active',
      });
      findRecruiterByUserId.mockResolvedValueOnce({ id: 5 });
      upsertAssessmentInvitation
        .mockResolvedValueOnce({
          invitation: { id: 'INV-1001', candidateEmail: 'skip@example.com', status: 'Skipped' },
          rawToken: 'tok-skip',
          isResend: false,
        })
        .mockResolvedValueOnce({
          invitation: { id: 'INV-1002', candidateEmail: 'send@example.com', status: 'Sent' },
          rawToken: 'tok-send',
          isResend: false,
        });
      sendAssessmentInviteEmail.mockResolvedValueOnce({
        delivered: true,
        inviteUrl: 'https://intellihire.app/a/A-1001?invite=tok-send',
      });

      req.body = {
        recipients: [
          { email: 'skip@example.com', mode: 'Skip' },
          { email: 'send@example.com', mode: 'Optional' },
          { email: 'send@example.com', mode: 'Optional' }, // duplicate in same request
        ],
      };

      await sendAssessmentInvitesHandler(req, res);

      expect(upsertAssessmentInvitation).toHaveBeenCalledTimes(2);
      expect(sendAssessmentInviteEmail).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(201);
      const payload = res.json.mock.calls[0][0];
      expect(payload.sentCount).toBe(1);
      expect(payload.skippedCount).toBe(1);
      expect(payload.sent[0].devInviteUrl).toBeUndefined();
    });

    test('collects per-recipient failures in batch requests without aborting valid invites', async () => {
      findAssessmentByIdOrCode.mockResolvedValueOnce({
        id: 'A-1001',
        numericId: 1,
        assessmentCode: 'A-1001',
        recruiterId: 5,
        status: 'Active',
      });
      findRecruiterByUserId.mockResolvedValueOnce({ id: 5 });

      const completedErr = new Error('Already completed');
      completedErr.statusCode = 409;

      upsertAssessmentInvitation
        .mockRejectedValueOnce(completedErr)
        .mockResolvedValueOnce({
          invitation: { id: 'INV-1002', candidateEmail: 'new@example.com', status: 'Sent' },
          rawToken: 'tok-2',
          isResend: false,
        });
      sendAssessmentInviteEmail.mockResolvedValueOnce({
        delivered: false,
        inviteUrl: 'http://localhost:8080/a/A-1001?invite=tok-2',
      });

      req.body = {
        recipients: [{ email: 'done@example.com' }, { email: 'new@example.com' }],
      };

      await sendAssessmentInvitesHandler(req, res);

      expect(res.status).toHaveBeenCalledWith(201);
      const payload = res.json.mock.calls[0][0];
      expect(payload.sentCount).toBe(1);
      expect(payload.failedCount).toBe(1);
      expect(payload.failed[0]).toEqual({
        email: 'done@example.com',
        statusCode: 409,
        message: 'Already completed',
      });
    });
  });

  describe('getAssessmentInvitationsHandler', () => {
    test('returns invitations list for owning recruiter or admin', async () => {
      findAssessmentByIdOrCode.mockResolvedValueOnce({
        id: 'A-1001',
        numericId: 1,
        recruiterId: 5,
      });
      findRecruiterByUserId.mockResolvedValueOnce({ id: 5 });
      findInvitationsByAssessment.mockResolvedValueOnce([
        { id: 'INV-1001', candidateEmail: 'alex@example.com', status: 'Opened' },
      ]);

      await getAssessmentInvitationsHandler(req, res);

      expect(findInvitationsByAssessment).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          working: true,
          assessmentId: 'A-1001',
          total: 1,
        })
      );
    });

    test('returns 403 when non-owner recruiter fetches invitations', async () => {
      findAssessmentByIdOrCode.mockResolvedValueOnce({
        id: 'A-1001',
        numericId: 1,
        recruiterId: 77,
      });
      findRecruiterByUserId.mockResolvedValueOnce({ id: 5 });

      await getAssessmentInvitationsHandler(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(findInvitationsByAssessment).not.toHaveBeenCalled();
    });
  });
});
