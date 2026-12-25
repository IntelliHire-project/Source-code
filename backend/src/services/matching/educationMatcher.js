/**
 * educationMatcher.js
 * Deterministic degree-level ranking and academic field alignment.
 */

const EDUCATION_RANKS = {
  none: 0,
  'high school': 1,
  diploma: 2,
  associate: 2,
  hnd: 2,
  bachelor: 3,
  master: 4,
  phd: 5,
  doctorate: 5,
};

const RELATED_FIELD_GROUPS = [
  [
    'computer science',
    'software engineering',
    'information technology',
    'computer engineering',
    'data science',
    'artificial intelligence',
    'information systems',
    'computing',
    'cyber security',
    'cybersecurity',
  ],
  ['electrical engineering', 'electronic engineering', 'electronics', 'telecommunications'],
  ['business administration', 'management', 'finance', 'accounting', 'economics', 'marketing'],
];

const detectEducationRank = (text = '') => {
  const lower = String(text).toLowerCase();
  if (/\b(ph\.?d|doctorate|doctor of philosophy)\b/.test(lower)) return 5;
  if (/\b(master|m\.?sc|m\.?tech|m\.?eng|mba|m\.?s\.?)\b/.test(lower)) return 4;
  if (/\b(bachelor|b\.?sc|b\.?tech|b\.?eng|b\.?e\.?|b\.?s\.?|b\.?a\.?|undergraduate)\b/.test(lower)) {
    return 3;
  }
  if (/\b(diploma|associate|hnd|higher national diploma|ndt)\b/.test(lower)) return 2;
  if (/\b(high school|a\/l|o\/l|gce|secondary|matriculation)\b/.test(lower)) return 1;
  return 0;
};

const fieldsAreRelated = (candidateText, requiredField) => {
  const req = String(requiredField || '').trim().toLowerCase();
  const cand = String(candidateText || '').toLowerCase();
  if (!req) return { exact: true, related: true };

  if (cand.includes(req)) {
    return { exact: true, related: true };
  }

  for (const group of RELATED_FIELD_GROUPS) {
    const reqInGroup = group.some((f) => req.includes(f) || f.includes(req));
    const candInGroup = group.some((f) => cand.includes(f));
    if (reqInGroup && candInGroup) {
      return { exact: false, related: true };
    }
  }

  return { exact: false, related: false };
};

/**
 * Evaluates candidate education against required level and field.
 */
const matchEducation = (
  requiredLevel = 'None',
  requiredField = '',
  candidateEducation = [],
  rawText = ''
) => {
  const reqKey = String(requiredLevel || 'None').trim().toLowerCase();
  const reqRank = EDUCATION_RANKS[reqKey] ?? 0;

  if (reqRank === 0) {
    return { score: 100, candidateMaxRank: 0, reason: 'No formal education requirement' };
  }

  const eduTexts = (Array.isArray(candidateEducation) ? candidateEducation : []).map((item) => {
    if (typeof item === 'string') return item;
    return [item?.title, item?.degree, item?.field, item?.school].filter(Boolean).join(' ');
  });

  if (eduTexts.length === 0 && rawText) {
    eduTexts.push(rawText);
  }

  let bestScore = 0;
  let candidateMaxRank = 0;

  for (const text of eduTexts) {
    const rank = detectEducationRank(text);
    if (rank > candidateMaxRank) candidateMaxRank = rank;
    if (rank === 0) continue;

    const { exact, related } = fieldsAreRelated(text, requiredField);

    let entryScore = 0;
    if (rank >= reqRank && exact) {
      entryScore = 100;
    } else if (rank >= reqRank && related) {
      entryScore = 80;
    } else if (rank >= 2 && rank < reqRank && (exact || related)) {
      entryScore = 50;
    }

    if (entryScore > bestScore) {
      bestScore = entryScore;
    }
  }

  return {
    score: bestScore,
    candidateMaxRank,
    requiredRank: reqRank,
  };
};

module.exports = {
  EDUCATION_RANKS,
  detectEducationRank,
  fieldsAreRelated,
  matchEducation,
};
