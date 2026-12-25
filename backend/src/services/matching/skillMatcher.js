/**
 * skillMatcher.js
 * Deterministic skill normalization, word-boundary matching, and weighted scoring.
 */

const SKILL_SYNONYMS = {
  react: 'React.js',
  reactjs: 'React.js',
  'react.js': 'React.js',
  node: 'Node.js',
  nodejs: 'Node.js',
  'node.js': 'Node.js',
  js: 'JavaScript',
  javascript: 'JavaScript',
  ecmascript: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  postgres: 'PostgreSQL',
  postgresql: 'PostgreSQL',
  psql: 'PostgreSQL',
  rest: 'REST APIs',
  restful: 'REST APIs',
  'rest api': 'REST APIs',
  'rest apis': 'REST APIs',
  'restful api': 'REST APIs',
  'restful apis': 'REST APIs',
  k8s: 'Kubernetes',
  kubernetes: 'Kubernetes',
  aws: 'AWS',
  'amazon web services': 'AWS',
  docker: 'Docker',
  python: 'Python',
  fastapi: 'FastAPI',
  redis: 'Redis',
  'ci/cd': 'CI/CD',
  cicd: 'CI/CD',
  git: 'Git',
  'tailwind css': 'Tailwind CSS',
  tailwindcss: 'Tailwind CSS',
  tailwind: 'Tailwind CSS',
  redux: 'Redux',
  mongodb: 'MongoDB',
  mongo: 'MongoDB',
  linux: 'Linux',
  golang: 'Go',
  go: 'Go',
  java: 'Java',
  'c++': 'C++',
  cpp: 'C++',
  'c#': 'C#',
  csharp: 'C#',
  c: 'C',
};

const normalizeSkillName = (name) => {
  const trimmed = String(name || '').trim();
  if (!trimmed) return '';
  const canonical = SKILL_SYNONYMS[trimmed.toLowerCase()];
  return canonical || trimmed;
};

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Checks whether a skill appears in raw text using strict boundaries to avoid false positives
 * (e.g. Java vs JavaScript, Go vs Google, C vs C++/C#/CSS, REST vs restaurant).
 */
const textContainsSkill = (rawText, skillName) => {
  if (!rawText || !skillName) return false;
  const canonical = normalizeSkillName(skillName).toLowerCase();

  // Collect all aliases that map to the same canonical skill (plus the raw skill name)
  const aliases = new Set([String(skillName).trim().toLowerCase(), canonical]);
  Object.entries(SKILL_SYNONYMS).forEach(([alias, target]) => {
    if (target.toLowerCase() === canonical) aliases.add(alias);
  });

  for (const term of aliases) {
    if (term === 'c++') {
      if (/(?:^|\W)c\+\+(?=$|\W)/i.test(rawText)) return true;
    } else if (term === 'c#') {
      if (/(?:^|\W)c#(?=$|\W)/i.test(rawText)) return true;
    } else if (term === 'c') {
      if (/(?:^|[\s,;/(\[])c(?=$|[\s,;/)}\]])(?!\+|#)/i.test(rawText)) return true;
    } else if (term === 'java') {
      if (/\bjava\b(?!\s*script)/i.test(rawText)) return true;
    } else if (term === 'go') {
      if (/\bgo\b(?!\s*gle|\s*lang|\s+to\b)/i.test(rawText)) return true;
    } else if (term === 'rest') {
      if (/\brest\b(?!\w|\s*aurant)/i.test(rawText)) return true;
    } else {
      const pattern = new RegExp(`(?:^|\\W)${escapeRegex(term)}(?=$|\\W)`, 'i');
      if (pattern.test(rawText)) return true;
    }
  }
  return false;
};

/**
 * Normalizes job skill entries (supports both weighted objects and legacy strings).
 */
const normalizeJobSkills = (skills = []) => {
  if (!Array.isArray(skills)) return [];
  return skills
    .map((item) => {
      if (typeof item === 'string') {
        const name = item.trim();
        return name ? { name, importance_weight: 3, is_required: true } : null;
      }
      if (item && typeof item === 'object') {
        const name = String(item.name || item.skill || item.skill_name || '').trim();
        if (!name) return null;
        const weight = Number(item.importance_weight ?? item.weight ?? 3);
        return {
          name,
          importance_weight: Number.isFinite(weight) ? Math.min(5, Math.max(1, weight)) : 3,
          is_required: item.is_required !== undefined ? Boolean(item.is_required) : true,
        };
      }
      return null;
    })
    .filter(Boolean);
};

/**
 * Evaluates candidate skills against job skill requirements.
 */
const matchSkills = (jobSkills = [], candidateSkills = [], rawText = '') => {
  const normalizedJobSkills = normalizeJobSkills(jobSkills);
  if (normalizedJobSkills.length === 0) {
    return {
      score: 100,
      matchedSkills: [],
      missingRequiredSkills: [],
      missingPreferredSkills: [],
      totalWeight: 0,
      matchedWeight: 0,
    };
  }

  const candidateNormalizedSet = new Set(
    (Array.isArray(candidateSkills) ? candidateSkills : [])
      .map((s) => normalizeSkillName(typeof s === 'string' ? s : s?.name).toLowerCase())
      .filter(Boolean)
  );

  let totalWeight = 0;
  let matchedWeight = 0;
  const matchedSkills = [];
  const missingRequiredSkills = [];
  const missingPreferredSkills = [];

  for (const jobSkill of normalizedJobSkills) {
    const weight = jobSkill.importance_weight;
    totalWeight += weight;

    const canonicalJobSkill = normalizeSkillName(jobSkill.name).toLowerCase();
    const isMatched =
      candidateNormalizedSet.has(canonicalJobSkill) ||
      candidateNormalizedSet.has(jobSkill.name.toLowerCase()) ||
      textContainsSkill(rawText, jobSkill.name);

    if (isMatched) {
      matchedWeight += weight;
      matchedSkills.push(jobSkill.name);
    } else if (jobSkill.is_required) {
      missingRequiredSkills.push(jobSkill.name);
    } else {
      missingPreferredSkills.push(jobSkill.name);
    }
  }

  const rawScore = totalWeight > 0 ? (matchedWeight / totalWeight) * 100 : 100;
  const score = Math.round(rawScore * 100) / 100;

  return {
    score,
    rawScore,
    matchedSkills,
    missingRequiredSkills,
    missingPreferredSkills,
    totalWeight,
    matchedWeight,
  };
};

module.exports = {
  SKILL_SYNONYMS,
  normalizeSkillName,
  textContainsSkill,
  normalizeJobSkills,
  matchSkills,
};
