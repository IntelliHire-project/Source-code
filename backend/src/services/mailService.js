const nodemailer = require("nodemailer");
const keys = require("../../key");
const { buildAssessmentInviteUrl } = require("../utils/assessmentInviteToken");

/**
 * Resolves the public frontend base URL without a trailing slash.
 */
const resolveBaseUrl = (appUrl = null) =>
  String(appUrl || keys.appUrl || "http://localhost:3000").trim().replace(/\/+$/, "");

/**
 * Escapes HTML special characters for safe email template rendering.
 */
const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * Trims and normalizes SMTP settings from environment keys.
 */
const readMailConfig = () => {
  const host = String(keys.smtpHost || "").trim();
  const port = Number(String(keys.smtpPort || "").trim()) || 587;
  const user = String(keys.smtpUser || "").trim();
  const pass = String(keys.smtpPass || "").trim();
  const mailFrom = String(keys.mailFrom || "").trim();
  return { host, port, user, pass, mailFrom };
};

/**
 * Creates a configured nodemailer transporter from environment settings.
 */
const createMailTransporter = (config = readMailConfig()) =>
  nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    auth: config.user ? { user: config.user, pass: config.pass } : undefined,
  });

/**
 * Builds the public verification URL used in verification emails.
 */
const buildVerificationUrl = (token) => `${keys.appUrl}/verify-email?token=${token}`;

/**
 * Builds the public password reset URL.
 */
const buildResetUrl = (token) => `${keys.appUrl}/reset-password?token=${token}`;

/**
 * Sends an account verification email.
 *
 * When SMTP credentials are configured in the environment this sends a real
 * email via nodemailer. Otherwise it falls back to a development mode that
 * logs the verification link to the console and returns it for testing.
 *
 * @param {object} options
 * @param {string} options.to - Recipient email address
 * @param {string} options.fullName - Recipient display name
 * @param {string} options.token - Raw verification token
 * @returns {Promise<{delivered: boolean, verificationUrl?: string}>}
 */
const sendVerificationEmail = async ({ to, fullName, token }) => {
  const verificationUrl = buildVerificationUrl(token);
  const mailConfig = readMailConfig();

  if (!mailConfig.host) {
    console.log(`[dev-mail] Verification email for ${to}: ${verificationUrl}`);
    return { delivered: false, verificationUrl };
  }

  const transporter = createMailTransporter(mailConfig);

  await transporter.sendMail({
    from: mailConfig.mailFrom || mailConfig.user || "no-reply@intellihire.local",
    to,
    subject: "Verify your IntelliHire account",
    text: `Hi ${fullName},\n\nPlease verify your email address by clicking the link below:\n${verificationUrl}\n\nThe link expires in 24 hours.\n\nIf you did not create an IntelliHire account, you can ignore this email.`,
    html: `<p>Hi ${fullName},</p><p>Please verify your email address by clicking the link below:</p><p><a href="${verificationUrl}">${verificationUrl}</a></p><p>The link expires in 24 hours.</p><p>If you did not create an IntelliHire account, you can ignore this email.</p>`,
  });

  return { delivered: true };
};

const sendPasswordResetEmail = async ({ to, fullName, token }) => {
  const resetUrl = buildResetUrl(token);
  const mailConfig = readMailConfig();

  if (!mailConfig.host) {
    console.log(`[dev-mail] Password reset email for ${to}: ${resetUrl}`);
    return { delivered: false, resetUrl };
  }

  const transporter = createMailTransporter(mailConfig);

  await transporter.sendMail({
    from: mailConfig.mailFrom || mailConfig.user || "no-reply@intellihire.local",
    to,
    subject: "Reset your IntelliHire password",
    text: `Hi ${fullName},\n\nPlease reset your password by clicking the link below:\n${resetUrl}\n\nThe link expires in 1 hour.\n\nIf you did not request a password reset, you can safely ignore this email.`,
    html: `<p>Hi ${fullName},</p><p>Please reset your password by clicking the link below:</p><p><a href="${resetUrl}">${resetUrl}</a></p><p>The link expires in 1 hour.</p><p>If you did not request a password reset, you can safely ignore this email.</p>`,
  });

  return { delivered: true };
};

/**
 * Sends a technical assessment invitation email containing a tokenized link.
 *
 * When SMTP_HOST is configured this dispatches a real email via nodemailer.
 * Otherwise it logs the link and returns it so development/testing stays unblocked.
 *
 * @param {object} options
 * @param {string} options.to - Candidate email address
 * @param {string} [options.candidateName] - Candidate display name
 * @param {string} [options.assessmentTitle] - Assessment title
 * @param {string|number} options.assessmentCode - Assessment code or ID (e.g. A-1001)
 * @param {string} [options.jobRole] - Target role
 * @param {string} [options.company] - Company name
 * @param {number} [options.duration=60] - Duration in minutes
 * @param {number} [options.passingScore=70] - Passing score percentage
 * @param {string} [options.inviteMode='Optional'] - Delivery requirement ('Mandatory'|'Optional')
 * @param {Date|string|null} [options.expiresAt=null] - Expiration timestamp
 * @param {string} options.rawToken - Raw single-invite token embedded in the URL
 * @param {string|null} [options.appUrl=null] - Optional override for frontend base URL
 * @returns {Promise<{delivered: boolean, inviteUrl: string}>}
 */
const sendAssessmentInviteEmail = async ({
  to,
  candidateName = "",
  assessmentTitle = "Technical Assessment",
  assessmentCode,
  jobRole = "",
  company = "IntelliHire",
  duration = 60,
  passingScore = 70,
  inviteMode = "Optional",
  expiresAt = null,
  rawToken,
  appUrl = null,
}) => {
  const recipientEmail = typeof to === "string" ? to.trim() : "";
  if (!recipientEmail) {
    throw new Error("Recipient email address is required.");
  }

  const token = typeof rawToken === "string" ? rawToken.trim() : "";
  if (!token) {
    throw new Error("Invitation token is required to send assessment email.");
  }

  const inviteUrl = buildAssessmentInviteUrl(resolveBaseUrl(appUrl), assessmentCode, token);
  const greetingName = candidateName && String(candidateName).trim() ? String(candidateName).trim() : "Candidate";
  const resolvedTitle = assessmentTitle && String(assessmentTitle).trim() ? String(assessmentTitle).trim() : "Technical Assessment";
  const resolvedCompany = company && String(company).trim() ? String(company).trim() : "IntelliHire";
  const resolvedRole = jobRole && String(jobRole).trim() ? String(jobRole).trim() : "";
  const modeLabel = String(inviteMode || "Optional").trim().toLowerCase() === "mandatory" ? "Mandatory" : "Optional";
  const parsedExpiry = expiresAt ? new Date(expiresAt) : null;
  const expiryText =
    parsedExpiry && !Number.isNaN(parsedExpiry.getTime())
      ? `${parsedExpiry.toLocaleString("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "UTC",
      })} UTC`
      : "72 hours";

  const subject = `Assessment Invitation: ${resolvedTitle} (${resolvedCompany})`;
  const text = [
    `Hi ${greetingName},`,
    "",
    `You have been invited by ${resolvedCompany} to complete the following assessment:`,
    `Assessment: ${resolvedTitle}`,
    resolvedRole ? `Role: ${resolvedRole}` : null,
    `Duration: ${Number(duration) || 60} minutes`,
    `Passing Score: ${Number(passingScore) || 70}%`,
    `Requirement: ${modeLabel}`,
    "",
    "Open the link below and sign in to your IntelliHire candidate account using this email address to start and submit your assessment:",
    inviteUrl,
    "",
    `This invitation expires on ${expiryText}.`,
    "",
    "Best regards,",
    `${resolvedCompany} Hiring Team`,
  ]
    .filter((line) => line !== null)
    .join("\n");

  const html = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
      <p style="margin-top: 0;">Hi ${escapeHtml(greetingName)},</p>
      <p>You have been invited by <strong>${escapeHtml(resolvedCompany)}</strong> to complete a technical assessment on IntelliHire.</p>
      <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 16px 0;">
        <p style="margin: 0 0 8px;"><strong>Assessment:</strong> ${escapeHtml(resolvedTitle)}</p>
        ${resolvedRole ? `<p style="margin: 0 0 8px;"><strong>Role:</strong> ${escapeHtml(resolvedRole)}</p>` : ""}
        <p style="margin: 0 0 8px;"><strong>Duration:</strong> ${Number(duration) || 60} minutes</p>
        <p style="margin: 0 0 8px;"><strong>Passing Score:</strong> ${Number(passingScore) || 70}%</p>
        <p style="margin: 0;"><strong>Requirement:</strong> ${escapeHtml(modeLabel)}</p>
      </div>
      <p>Please sign in to your IntelliHire candidate account with <strong>${escapeHtml(recipientEmail)}</strong> to begin and submit your assessment:</p>
      <p style="margin: 24px 0;">
        <a href="${escapeHtml(inviteUrl)}" style="display: inline-block; background-color: #4f46e5; color: #ffffff; text-decoration: none; font-weight: 600; padding: 12px 24px; border-radius: 8px;">Start Assessment</a>
      </p>
      <p style="font-size: 13px; color: #475569;">If the button above does not work, copy and paste this link into your browser:<br />
        <a href="${escapeHtml(inviteUrl)}" style="color: #4f46e5; word-break: break-all;">${escapeHtml(inviteUrl)}</a>
      </p>
      <p style="font-size: 13px; color: #64748b; margin-bottom: 0;">This invitation expires on <strong>${escapeHtml(expiryText)}</strong>.</p>
    </div>
  `;

  const mailConfig = readMailConfig();
  if (!mailConfig.host) {
    console.log(`[dev-mail] Assessment invite email for ${recipientEmail} (${assessmentCode}): ${inviteUrl}`);
    return { delivered: false, inviteUrl };
  }

  const transporter = createMailTransporter(mailConfig);
  await transporter.sendMail({
    from: mailConfig.mailFrom || mailConfig.user || "no-reply@intellihire.local",
    to: recipientEmail,
    subject,
    text,
    html,
  });

  return { delivered: true, inviteUrl };
};

/**
 * Normalizes a string, comma-separated string, or array of emails into unique trimmed addresses.
 */
const parseRecipientEmails = (value) => {
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  return Array.from(
    new Set(
      list
        .map((email) => (typeof email === "string" ? email.trim() : ""))
        .filter(Boolean)
    )
  );
};

/**
 * Sends an automated interview reminder email to the candidate and panel members.
 *
 * When SMTP_HOST is configured this dispatches a real email via nodemailer.
 * Otherwise it logs a development preview and returns dev-fallback metadata.
 *
 * @param {object} options
 * @param {string} [options.candidateEmail] - Candidate email address
 * @param {string} [options.candidateName='Candidate'] - Candidate display name
 * @param {string|string[]} [options.panelEmails=[]] - Panel member email address(es)
 * @param {string} [options.type='24h'] - Reminder trigger type ('24h' | '1h' | 'INSTANT')
 * @param {string} [options.jobPosition='Interview Session'] - Target job role
 * @param {string} [options.round=''] - Interview round name
 * @param {string} [options.interviewDate=''] - Scheduled interview date
 * @param {string} [options.startTime=''] - Scheduled start time
 * @param {string} [options.endTime=''] - Scheduled end time
 * @param {string} [options.meetingLink=''] - Online meeting link or venue note
 * @param {string} [options.interviewType='Online'] - Interview mode ('Online' | 'Physical')
 * @returns {Promise<{delivered: boolean, mode: string, recipients: string[], type: string, subject: string, messageId?: string|null}>}
 */
const sendInterviewReminderEmail = async ({
  candidateEmail = "",
  candidateName = "Candidate",
  panelEmails = [],
  type = "24h",
  jobPosition = "Interview Session",
  round = "",
  interviewDate = "",
  startTime = "",
  endTime = "",
  meetingLink = "",
  interviewType = "Online",
} = {}) => {
  const recipients = Array.from(
    new Set([...parseRecipientEmails(candidateEmail), ...parseRecipientEmails(panelEmails)])
  );

  if (recipients.length === 0) {
    throw new Error("At least one recipient email address is required for interview reminder.");
  }

  const resolvedType = type && String(type).trim() ? String(type).trim() : "24h";
  const resolvedName = candidateName && String(candidateName).trim() ? String(candidateName).trim() : "Candidate";
  const resolvedPosition = jobPosition && String(jobPosition).trim() ? String(jobPosition).trim() : "Interview Session";
  const resolvedRound = round && String(round).trim() ? String(round).trim() : "";
  const resolvedDate = interviewDate && String(interviewDate).trim() ? String(interviewDate).trim() : "";
  const resolvedMode = interviewType && String(interviewType).trim() ? String(interviewType).trim() : "Online";
  const timeSlot = [startTime, endTime]
    .map((val) => (val && String(val).trim() ? String(val).trim() : ""))
    .filter(Boolean)
    .join(" - ");
  const resolvedMeeting = meetingLink && String(meetingLink).trim() ? String(meetingLink).trim() : "";

  const subject = `Interview Reminder (${resolvedType}): ${resolvedPosition} - ${resolvedName}`;
  const text = [
    "Hello,",
    "",
    `This is an automated ${resolvedType} interview reminder from IntelliHire.`,
    `Candidate: ${resolvedName}`,
    `Position: ${resolvedPosition}`,
    resolvedRound ? `Round: ${resolvedRound}` : null,
    resolvedDate ? `Date: ${resolvedDate}` : null,
    timeSlot ? `Time: ${timeSlot}` : null,
    `Format: ${resolvedMode}`,
    resolvedMeeting ? `Meeting Link: ${resolvedMeeting}` : null,
    "",
    "Please join on time and ensure your calendar is updated.",
    "",
    "Best regards,",
    "IntelliHire Hiring Team",
  ]
    .filter((line) => line !== null)
    .join("\n");

  const html = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
      <p style="margin-top: 0;">Hello,</p>
      <p>This is an automated <strong>${escapeHtml(resolvedType)}</strong> interview reminder from <strong>IntelliHire</strong>.</p>
      <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 16px 0;">
        <p style="margin: 0 0 8px;"><strong>Candidate:</strong> ${escapeHtml(resolvedName)}</p>
        <p style="margin: 0 0 8px;"><strong>Position:</strong> ${escapeHtml(resolvedPosition)}</p>
        ${resolvedRound ? `<p style="margin: 0 0 8px;"><strong>Round:</strong> ${escapeHtml(resolvedRound)}</p>` : ""}
        ${resolvedDate ? `<p style="margin: 0 0 8px;"><strong>Date:</strong> ${escapeHtml(resolvedDate)}</p>` : ""}
        ${timeSlot ? `<p style="margin: 0 0 8px;"><strong>Time:</strong> ${escapeHtml(timeSlot)}</p>` : ""}
        <p style="margin: 0;"><strong>Format:</strong> ${escapeHtml(resolvedMode)}</p>
      </div>
      ${resolvedMeeting ? `<p><strong>Meeting Link:</strong> <a href="${escapeHtml(resolvedMeeting)}" style="color: #4f46e5;">${escapeHtml(resolvedMeeting)}</a></p>` : ""}
      <p style="font-size: 13px; color: #64748b; margin-bottom: 0;">Please join promptly and confirm your calendar schedule.</p>
    </div>
  `;

  if (!keys.smtpHost) {
    console.log(`[dev-mail] Interview reminder (${resolvedType}) for ${recipients.join(", ")}`);
    return {
      delivered: false,
      mode: "dev-fallback",
      recipients,
      type: resolvedType,
      subject,
    };
  }

  const transporter = createMailTransporter();
  const info = await transporter.sendMail({
    from: keys.mailFrom || keys.smtpUser || "no-reply@intellihire.local",
    to: recipients.join(", "),
    subject,
    text,
    html,
  });

  return {
    delivered: true,
    mode: "smtp",
    recipients,
    type: resolvedType,
    subject,
    messageId: info && info.messageId ? info.messageId : null,
  };
};

module.exports = {
  resolveBaseUrl,
  sendVerificationEmail,
  buildVerificationUrl,
  sendPasswordResetEmail,
  sendAssessmentInviteEmail,
  sendInterviewReminderEmail,
};
