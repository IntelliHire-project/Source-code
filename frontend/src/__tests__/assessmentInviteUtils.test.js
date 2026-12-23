import {
  parseEmailEntries,
  copyToClipboard,
  buildInvitePayload,
  isQuestionAnswered,
  buildAssessmentDraftKey,
  loadAssessmentDraft,
  saveAssessmentDraft,
  clearAssessmentDraft,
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
});
