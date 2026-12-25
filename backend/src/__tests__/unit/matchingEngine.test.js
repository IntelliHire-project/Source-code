const {
  textContainsSkill,
  matchSkills,
} = require('../../services/matching/skillMatcher');
const { matchEducation } = require('../../services/matching/educationMatcher');
const {
  calculateTotalExperienceYears,
  matchExperience,
} = require('../../services/matching/experienceMatcher');
const { matchProjectsAndCertifications } = require('../../services/matching/projectMatcher');
const { evaluateCandidateMatch } = require('../../services/matching/matchingEngine');

describe('Matching Engine Unit Tests', () => {
  describe('skillMatcher boundary enforcement and synonyms', () => {
    test('enforces strict word boundaries to prevent false positives', () => {
      const text = 'Built JavaScript apps, went to Google restaurant, styled with CSS.';
      expect(textContainsSkill(text, 'Java')).toBe(false);
      expect(textContainsSkill(text, 'Go')).toBe(false);
      expect(textContainsSkill(text, 'C')).toBe(false);
      expect(textContainsSkill(text, 'REST')).toBe(false);

      expect(textContainsSkill('Expert in C++ and C# and Java backend', 'C++')).toBe(true);
      expect(textContainsSkill('Expert in C++ and C# and Java backend', 'C#')).toBe(true);
      expect(textContainsSkill('Expert in C++ and C# and Java backend', 'Java')).toBe(true);
    });

    test('normalizes canonical synonyms and distinguishes missing required vs preferred skills', () => {
      const jobSkills = [
        { name: 'React.js', importance_weight: 5, is_required: true },
        { name: 'PostgreSQL', importance_weight: 3, is_required: true },
        { name: 'Kubernetes', importance_weight: 2, is_required: false },
      ];
      const result = matchSkills(jobSkills, ['react', 'postgres']);

      expect(result.matchedSkills).toEqual(['React.js', 'PostgreSQL']);
      expect(result.missingRequiredSkills).toEqual([]);
      expect(result.missingPreferredSkills).toEqual(['Kubernetes']);
      expect(result.score).toBe(80);
    });
  });

  describe('educationMatcher deterministic hierarchy', () => {
    test('returns 100 for exact match, 80 for related field, 50 for lower tier, 0 for unrelated', () => {
      expect(
        matchEducation('Bachelor', 'Computer Science', ['BSc in Computer Science']).score
      ).toBe(100);
      expect(
        matchEducation('Bachelor', 'Computer Science', ['BSc in Software Engineering']).score
      ).toBe(80);
      expect(
        matchEducation('Bachelor', 'Computer Science', ['Diploma in Computer Science']).score
      ).toBe(50);
      expect(
        matchEducation('Bachelor', 'Computer Science', ['B.A. in History']).score
      ).toBe(0);
      expect(matchEducation('None', 'Computer Science', []).score).toBe(100);
    });
  });

  describe('experienceMatcher interval merging and boundaries', () => {
    test('merges overlapping employment intervals without inflating total years', () => {
      const years = calculateTotalExperienceYears([
        { period: 'Jan 2020 - Dec 2021' }, // 2.0 yrs
        { period: 'Jan 2021 - Dec 2022' }, // overlaps 2021; merged = Jan 2020 - Dec 2022 = 3.0 yrs
      ]);
      expect(years).toBe(3);
    });

    test('returns 100% for fresh graduate vacancies (min = 0) and caps exceeding experience at 100%', () => {
      expect(matchExperience(0, [], { explicitYears: 0 }).score).toBe(100);
      expect(matchExperience(3, [], { explicitYears: 10 }).score).toBe(100);
      expect(matchExperience(3, [], { explicitYears: 2.5 }).score).toBe(83.33);
    });
  });

  describe('projectMatcher', () => {
    test('evaluates project keywords and certifications with 50/50 split', () => {
      const res = matchProjectsAndCertifications(
        'REST APIs, Docker, Microservices',
        'AWS Certified Solutions Architect',
        {
          projects: ['Built REST APIs with Docker'],
          certifications: [],
        }
      );
      expect(res.matchedProjects).toEqual(['REST APIs', 'Docker']);
      expect(res.missingCertifications).toEqual(['AWS Certified Solutions Architect']);
      expect(res.score).toBe(33.33);
    });
  });

  describe('evaluateCandidateMatch full walkthrough', () => {
    test('reproduces the exact 84.74% weighted score from the algorithm specification', () => {
      const vacancy = {
        title: 'Full Stack Software Engineer',
        skill_weight: 50,
        education_weight: 20,
        experience_weight: 20,
        project_weight: 10,
        required_education_level: 'Bachelor',
        required_education_field: 'Computer Science',
        min_experience_years: 3.0,
        project_requirements: 'REST APIs, Docker, Microservices',
        certification_requirements: 'AWS Certified Solutions Architect',
        skills: [
          { name: 'React.js', importance_weight: 5, is_required: true },
          { name: 'Node.js', importance_weight: 5, is_required: true },
          { name: 'JavaScript', importance_weight: 4, is_required: true },
          { name: 'PostgreSQL', importance_weight: 3, is_required: false },
          { name: 'Docker', importance_weight: 2, is_required: false },
        ],
      };

      const candidate = {
        skills: ['React.js', 'Node.js', 'JavaScript', 'PostgreSQL'],
        education: [{ title: 'Bachelor of Science in Computer Science', period: '2021' }],
        totalExperienceYears: 2.5,
        projects: ['REST APIs with Docker'],
        certifications: [],
      };

      const result = evaluateCandidateMatch(vacancy, candidate);

      expect(result.skillsScore).toBe(89.47);
      expect(result.educationScore).toBe(100);
      expect(result.experienceScore).toBe(83.33);
      expect(result.projectsScore).toBe(33.33);
      expect(result.overallScore).toBe(84.74);
      expect(result.missingRequiredSkills).toEqual([]);
      expect(result.missingPreferredSkills).toEqual(['Docker']);
    });
  });
});
