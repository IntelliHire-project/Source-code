/**
 * matchingEngine.js
 * Orchestrates deterministic candidate-job matching across Skills, Education, Experience, and Projects.
 */

const { matchSkills } = require('./skillMatcher');
const { matchEducation } = require('./educationMatcher');
const { matchExperience } = require('./experienceMatcher');
const { matchProjectsAndCertifications } = require('./projectMatcher');

const round2 = (n) => Math.round(Number(n) * 100) / 100;

/**
 * Evaluates a candidate profile / extracted CV against a vacancy's weighted criteria.
 */
const evaluateCandidateMatch = (vacancy = {}, candidateData = {}) => {
  const skillWeightPct = Number(vacancy.skill_weight ?? 50);
  const eduWeightPct = Number(vacancy.education_weight ?? 20);
  const expWeightPct = Number(vacancy.experience_weight ?? 20);
  const projWeightPct = Number(vacancy.project_weight ?? 10);

  const rawText = candidateData.rawText || candidateData.raw_text || '';

  const skillResult = matchSkills(vacancy.skills || [], candidateData.skills || [], rawText);
  const eduResult = matchEducation(
    vacancy.required_education_level || 'None',
    vacancy.required_education_field || '',
    candidateData.education || [],
    rawText
  );
  const expResult = matchExperience(
    vacancy.min_experience_years ?? 0,
    candidateData.experience || [],
    {
      explicitYears: candidateData.totalExperienceYears ?? candidateData.experienceYears,
      rawText,
    }
  );
  const projResult = matchProjectsAndCertifications(
    vacancy.project_requirements || '',
    vacancy.certification_requirements || '',
    { ...candidateData, rawText }
  );

  const skillsContribution = (skillResult.rawScore ?? skillResult.score) * (skillWeightPct / 100);
  const educationContribution = eduResult.score * (eduWeightPct / 100);
  const experienceContribution = (expResult.rawScore ?? expResult.score) * (expWeightPct / 100);
  const projectsContribution = (projResult.rawScore ?? projResult.score) * (projWeightPct / 100);

  const overallScore = round2(
    skillsContribution +
      educationContribution +
      experienceContribution +
      projectsContribution
  );

  const explanationParts = [
    `Skills: ${skillResult.score}% (${skillResult.matchedSkills.length}/${
      skillResult.matchedSkills.length +
      skillResult.missingRequiredSkills.length +
      skillResult.missingPreferredSkills.length
    } matched)`,
    `Education: ${eduResult.score}%`,
    `Experience: ${expResult.score}% (${expResult.candidateYears} yrs vs ${expResult.requiredYears} yrs req)`,
    `Projects/Certs: ${projResult.score}%`,
  ];

  if (skillResult.missingRequiredSkills.length > 0) {
    explanationParts.push(`Missing required skills: ${skillResult.missingRequiredSkills.join(', ')}`);
  }

  return {
    overallScore,
    skillsScore: round2(skillResult.score),
    educationScore: round2(eduResult.score),
    experienceScore: round2(expResult.score),
    projectsScore: round2(projResult.score),
    matchedSkills: skillResult.matchedSkills,
    missingRequiredSkills: skillResult.missingRequiredSkills,
    missingPreferredSkills: skillResult.missingPreferredSkills,
    scoreBreakdown: {
      weights: {
        skill: skillWeightPct,
        education: eduWeightPct,
        experience: expWeightPct,
        project: projWeightPct,
      },
      contributions: {
        skills: round2(skillsContribution),
        education: round2(educationContribution),
        experience: round2(experienceContribution),
        projects: round2(projectsContribution),
      },
      experienceYears: {
        candidate: expResult.candidateYears,
        required: expResult.requiredYears,
      },
      projects: {
        matched: projResult.matchedProjects,
        missing: projResult.missingProjects,
      },
      certifications: {
        matched: projResult.matchedCertifications,
        missing: projResult.missingCertifications,
      },
    },
    explanation: explanationParts.join(' | '),
  };
};

module.exports = {
  evaluateCandidateMatch,
};
