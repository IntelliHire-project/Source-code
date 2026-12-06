const {
  DEFAULT_INVITE_EXPIRY_HOURS,
  INVITE_STATUSES,
  normalizeEmail,
  normalizeInviteMode,
  createInviteToken,
  hashInviteToken,
  buildAssessmentInviteUrl,
  validateInvitationForSend,
  validateInvitationAccess,
} = require('../../utils/assessmentInviteToken');

describe('assessmentInviteToken utilities', () => {
  describe('normalizeEmail and normalizeInviteMode', () => {
    test('normalizes valid email addresses and rejects invalid ones', () => {
      expect(normalizeEmail('  Candidate@Example.COM ')).toBe('candidate@example.com');
      expect(() => normalizeEmail('')).toThrow('A valid candidate email address is required.');
      expect(() => normalizeEmail('not-an-email')).toThrow('A valid candidate email address is required.');
    });

    test('normalizes valid invite modes and defaults empty values to Optional', () => {
      expect(normalizeInviteMode()).toBe('Optional');
      expect(normalizeInviteMode('mandatory')).toBe('Mandatory');
      expect(normalizeInviteMode('SKIP')).toBe('Skip');
      expect(() => normalizeInviteMode('invalid')).toThrow('Invalid invite mode');
    });
  });

  describe('createInviteToken and hashInviteToken', () => {
    test('creates unique raw tokens, deterministic SHA-256 hashes, and 72-hour default expiry', () => {
      const fixedNow = new Date('2026-12-04T12:00:00.000Z');
      const first = createInviteToken({ now: fixedNow });
      const second = createInviteToken({ now: fixedNow });

      expect(first.rawToken).toMatch(/^[a-f0-9]{64}$/);
      expect(first.tokenHash).toMatch(/^[a-f0-9]{64}$/);
      expect(first.rawToken).not.toBe(first.tokenHash);
      expect(first.rawToken).not.toBe(second.rawToken);
      expect(hashInviteToken(`  ${first.rawToken} `)).toBe(first.tokenHash);
      expect(hashInviteToken('')).toBeNull();
      expect(hashInviteToken(null)).toBeNull();

      const diffHours = (first.expiresAt.getTime() - fixedNow.getTime()) / (60 * 60 * 1000);
      expect(diffHours).toBe(DEFAULT_INVITE_EXPIRY_HOURS);
    });

    test('rejects non-future custom expiry dates and non-positive expiry hours', () => {
      const fixedNow = new Date('2026-12-04T12:00:00.000Z');
      expect(() =>
        createInviteToken({ expiresAt: '2026-12-04T11:00:00.000Z', now: fixedNow })
      ).toThrow('Invitation expiration date must be in the future.');
      expect(() => createInviteToken({ expiresInHours: 0, now: fixedNow })).toThrow(
        'Invitation expiry hours must be a positive number.'
      );
    });
  });

  describe('buildAssessmentInviteUrl', () => {
    test('builds clean invite URLs without double slashes', () => {
      expect(buildAssessmentInviteUrl('http://localhost:3000/', 'A-1001', 'tok123')).toBe(
        'http://localhost:3000/a/A-1001?invite=tok123'
      );
      expect(buildAssessmentInviteUrl('https://intellihire.app', 'A-1001')).toBe(
        'https://intellihire.app/a/A-1001'
      );
    });
  });

  describe('validateInvitationForSend', () => {
    test('blocks Draft and Archived assessments', () => {
      expect(() => validateInvitationForSend(null)).toThrow('Assessment not found.');
      expect(() => validateInvitationForSend({ id: 'A-1001', status: 'Draft' })).toThrow(
        'Cannot send invitations while the assessment is in Draft status.'
      );
      expect(() => validateInvitationForSend({ id: 'A-1001', status: 'Archived' })).toThrow(
        'Invitations can only be sent for active assessments.'
      );
    });

    test('blocks resending when invitation is already Completed', () => {
      const assessment = { id: 'A-1001', status: 'Active' };
      expect(() =>
        validateInvitationForSend(assessment, { status: INVITE_STATUSES.COMPLETED })
      ).toThrow('Cannot resend invitation because the candidate has already completed this assessment.');

      expect(validateInvitationForSend(assessment, { status: INVITE_STATUSES.SENT })).toEqual({
        allowed: true,
      });
    });
  });

  describe('validateInvitationAccess', () => {
    const baseInvite = {
      id: 10,
      candidateUserId: 42,
      candidateEmail: 'alex@example.com',
      status: INVITE_STATUSES.SENT,
      expiresAt: '2026-12-07T12:00:00.000Z',
    };

    test('rejects missing, skipped, or expired invitations', () => {
      expect(() => validateInvitationAccess(null)).toThrow('Invalid assessment invitation link.');
      expect(() =>
        validateInvitationAccess({ ...baseInvite, status: INVITE_STATUSES.SKIPPED })
      ).toThrow('This assessment invitation is no longer active.');
      expect(() =>
        validateInvitationAccess(baseInvite, { now: new Date('2026-12-08T00:00:00.000Z') })
      ).toThrow('This assessment invitation link has expired.');
    });

    test('rejects logged-in candidates whose email or user ID does not match the invitation', () => {
      expect(() =>
        validateInvitationAccess(baseInvite, {
          candidateUser: { id: 99, email: 'other@example.com', role: 'candidate' },
          now: new Date('2026-12-05T00:00:00.000Z'),
        })
      ).toThrow('This invitation belongs to a different candidate account.');

      expect(() =>
        validateInvitationAccess(
          { ...baseInvite, candidateUserId: null },
          {
            candidateUser: { id: 99, email: 'other@example.com', role: 'candidate' },
            now: new Date('2026-12-05T00:00:00.000Z'),
          }
        )
      ).toThrow('This invitation was sent to a different email address.');
    });

    test('allows matching candidate or completed invitation read-only status', () => {
      expect(
        validateInvitationAccess(baseInvite, {
          candidateUser: { id: 42, email: 'Alex@Example.com', role: 'candidate' },
          now: new Date('2026-12-05T00:00:00.000Z'),
        })
      ).toEqual({ valid: true, isCompleted: false, isExpired: false });

      expect(
        validateInvitationAccess(
          { ...baseInvite, status: INVITE_STATUSES.COMPLETED },
          {
            candidateUser: { id: 42, email: 'alex@example.com', role: 'candidate' },
            now: new Date('2026-12-10T00:00:00.000Z'),
          }
        )
      ).toEqual({ valid: true, isCompleted: true, isExpired: false });
    });
  });
});
