import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getActiveCVSkills } from '../../../api/authApi';

// Match normalized names exactly; similar skills are not assumed to be equivalent.
const normalizeSkill = (skill) => skill.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

function TargetSkills({ job }) {
  const [cvSkills, setCvSkills] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  // Vacancies may contain plain skill names or weighted skill objects.
  const skills = (job.skills || [])
    .map((skill) => typeof skill === 'string' ? skill : skill?.name || skill?.skill || skill?.skill_name)
    .filter((skill) => typeof skill === 'string' && skill.trim());
  const hasSkills = skills.length > 0;

  // Load active-CV skills only when the job has target skills to compare.
  useEffect(() => {
    if (!hasSkills) return undefined;
    let active = true;
    setCvSkills(null);
    setError('');
    setLoading(true);
    getActiveCVSkills()
      .then((response) => {
        if (!active) return;
        if (!Array.isArray(response?.skills) || !response.skills.every((skill) => typeof skill === 'string') ||
            !(response.activeCV === null || (response.activeCV && response.activeCV.id && typeof response.activeCV.name === 'string'))) {
          throw new Error('Invalid active CV skills response.');
        }
        setCvSkills(response);
      })
      .catch((err) => {
        if (!active) return;
        console.error('Could not load active CV skills:', err);
        setError(err.response?.data?.message || 'Could not check your CV skills. Please try again.');
      })
      .finally(() => { if (active) setLoading(false); });
    // Ignore a response if the job changes or the component unmounts.
    return () => { active = false; };
  }, [job.id, retry, hasSkills]);

  const extracted = new Set((cvSkills?.skills || []).map(normalizeSkill));

  return (
    <>
      {skills.length > 0 && (
        <section className="job-detail__card" aria-labelledby="target-skills-title">
          <h3 id="target-skills-title" className="job-detail__card-title">TARGET SKILLS</h3>
          <div className="job-detail__skill-tags">
            {skills.map((skill, index) => <span key={`${skill}-${index}`} className="job-detail__skill-tag">{skill}</span>)}
          </div>
        </section>
      )}
      <section className="job-detail__card job-detail__skill-comparison" aria-labelledby="skill-comparison-title">
        <h3 id="skill-comparison-title" className="job-detail__card-title">CV SKILL COMPARISON</h3>
        {!skills.length ? <p>No target skills were provided for this job.</p> : (
          <>
            {loading && <p role="status">Checking your active CV skills...</p>}
            {error && <p role="alert">{error} <button type="button" onClick={() => setRetry((value) => value + 1)}>Retry</button></p>}
            {cvSkills?.activeCV && (
              <p>Active CV: <strong className="job-detail__comparison-cv-name">{cvSkills.activeCV.name}</strong> · <Link to="/candidate/cv-management">Manage CVs</Link></p>
            )}
            {cvSkills && !cvSkills.activeCV && (
              <p>No active CV. Choose one in <Link to="/candidate/cv-management">CV Management</Link> to check your skills.</p>
            )}
            <ul className="job-detail__target-skill-list">
              {skills.map((skill, index) => {
                const found = cvSkills?.activeCV && extracted.has(normalizeSkill(skill));
                return (
                  <li key={`${skill}-${index}`}>
                    <span>{skill}</span>
                    {/* Do not label skills as missing when no active CV was checked. */}
                    {cvSkills?.activeCV && <span className={found ? 'job-detail__skill-found' : 'job-detail__skill-not-found'}>
                      {found ? 'Found in CV' : 'Not found in CV'}
                    </span>}
                  </li>
                );
              })}
            </ul>
            {cvSkills?.activeCV && <p>Matches use extracted skill names; similar terms may be missed. “Not found” does not mean you lack the skill.</p>}
          </>
        )}
      </section>
    </>
  );
}

export default TargetSkills;
