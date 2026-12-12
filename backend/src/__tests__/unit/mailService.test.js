const mockSendMail = jest.fn();

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({
    sendMail: mockSendMail,
  })),
}));

jest.mock('../../../key', () => ({
  appUrl: '',
  smtpHost: '',
  smtpPort: '',
  smtpUser: '',
  smtpPass: '',
  mailFrom: '',
}));

const nodemailer = require('nodemailer');
const keys = require('../../../key');
const {
  resolveBaseUrl,
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendAssessmentInviteEmail,
  sendInterviewReminderEmail,
} = require('../../services/mailService');

describe('mailService', () => {
  beforeEach(() => {
    keys.appUrl = '';
    keys.smtpHost = '';
    keys.smtpPort = '';
    keys.smtpUser = '';
    keys.smtpPass = '';
    keys.mailFrom = '';
    mockSendMail.mockReset().mockResolvedValue({ messageId: 'msg-1' });
    nodemailer.createTransport.mockClear();
  });

  test('resolveBaseUrl defaults cleanly and strips trailing slashes', () => {
    expect(resolveBaseUrl()).toBe('http://localhost:3000');
    keys.appUrl = 'https://app.intellihire.com/';
    expect(resolveBaseUrl()).toBe('https://app.intellihire.com');
    expect(resolveBaseUrl('http://localhost:8080/')).toBe('http://localhost:8080');
  });

  test('sendAssessmentInviteEmail falls back to dev console mode when SMTP_HOST is unset', async () => {
    const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

    const res = await sendAssessmentInviteEmail({
      to: 'alex@example.com',
      candidateName: 'Alex Rivera',
      assessmentTitle: 'Senior React Assessment',
      assessmentCode: 'A-1001',
      jobRole: 'Senior Frontend Engineer',
      company: 'TechFlow',
      duration: 45,
      passingScore: 75,
      inviteMode: 'Mandatory',
      rawToken: 'tok-abc-123',
      appUrl: 'http://localhost:8080/',
    });

    expect(res).toEqual({
      delivered: false,
      inviteUrl: 'http://localhost:8080/a/A-1001?invite=tok-abc-123',
    });
    expect(nodemailer.createTransport).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  test('sendAssessmentInviteEmail dispatches escaped HTML and text email when SMTP_HOST is configured', async () => {
    keys.appUrl = 'https://intellihire.example.com';
    keys.smtpHost = 'smtp.example.com';
    keys.smtpPort = '465';
    keys.smtpUser = 'mailer@example.com';
    keys.smtpPass = 'secret';
    keys.mailFrom = 'IntelliHire <no-reply@intellihire.example.com>';

    const res = await sendAssessmentInviteEmail({
      to: 'alex@example.com',
      candidateName: '<Alex & Co>',
      assessmentTitle: 'Full Stack <Node>',
      assessmentCode: 'A-1002',
      jobRole: 'Backend Engineer',
      company: 'Acme Inc',
      duration: 60,
      passingScore: 70,
      inviteMode: 'Optional',
      expiresAt: '2026-12-08T12:00:00.000Z',
      rawToken: 'rawtoken999',
    });

    expect(res).toEqual({
      delivered: true,
      inviteUrl: 'https://intellihire.example.com/a/A-1002?invite=rawtoken999',
    });
    expect(nodemailer.createTransport).toHaveBeenCalledWith({
      host: 'smtp.example.com',
      port: 465,
      secure: true,
      auth: { user: 'mailer@example.com', pass: 'secret' },
    });
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'IntelliHire <no-reply@intellihire.example.com>',
        to: 'alex@example.com',
        subject: 'Assessment Invitation: Full Stack <Node> (Acme Inc)',
        text: expect.stringContaining('https://intellihire.example.com/a/A-1002?invite=rawtoken999'),
        html: expect.stringContaining('&lt;Alex &amp; Co&gt;'),
      })
    );
    expect(mockSendMail.mock.calls[0][0].html).toContain('Full Stack &lt;Node&gt;');
  });

  test('sendAssessmentInviteEmail validates required recipient email and token', async () => {
    await expect(
      sendAssessmentInviteEmail({ to: '', assessmentCode: 'A-1001', rawToken: 'abc' })
    ).rejects.toThrow('Recipient email address is required.');

    await expect(
      sendAssessmentInviteEmail({ to: 'alex@example.com', assessmentCode: 'A-1001', rawToken: '' })
    ).rejects.toThrow('Invitation token is required to send assessment email.');
  });

  test('existing verification and password reset emails remain compatible', async () => {
    keys.appUrl = 'http://localhost:3000';
    await expect(
      sendVerificationEmail({ to: 'u@example.com', fullName: 'User', token: 'v1' })
    ).resolves.toEqual({
      delivered: false,
      verificationUrl: 'http://localhost:3000/verify-email?token=v1',
    });
    await expect(
      sendPasswordResetEmail({ to: 'u@example.com', fullName: 'User', token: 'r1' })
    ).resolves.toEqual({
      delivered: false,
      resetUrl: 'http://localhost:3000/reset-password?token=r1',
    });
  });

  test('sendInterviewReminderEmail falls back to dev console mode when SMTP_HOST is unset', async () => {
    const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

    const res = await sendInterviewReminderEmail({
      candidateEmail: 'alice@example.com',
      candidateName: 'Alice Fernando',
      panelEmails: 'saman@company.com, nirosha@company.com, saman@company.com',
      type: '24h',
      jobPosition: 'Senior Software Engineer',
    });

    expect(res).toEqual({
      delivered: false,
      mode: 'dev-fallback',
      recipients: ['alice@example.com', 'saman@company.com', 'nirosha@company.com'],
      type: '24h',
      subject: 'Interview Reminder (24h): Senior Software Engineer - Alice Fernando',
    });
    expect(nodemailer.createTransport).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  test('sendInterviewReminderEmail dispatches escaped HTML and text email via SMTP when configured', async () => {
    keys.smtpHost = 'smtp.example.com';
    keys.smtpPort = '587';
    keys.smtpUser = 'mailer@example.com';
    keys.smtpPass = 'secret';
    keys.mailFrom = 'IntelliHire <noreply@intellihire.com>';

    const res = await sendInterviewReminderEmail({
      candidateEmail: 'alice@example.com',
      candidateName: 'Alice <Lead>',
      panelEmails: ['saman@company.com'],
      type: '1h',
      jobPosition: 'Senior Software Engineer',
      round: 'Technical Interview',
      interviewDate: '2026-12-15',
      startTime: '09:00 AM',
      endTime: '10:00 AM',
      meetingLink: 'https://meet.google.com/abc-defg-hij',
      interviewType: 'Online',
    });

    expect(res).toEqual({
      delivered: true,
      mode: 'smtp',
      recipients: ['alice@example.com', 'saman@company.com'],
      type: '1h',
      subject: 'Interview Reminder (1h): Senior Software Engineer - Alice <Lead>',
      messageId: 'msg-1',
    });
    expect(nodemailer.createTransport).toHaveBeenCalledTimes(1);
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'IntelliHire <noreply@intellihire.com>',
        to: 'alice@example.com, saman@company.com',
        subject: 'Interview Reminder (1h): Senior Software Engineer - Alice <Lead>',
        text: expect.stringContaining('Time: 09:00 AM - 10:00 AM'),
        html: expect.stringContaining('Alice &lt;Lead&gt;'),
      })
    );
    expect(mockSendMail.mock.calls[0][0].html).toContain('https://meet.google.com/abc-defg-hij');
  });

  test('sendInterviewReminderEmail throws when no recipient email address is provided', async () => {
    await expect(
      sendInterviewReminderEmail({ candidateEmail: '  ', panelEmails: [] })
    ).rejects.toThrow('At least one recipient email address is required for interview reminder.');
  });
});
