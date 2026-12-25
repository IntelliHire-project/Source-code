/**
 * experienceMatcher.js
 * Non-overlapping interval merging for total years of experience and boundary-safe scoring.
 */

const MONTH_MAP = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const parseMonthYear = (token, isEnd = false) => {
  const clean = String(token || '').trim().toLowerCase();
  if (!clean) return null;

  if (/^(present|current|now|ongoing|till\s*date|to\s*date)$/.test(clean)) {
    const now = new Date();
    return now.getFullYear() * 12 + now.getMonth() + 1;
  }

  const monthYear = clean.match(
    /^(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?,?\s*(19\d{2}|20\d{2})$/
  );
  if (monthYear) {
    const month = MONTH_MAP[monthYear[1].replace('.', '')];
    const year = parseInt(monthYear[2], 10);
    return year * 12 + month + (isEnd ? 1 : 0);
  }

  const slashYear = clean.match(/^(\d{1,2})[\/\-](19\d{2}|20\d{2})$/);
  if (slashYear) {
    const month = Math.min(11, Math.max(0, parseInt(slashYear[1], 10) - 1));
    const year = parseInt(slashYear[2], 10);
    return year * 12 + month + (isEnd ? 1 : 0);
  }

  const yearOnly = clean.match(/^(19\d{2}|20\d{2})$/);
  if (yearOnly) {
    const year = parseInt(yearOnly[1], 10);
    return year * 12 + (isEnd ? 12 : 0);
  }

  return null;
};

const DATE_RANGE_REGEX =
  /((?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?,?\s*)?(?:19\d{2}|20\d{2}|\d{1,2}[\/\-](?:19\d{2}|20\d{2})))\s*(?:-|–|—|to|till|until)\s*((?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?,?\s*)?(?:19\d{2}|20\d{2}|\d{1,2}[\/\-](?:19\d{2}|20\d{2})|present|current|now|ongoing|till\s*date|to\s*date))/i;

/**
 * Merges overlapping [startMonth, endMonth] intervals and returns total non-overlapping years.
 */
const calculateTotalExperienceYears = (candidateExperience = [], rawText = '') => {
  const intervals = [];

  for (const item of Array.isArray(candidateExperience) ? candidateExperience : []) {
    const text = typeof item === 'string' ? item : item?.period || '';
    const match = String(text).match(DATE_RANGE_REGEX);
    if (!match) continue;
    const start = parseMonthYear(match[1], false);
    const end = parseMonthYear(match[2], true);
    if (start !== null && end !== null && end > start) {
      intervals.push([start, end]);
    }
  }

  // Fallback: check explicit "X years experience" text if no date intervals were found
  if (intervals.length === 0 && rawText) {
    const yearsMention = String(rawText).match(/(\d+(?:\.\d+)?)\+?\s*(?:years?|yrs?)\s+(?:of\s+)?experience/i);
    if (yearsMention) {
      return Math.round(parseFloat(yearsMention[1]) * 100) / 100;
    }
  }

  if (intervals.length === 0) return 0;

  intervals.sort((a, b) => a[0] - b[0]);
  const merged = [intervals[0]];

  for (let i = 1; i < intervals.length; i += 1) {
    const [start, end] = intervals[i];
    const last = merged[merged.length - 1];
    if (start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }

  const totalMonths = merged.reduce((sum, [s, e]) => sum + (e - s), 0);
  return Math.round((totalMonths / 12) * 100) / 100;
};

/**
 * Evaluates candidate years against min_experience_years.
 * Fresh graduate roles (min_experience_years = 0) return 100%.
 */
const matchExperience = (minExperienceYears = 0, candidateExperience = [], options = {}) => {
  const requiredYears = Number(minExperienceYears) || 0;
  const candidateYears =
    options.explicitYears !== undefined && options.explicitYears !== null
      ? Number(options.explicitYears) || 0
      : calculateTotalExperienceYears(candidateExperience, options.rawText || '');

  if (requiredYears <= 0) {
    return {
      score: 100,
      candidateYears,
      requiredYears: 0,
    };
  }

  const ratio = Math.min(candidateYears / requiredYears, 1.0);
  const rawScore = ratio * 100;
  return {
    score: Math.round(rawScore * 100) / 100,
    rawScore,
    candidateYears,
    requiredYears,
  };
};

module.exports = {
  parseMonthYear,
  calculateTotalExperienceYears,
  matchExperience,
};
