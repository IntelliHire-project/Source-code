/**
 * Splits a single or comma/newline-separated email string into unique email entries.
 * @param {string} [rawInput='']
 * @returns {string[]}
 */
export const parseEmailEntries = (rawInput = '') => {
  const seen = new Set();
  const emails = [];
  String(rawInput)
    .split(/[\s,;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .forEach((entry) => {
      const key = entry.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        emails.push(entry);
      }
    });
  return emails;
};

/**
 * Safely copies text to the browser clipboard without throwing in restricted contexts.
 * @param {string} text
 */
export const copyToClipboard = (text) => {
  if (!text || typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return;
  }
  Promise.resolve(navigator.clipboard.writeText(text)).catch(() => {});
};

/**
 * Builds either a single-candidate or batch invitation API payload.
 * @param {object} options
 * @param {string[]} options.emails
 * @param {string} [options.candidateName='']
 * @param {string} [options.mode='Optional']
 * @param {number} [options.expiresInHours=72]
 * @returns {object}
 */
export const buildInvitePayload = ({
  emails = [],
  candidateName = '',
  mode = 'Optional',
  expiresInHours = 72,
}) => {
  const hours = Number(expiresInHours) || 72;
  if (emails.length === 1) {
    return {
      email: emails[0],
      name: candidateName.trim() || undefined,
      mode,
      expiresInHours: hours,
    };
  }
  return {
    recipients: emails.map((email) => ({ email })),
    mode,
    expiresInHours: hours,
  };
};
