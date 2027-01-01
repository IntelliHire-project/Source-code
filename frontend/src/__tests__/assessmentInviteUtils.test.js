import {
  parseEmailEntries,
  copyToClipboard,
  buildInvitePayload,
  isQuestionAnswered,
  buildAssessmentDraftKey,
  loadAssessmentDraft,
  saveAssessmentDraft,
  clearAssessmentDraft,
  mergeCandidateAssessments,
  matchInvitationForApplication,
  isRoleRedundantInTitle,
  getStatusFilterCounts,
  filterPendingAssessmentInvites,
  buildAssessmentNotifications,
} from '../utils/assessmentInviteUtils';

describe('assessmentInviteUtils', () => {
  test('parseEmailEntries splits by comma, newline, semicolon, and spaces while deduplicating', () => {
    const parsed = parseEmailEntries('  Alex@Example.com, sam@example.com;\nalex@example.com  jamie@test.io ');
    expect(parsed).toEqual(['Alex@Example.com', 'sam@example.com', 'jamie@test.io']);
    expect(parseEmailEntries('')).toEqual([]);
  });

  test('buildInvitePayload constructs single and batch payloads accurately', () => {
    expect(
      buildInvitePayload({
        emails: ['alex@example.com'],
        candidateName: '  Alex Rivera ',
        mode: 'Mandatory',
        expiresInHours: 48,
      })
    ).toEqual({
      email: 'alex@example.com',
      name: 'Alex Rivera',
      mode: 'Mandatory',
      expiresInHours: 48,
    });

    expect(
      buildInvitePayload({
        emails: ['alex@example.com', 'sam@example.com'],
        candidateName: 'Ignored Name',
        mode: 'Optional',
        expiresInHours: 72,
      })
    ).toEqual({
      recipients: [{ email: 'alex@example.com' }, { email: 'sam@example.com' }],
      mode: 'Optional',
      expiresInHours: 72,
    });
  });

  test('copyToClipboard delegates safely when clipboard API is present or missing', async () => {
    const writeText = jest.fn().mockRejectedValueOnce(new Error('Denied'));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    expect(() => copyToClipboard('https://example.com/a/A-1001')).not.toThrow();
    expect(writeText).toHaveBeenCalledWith('https://example.com/a/A-1001');

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    expect(() => copyToClipboard('https://example.com/a/A-1001')).not.toThrow();
  });

  test('isQuestionAnswered distinguishes empty vs answered MCQ, multi-select, and text values', () => {
    expect(isQuestionAnswered(0)).toBe(true);
    expect(isQuestionAnswered('answer')).toBe(true);
    expect(isQuestionAnswered([1])).toBe(true);
    expect(isQuestionAnswered([])).toBe(false);
    expect(isQuestionAnswered('')).toBe(false);
    expect(isQuestionAnswered(undefined)).toBe(false);
  });

  test('buildAssessmentDraftKey, saveAssessmentDraft, loadAssessmentDraft, and clearAssessmentDraft persist and clean up drafts', () => {
    const key = buildAssessmentDraftKey({ userId: 42, assessmentId: 'A-1001' });
    expect(key).toBe('intellihire_assessment_draft:42:a-1001');

    expect(saveAssessmentDraft(key, { answers: { Q1: 2 }, timeLeftSeconds: 1800 })).toBe(true);
    const loaded = loadAssessmentDraft(key);
    expect(loaded).toMatchObject({ answers: { Q1: 2 }, timeLeftSeconds: 1800 });
    expect(typeof loaded.updatedAt).toBe('string');

    clearAssessmentDraft(key);
    expect(loadAssessmentDraft(key)).toBeNull();
  });

  test('mergeCandidateAssessments excludes uninvited active assessments by default and deduplicates invitations', () => {
    const draftKey = buildAssessmentDraftKey({ userId: 10, assessmentId: 'A-2002' });
    saveAssessmentDraft(draftKey, { answers: { Q1: 0 } });

    const sampleAssessments = [
      {
        id: 5,
        numericId: 5,
        assessmentCode: 'A-1001',
        title: 'React Screen',
        status: 'Active',
        duration: 45,
        questionsCount: 4,
      },
      {
        id: 6,
        numericId: 6,
        assessmentCode: 'A-2002',
        title: 'Node Draft Test',
        status: 'Published',
        duration: 60,
        questionsCount: 3,
      },
    ];

    const sampleInvitations = [
      {
        id: 'INV-1',
        assessmentId: 5,
        assessmentCode: 'A-1001',
        assessmentTitle: 'React Screen',
        company: 'Acme',
        jobRole: 'Frontend Engineer',
        inviteMode: 'Mandatory',
        status: 'Started',
        duration: 45,
        questionCount: 4,
        expiresAt: '2026-12-30T00:00:00.000Z',
      },
      {
        id: 'INV-2',
        assessmentId: 7,
        assessmentCode: 'A-3003',
        assessmentTitle: 'Expired Quiz',
        company: 'Beta',
        jobRole: 'Backend',
        inviteMode: 'Optional',
        status: 'Expired',
        duration: 30,
        questionCount: 2,
        expiresAt: '2026-11-01T00:00:00.000Z',
      },
    ];

    // Default behavior hides uninvited published assessments (so new candidates see empty list)
    expect(
      mergeCandidateAssessments({
        userId: 10,
        assessments: sampleAssessments,
        invitations: [],
        submissions: [],
      })
    ).toEqual([]);

    const scoped = mergeCandidateAssessments({
      userId: 10,
      assessments: sampleAssessments,
      invitations: sampleInvitations,
      submissions: [],
    });

    expect(scoped).toHaveLength(2);
    expect(scoped[0]).toMatchObject({
      id: 'A-1001',
      status: 'In Progress',
      isInvited: true,
      mode: 'Mandatory',
    });
    expect(scoped[1]).toMatchObject({
      id: 'A-3003',
      status: 'Expired',
      isExpired: true,
      isInvited: true,
    });

    // Opting into includePublic preserves uninvited published assessments when needed
    const withPublic = mergeCandidateAssessments({
      userId: 10,
      assessments: sampleAssessments,
      invitations: sampleInvitations,
      submissions: [],
      includePublic: true,
    });

    expect(withPublic).toHaveLength(3);
    expect(withPublic[2]).toMatchObject({
      id: 'A-2002',
      status: 'In Progress',
      isInvited: false,
    });

    clearAssessmentDraft(draftKey);
  });

  test('mergeCandidateAssessments includes candidate submissions even without an invitation record', () => {
    const merged = mergeCandidateAssessments({
      assessments: [
        {
          id: 9,
          numericId: 9,
          assessmentCode: 'A-9001',
          title: 'Backend API Challenge',
          jobRole: 'Backend Engineer',
          company: 'DataCore',
          status: 'Active',
          duration: 50,
          questionsCount: 5,
        },
        {
          id: 10,
          numericId: 10,
          assessmentCode: 'A-9999',
          title: 'Uninvited Assessment',
          status: 'Active',
        },
      ],
      invitations: [],
      submissions: [
        {
          id: 'SUB-9001',
          assessmentId: 9,
          assessmentCode: 'A-9001',
          finalScore: 92,
          submittedAt: '2026-12-28T10:00:00.000Z',
        },
      ],
    });

    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      id: 'A-9001',
      title: 'Backend API Challenge',
      company: 'DataCore',
      status: 'Completed',
      isInvited: false,
      scoreAchieved: '92%',
      submissionId: 'SUB-9001',
    });
  });

  test('matchInvitationForApplication matches invitation by company or role', () => {
    const invites = [
      { id: 'INV-9', company: 'TechFlow Systems', jobRole: 'Frontend', status: 'Opened' },
    ];
    expect(
      matchInvitationForApplication(invites, { company: 'TechFlow Systems', title: 'Engineer' })
    ).toEqual(invites[0]);
    expect(
      matchInvitationForApplication(invites, { company: 'Other Co', title: 'Unknown Role' })
    ).toBeNull();
  });

  test('mergeCandidateAssessments omits partial scoreAchieved while final grading is pending and keeps finalScore when graded', () => {
    const merged = mergeCandidateAssessments({
      invitations: [
        {
          id: 'INV-PENDING',
          assessmentId: 11,
          assessmentCode: 'A-11',
          assessmentTitle: 'Pending Review Test',
          status: 'Completed',
          submissionAutoScore: 100,
          submissionFinalScore: null,
        },
        {
          id: 'INV-GRADED',
          assessmentId: 12,
          assessmentCode: 'A-12',
          assessmentTitle: 'Final Graded Test',
          status: 'Completed',
          submissionAutoScore: 80,
          submissionFinalScore: 88,
        },
      ],
    });

    expect(merged[0]).toMatchObject({ id: 'A-11', status: 'Completed', scoreAchieved: null });
    expect(merged[1]).toMatchObject({ id: 'A-12', status: 'Completed', scoreAchieved: '88%' });
  });

  test('isRoleRedundantInTitle detects overlapping title and role labels cleanly', () => {
    expect(
      isRoleRedundantInTitle('Senior Software Engineer — React Assessment', 'Senior Software Engineer — React')
    ).toBe(true);
    expect(isRoleRedundantInTitle('System Design & Architecture Quiz', 'Backend Tech Lead')).toBe(false);
    expect(isRoleRedundantInTitle('', 'Backend Tech Lead')).toBe(false);
  });

  test('getStatusFilterCounts counts Pending, In Progress, Completed, and Expired items', () => {
    const counts = getStatusFilterCounts([
      { status: 'Pending' },
      { status: 'In Progress' },
      { status: 'Completed' },
      { status: 'Expired' },
      { status: 'Completed' },
    ]);
    expect(counts).toEqual({
      All: 5,
      Pending: 1,
      'In Progress': 1,
      Completed: 2,
      Expired: 1,
    });
  });

  test('filterPendingAssessmentInvites keeps Sent/Opened/Started sorted newest first', () => {
    const filtered = filterPendingAssessmentInvites([
      { id: 'INV-COMPLETED', status: 'Completed', sentAt: '2026-12-26T10:00:00Z' },
      { id: 'INV-EXPIRED', status: 'Expired', sentAt: '2026-12-27T10:00:00Z' },
      { id: 'INV-SKIPPED', status: 'Skipped', sentAt: '2026-12-27T11:00:00Z' },
      { id: 'INV-OLD-SENT', status: 'Sent', sentAt: '2026-12-24T09:00:00Z' },
      { id: 'INV-STARTED', status: 'Started', createdAt: '2026-12-25T15:00:00Z' },
      { id: 'INV-NEW-OPENED', status: 'Opened', sentAt: '2026-12-26T18:00:00Z' },
    ]);

    expect(filtered.map((item) => item.id)).toEqual([
      'INV-NEW-OPENED',
      'INV-STARTED',
      'INV-OLD-SENT',
    ]);
  });

  test('buildAssessmentNotifications maps active, completed, and expired invitations and excludes Skipped', () => {
    const notifications = buildAssessmentNotifications([
      {
        id: 'INV-1',
        assessmentCode: 'A-1001',
        assessmentTitle: 'Senior React Assessment',
        company: 'IntelliHire',
        jobRole: 'Frontend Engineer',
        inviteMode: 'Mandatory',
        duration: 60,
        status: 'Sent',
        sentAt: '2026-12-27T08:00:00Z',
        expiresAt: '2026-12-30T08:00:00Z',
      },
      {
        id: 'INV-2',
        assessmentCode: 'A-1002',
        assessmentTitle: 'System Design',
        status: 'Started',
        sentAt: '2026-12-26T08:00:00Z',
      },
      {
        id: 'INV-3',
        assessmentCode: 'A-1003',
        assessmentTitle: 'Backend API Test',
        status: 'Completed',
        sentAt: '2026-12-25T08:00:00Z',
        completedAt: '2026-12-25T10:00:00Z',
      },
      {
        id: 'INV-4',
        assessmentCode: 'A-1004',
        assessmentTitle: 'Expired Assessment',
        status: 'Expired',
        sentAt: '2026-12-20T08:00:00Z',
      },
      {
        id: 'INV-SKIP',
        assessmentCode: 'A-1005',
        assessmentTitle: 'Skipped Assessment',
        status: 'Skipped',
        sentAt: '2026-12-27T09:00:00Z',
      },
    ]);

    expect(notifications).toHaveLength(4);
    expect(notifications.find((n) => n.id === 'INV-SKIP')).toBeUndefined();

    expect(notifications[0]).toMatchObject({
      id: 'INV-1',
      assessmentCode: 'A-1001',
      title: 'Senior React Assessment',
      company: 'IntelliHire',
      jobRole: 'Frontend Engineer',
      mode: 'Mandatory',
      duration: 60,
      status: 'Sent',
      isPending: true,
      isUnread: true,
      targetPath: '/a/A-1001',
    });
    expect(typeof notifications[0].actionLabel).toBe('string');
    expect(notifications[0].actionLabel.length).toBeGreaterThan(0);

    expect(notifications[1]).toMatchObject({
      id: 'INV-2',
      status: 'Started',
      isPending: true,
      targetPath: '/a/A-1002',
    });

    expect(notifications[2]).toMatchObject({
      id: 'INV-3',
      status: 'Completed',
      isPending: false,
      isUnread: false,
      targetPath: '/candidate/assessments',
    });

    expect(notifications[3]).toMatchObject({
      id: 'INV-4',
      status: 'Expired',
      isPending: false,
      isUnread: false,
      targetPath: '/candidate/assessments',
    });
  });
});
