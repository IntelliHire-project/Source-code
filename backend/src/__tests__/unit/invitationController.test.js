jest.mock('../../../key', () => ({
  appUrl: '',
}));

jest.mock('../../models/assessmentModel', () => ({
  findAssessmentByIdOrCode: jest.fn(),
}));

jest.mock('../../models/candidateModel', () => ({
  findCandidateByUserId: jest.fn(),
}));

jest.mock('../../models/recruiterModel', () => ({
  findRecruiterByUserId: jest.fn(),
}));

jest.mock('../../models/invitationModel', () => ({
  upsertAssessmentInvitation: jest.fn(),
  findInvitationsByAssessment: jest.fn(),
  findInvitationByToken: jest.fn(),
  findInvitationsForCandidate: jest.fn(),
  linkCandidateUserToInvitations: jest.fn(),
  markInvitationOpened: jest.fn(),
  markInvitationStarted: jest.fn(),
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

const keys = require('../../../key');
const { findAssessmentByIdOrCode } = require('../../models/assessmentModel');
const { findCandidateByUserId } = require('../../models/candidateModel');
const { findRecruiterByUserId } = require('../../models/recruiterModel');
const {
  upsertAssessmentInvitation,
  findInvitationsByAssessment,
  findInvitationByToken,
  findInvitationsForCandidate,
  linkCandidateUserToInvitations,
  markInvitationOpened,
  markInvitationStarted,
} = require('../../models/invitationModel');
const { sendAssessmentInviteEmail } = require('../../services/mailService');
const {
  sendAssessmentInvitesHandler,
  getAssessmentInvitationsHandler,
  resolveInvitationTokenHandler,
  startInvitationHandler,
  getMyInvitationsHandler,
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

  describe('resolveInvitationTokenHandler (Step 2.3)', () => {
    const validInvite = {
      id: 'INV-1001',
      numericId: 1,
      assessmentCode: 'A-1001',
      assessmentTitle: 'React Senior Test',
      candidateUserId: null,
      candidateEmail: 'alex@example.com',
      status: 'Sent',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    };

    test('returns 404 for unknown token and 410 for expired token', async () => {
      req.user = null;
      req.params = { token: 'unknown-token' };
      findInvitationByToken.mockResolvedValueOnce(null);

      await resolveInvitationTokenHandler(req, res);
      expect(res.status).toHaveBeenCalledWith(404);

      req.params = { token: 'expired-token' };
      findInvitationByToken.mockResolvedValueOnce({
        ...validInvite,
        status: 'Expired',
        expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
      });

      await resolveInvitationTokenHandler(req, res);
      expect(res.status).toHaveBeenCalledWith(410);
    });

    test('marks Sent invite Opened and indicates requiresAuth=true when user is not logged in', async () => {
      req.user = null;
      req.params = { token: 'raw-tok-1' };
      findInvitationByToken.mockResolvedValueOnce(validInvite);
      markInvitationOpened.mockResolvedValueOnce({ ...validInvite, status: 'Opened' });

      await resolveInvitationTokenHandler(req, res);

      expect(markInvitationOpened).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          working: true,
          requiresAuth: true,
          isCompleted: false,
          invitation: expect.objectContaining({ status: 'Opened' }),
        })
      );
    });

    test('rejects mismatched candidate account with 403', async () => {
      req.user = { id: 99, email: 'other@example.com', role: 'candidate' };
      req.params = { token: 'raw-tok-1' };
      findInvitationByToken.mockResolvedValueOnce(validInvite);

      await resolveInvitationTokenHandler(req, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(markInvitationOpened).not.toHaveBeenCalled();
    });

    test('links matching candidate user, skips markInvitationOpened when Completed, and returns read-only state', async () => {
      req.user = { id: 42, email: 'Alex@Example.com', role: 'candidate' };
      req.params = { token: 'raw-tok-1' };
      const completedInvite = { ...validInvite, status: 'Completed' };
      findInvitationByToken
        .mockResolvedValueOnce(completedInvite)
        .mockResolvedValueOnce({ ...completedInvite, candidateUserId: 42 });
      findCandidateByUserId.mockResolvedValueOnce({ id: 9 });
      linkCandidateUserToInvitations.mockResolvedValueOnce(1);

      await resolveInvitationTokenHandler(req, res);

      expect(linkCandidateUserToInvitations).toHaveBeenCalledWith({
        userId: 42,
        email: 'Alex@Example.com',
        candidateId: 9,
      });
      expect(markInvitationOpened).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          requiresAuth: false,
          isCompleted: true,
          invitation: expect.objectContaining({ candidateUserId: 42 }),
        })
      );
    });
  });

  describe('startInvitationHandler (Step 2.3)', () => {
    const validInvite = {
      id: 'INV-1001',
      numericId: 1,
      assessmentCode: 'A-1001',
      candidateUserId: 42,
      candidateEmail: 'alex@example.com',
      status: 'Opened',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    };

    test('requires authentication, blocks already Completed invites with 409, and marks Started', async () => {
      req.user = null;
      req.params = { token: 'raw-tok-1' };
      await startInvitationHandler(req, res);
      expect(res.status).toHaveBeenCalledWith(401);

      req.user = { id: 42, email: 'alex@example.com', role: 'candidate' };
      findInvitationByToken.mockResolvedValueOnce({ ...validInvite, status: 'Completed' });
      await startInvitationHandler(req, res);
      expect(res.status).toHaveBeenCalledWith(409);

      findInvitationByToken.mockResolvedValueOnce(validInvite);
      markInvitationStarted.mockResolvedValueOnce({ ...validInvite, status: 'Started' });
      await startInvitationHandler(req, res);

      expect(markInvitationStarted).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          working: true,
          invitation: expect.objectContaining({ status: 'Started' }),
        })
      );
    });
  });

  describe('getMyInvitationsHandler (Step 2.3)', () => {
    test('links email-only invitations and returns candidate invitations list', async () => {
      req.user = { id: 42, email: 'alex@example.com', role: 'candidate' };
      findCandidateByUserId.mockResolvedValueOnce({ id: 9 });
      linkCandidateUserToInvitations.mockResolvedValueOnce(1);
      findInvitationsForCandidate.mockResolvedValueOnce([
        { id: 'INV-1001', assessmentCode: 'A-1001', status: 'Sent' },
      ]);

      await getMyInvitationsHandler(req, res);

      expect(linkCandidateUserToInvitations).toHaveBeenCalledWith({
        userId: 42,
        email: 'alex@example.com',
        candidateId: 9,
      });
      expect(findInvitationsForCandidate).toHaveBeenCalledWith({
        userId: 42,
        email: 'alex@example.com',
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          working: true,
          total: 1,
          invitations: expect.arrayContaining([
            expect.objectContaining({ id: 'INV-1001' }),
          ]),
        })
      );
    });
  });
});
