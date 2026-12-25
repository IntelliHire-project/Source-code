/**
 * projectMatcher.js
 * Evaluates project keywords and certification requirements.
 */

const { textContainsSkill } = require('./skillMatcher');

const parseCsvKeywords = (input) => {
  if (Array.isArray(input)) {
    return input.map((v) => String(v || '').trim()).filter(Boolean);
  }
  return String(input || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
};

const flattenCandidateText = (candidateData = {}) => {
  const parts = [];
  if (candidateData.rawText) parts.push(candidateData.rawText);
  if (candidateData.bio) parts.push(candidateData.bio);

  for (const field of ['projects', 'certifications', 'skills']) {
    const arr = candidateData[field];
    if (Array.isArray(arr)) {
      arr.forEach((item) => {
        if (typeof item === 'string') parts.push(item);
        else if (item && typeof item === 'object') {
          parts.push([item.title, item.name, item.description].filter(Boolean).join(' '));
        }
      });
    } else if (typeof arr === 'string') {
      parts.push(arr);
    }
  }

  if (Array.isArray(candidateData.experience)) {
    candidateData.experience.forEach((exp) => {
      if (typeof exp === 'string') parts.push(exp);
      else if (exp && typeof exp === 'object') {
        parts.push([exp.title, exp.description].filter(Boolean).join(' '));
      }
    });
  }

  return parts.join('\n');
};

/**
 * Matches required project keywords and certification requirements.
 */
const matchProjectsAndCertifications = (
  projectRequirements = '',
  certificationRequirements = '',
  candidateData = {}
) => {
  const projects = parseCsvKeywords(projectRequirements);
  const certs = parseCsvKeywords(certificationRequirements);

  if (projects.length === 0 && certs.length === 0) {
    return {
      score: 100,
      matchedProjects: [],
      missingProjects: [],
      matchedCertifications: [],
      missingCertifications: [],
    };
  }

  const corpus = flattenCandidateText(candidateData);

  const matchedProjects = [];
  const missingProjects = [];
  for (const kw of projects) {
    if (textContainsSkill(corpus, kw) || corpus.toLowerCase().includes(kw.toLowerCase())) {
      matchedProjects.push(kw);
    } else {
      missingProjects.push(kw);
    }
  }

  const matchedCertifications = [];
  const missingCertifications = [];
  for (const cert of certs) {
    if (textContainsSkill(corpus, cert) || corpus.toLowerCase().includes(cert.toLowerCase())) {
      matchedCertifications.push(cert);
    } else {
      missingCertifications.push(cert);
    }
  }

  const projectRatio = projects.length > 0 ? matchedProjects.length / projects.length : 0;
  const certRatio = certs.length > 0 ? matchedCertifications.length / certs.length : 0;

  let rawScore = 100;
  if (projects.length > 0 && certs.length > 0) {
    rawScore = projectRatio * 50 + certRatio * 50;
  } else if (projects.length > 0) {
    rawScore = projectRatio * 100;
  } else if (certs.length > 0) {
    rawScore = certRatio * 100;
  }

  return {
    score: Math.round(rawScore * 100) / 100,
    rawScore,
    matchedProjects,
    missingProjects,
    matchedCertifications,
    missingCertifications,
  };
};

module.exports = {
  parseCsvKeywords,
  matchProjectsAndCertifications,
};
