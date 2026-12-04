jest.mock('../../config/db', () => ({
  query: jest.fn(),
}));

jest.mock('../../models/assessmentModel', () => ({
  findAssessmentByIdOrCode: jest.fn(),
}));

const db = require('../../config/db');
const { findAssessmentByIdOrCode } = require('../../models/assessmentModel');
const {
  computeEffectiveStatus,
  formatInvitationRow,
  generateNextInvitationCode,
  findInvitationByToken,
  upsertAssessmentInvitation,
  findInvitationsByAssessment,
  findInvitationsForCandidate,
  markInvitationOpened,
  markInvitationCompletedForSubmission,
} = require('../../models/invitationModel');

describe('invitationModel Unit Tests', () => {
  let mockExecutor;

  beforeEach(() => {
    mockExecutor = { query: jest.fn() };
    db.query.mockReset();
    findAssessmentByIdOrCode.mockReset();
    jest.clearAllMocks();
  });

  describe('formatInvitationRow and computeEffectiveStatus', () => {
    test('formats snake_case fields cleanly without exposing token_hash and marks overdue Sent invites Expired', () => {
      const pastDate = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const row = {
        id: 3,
        invitation_code: 'INV-1003',
        assessment_id: 12,
        assessment_code: 'A-1012',
        assessment_title: 'React Assessment',
        assessment_duration: 45,
        passing_score: 70,
        total_points: 100,
        question_count: 5,
        assessment_status: 'Active',
        company_name: 'TechFlow',
        candidate_user_id: 21,
        candidate_id: 8,
        candidate_email: 'alex@example.com',
        candidate_name: 'Alex Rivera',
        token_hash: 'secret-hash-value',
        invite_mode: 'Mandatory',
        status: 'Sent',
        expires_at: pastDate,
        sent_at: '2026-12-01T00:00:00.000Z',
      };

      const formatted = formatInvitationRow(row);
      expect(formatted.id).toBe('INV-1003');
      expect(formatted.status).toBe('Expired');
      expect(formatted.rawStatus).toBe('Sent');
      expect(formatted.tokenHash).toBeUndefined();
      expect(formatted.token_hash).toBeUndefined();
      expect(computeEffectiveStatus({ status: 'Completed', expires_at: pastDate })).toBe('Completed');
    });
  });

  describe('generateNextInvitationCode', () => {
    test('defaults to INV-1001 and increments existing code', async () => {
      mockExecutor.query.mockResolvedValueOnce({ rows: [] });
      await expect(generateNextInvitationCode(mockExecutor)).resolves.toBe('INV-1001');

      mockExecutor.query.mockResolvedValueOnce({ rows: [{ invitation_code: 'INV-1014' }] });
      await expect(generateNextInvitationCode(mockExecutor)).resolves.toBe('INV-1015');
    });
  });

  describe('upsertAssessmentInvitation', () => {
    test('blocks sending invites for Draft assessments', async () => {
      findAssessmentByIdOrCode.mockResolvedValueOnce({
        numericId: 5,
        assessmentCode: 'A-1005',
        status: 'Draft',
      });

      await expect(
        upsertAssessmentInvitation(
          { assessmentIdentifier: 'A-1005', candidateEmail: 'alex@example.com' },
          mockExecutor
        )
      ).rejects.toThrow('Cannot send invitations while the assessment is in Draft status.');
    });

    test('blocks resending when existing invitation is already Completed', async () => {
      findAssessmentByIdOrCode.mockResolvedValueOnce({
        numericId: 5,
        assessmentCode: 'A-1005',
        status: 'Active',
      });
      mockExecutor.query.mockResolvedValueOnce({
        rows: [
          {
            id: 2,
            invitation_code: 'INV-1002',
            assessment_id: 5,
            candidate_email: 'alex@example.com',
            status: 'Completed',
            expires_at: new Date(Date.now() + 86400000).toISOString(),
          },
        ],
      });

      await expect(
        upsertAssessmentInvitation(
          { assessmentIdentifier: 'A-1005', candidateEmail: 'alex@example.com' },
          mockExecutor
        )
      ).rejects.toThrow('Cannot resend invitation because the candidate has already completed this assessment.');
    });

    test('creates invitation with hashed token, linked candidate contact, and returns rawToken', async () => {
      findAssessmentByIdOrCode.mockResolvedValueOnce({
        numericId: 5,
        assessmentCode: 'A-1005',
        status: 'Active',
      });

      mockExecutor.query
        .mockResolvedValueOnce({ rows: [] }) // existing check
        .mockResolvedValueOnce({
          rows: [{ user_id: 42, full_name: 'Alex Rivera', role: 'candidate', candidate_id: 9 }],
        }) // resolveCandidateContact
        .mockResolvedValueOnce({ rows: [] }) // generateNextInvitationCode
        .mockResolvedValueOnce({ rows: [{ id: 10 }] }) // INSERT
        .mockResolvedValueOnce({
          rows: [
            {
              id: 10,
              invitation_code: 'INV-1001',
              assessment_id: 5,
              assessment_code: 'A-1005',
              assessment_title: 'Frontend Test',
              assessment_status: 'Active',
              candidate_user_id: 42,
              candidate_id: 9,
              candidate_email: 'alex@example.com',
              candidate_name: 'Alex Rivera',
              invite_mode: 'Mandatory',
              status: 'Sent',
              expires_at: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
            },
          ],
        }); // findInvitationByIdOrCode

      const res = await upsertAssessmentInvitation(
        {
          assessmentIdentifier: 'A-1005',
          candidateEmail: '  Alex@Example.com ',
          invitedByUserId: 1,
          inviteMode: 'mandatory',
        },
        mockExecutor
      );

      expect(res.isResend).toBe(false);
      expect(res.rawToken).toMatch(/^[a-f0-9]{64}$/);
      expect(res.invitation.id).toBe('INV-1001');
      expect(res.invitation.candidateEmail).toBe('alex@example.com');
      expect(res.invitation.candidateUserId).toBe(42);
      expect(res.invitation.inviteMode).toBe('Mandatory');
    });
  });

  describe('lookups and status transitions', () => {
    test('findInvitationByToken returns null on empty input and queries by SHA-256 hash', async () => {
      await expect(findInvitationByToken('', mockExecutor)).resolves.toBeNull();
      expect(mockExecutor.query).not.toHaveBeenCalled();

      mockExecutor.query.mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            invitation_code: 'INV-1001',
            assessment_id: 5,
            candidate_email: 'alex@example.com',
            status: 'Sent',
            expires_at: new Date(Date.now() + 86400000).toISOString(),
          },
        ],
      });

      const invite = await findInvitationByToken('raw-token-abc', mockExecutor);
      expect(invite.id).toBe('INV-1001');
      expect(mockExecutor.query).toHaveBeenCalledWith(
        expect.stringContaining('WHERE ai.token_hash = $1'),
        [expect.stringMatching(/^[a-f0-9]{64}$/)]
      );
    });

    test('findInvitationsByAssessment returns empty array when assessment does not exist', async () => {
      findAssessmentByIdOrCode.mockResolvedValueOnce(null);
      await expect(findInvitationsByAssessment('A-9999', mockExecutor)).resolves.toEqual([]);
    });

    test('findInvitationsForCandidate matches userId or email excluding skipped rows', async () => {
      mockExecutor.query.mockResolvedValueOnce({ rows: [] });
      await findInvitationsForCandidate({ userId: 7, email: 'Alex@Example.com' }, mockExecutor);

      expect(mockExecutor.query).toHaveBeenCalledWith(
        expect.stringContaining("LOWER(ai.status) <> 'skipped'"),
        [7, 'alex@example.com']
      );
    });

    test('markInvitationOpened and markInvitationCompletedForSubmission update rows cleanly', async () => {
      mockExecutor.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({
          rows: [{ id: 1, invitation_code: 'INV-1001', status: 'Opened', candidate_email: 'a@b.com' }],
        });

      const opened = await markInvitationOpened(1, mockExecutor);
      expect(opened.status).toBe('Opened');

      mockExecutor.query
        .mockResolvedValueOnce({ rows: [{ id: 1 }] })
        .mockResolvedValueOnce({
          rows: [{ id: 1, invitation_code: 'INV-1001', status: 'Completed', submission_id: 99, candidate_email: 'a@b.com' }],
        });

      const completed = await markInvitationCompletedForSubmission(
        { assessmentId: 5, candidateUserId: 7, candidateEmail: 'a@b.com', submissionId: 99 },
        mockExecutor
      );
      expect(completed.status).toBe('Completed');
      expect(completed.submissionId).toBe(99);
    });
  });
});
