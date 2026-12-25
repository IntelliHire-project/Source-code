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

  test('mergeCandidateAssessments deduplicates invitations and assessments and maps invite/draft/submission statuses', () => {
    const draftKey = buildAssessmentDraftKey({ userId: 10, assessmentId: 'A-2002' });
    saveAssessmentDraft(draftKey, { answers: { Q1: 0 } });

    const merged = mergeCandidateAssessments({
      userId: 10,
      assessments: [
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
      ],
      invitations: [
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
      ],
      submissions: [],
    });

    expect(merged).toHaveLength(3);
    expect(merged[0]).toMatchObject({
      id: 'A-1001',
      status: 'In Progress',
      isInvited: true,
      mode: 'Mandatory',
    });
    expect(merged[1]).toMatchObject({
      id: 'A-3003',
      status: 'Expired',
      isExpired: true,
      isInvited: true,
    });
    expect(merged[2]).toMatchObject({
      id: 'A-2002',
      status: 'In Progress',
      isInvited: false,
    });

    clearAssessmentDraft(draftKey);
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
});
