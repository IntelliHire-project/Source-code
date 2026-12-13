import {
  parseEmailEntries,
  copyToClipboard,
  buildInvitePayload,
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
});
