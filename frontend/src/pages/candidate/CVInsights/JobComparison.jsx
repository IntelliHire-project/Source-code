import React, { useEffect, useRef, useState } from 'react';
import { compareCVToJob } from '../../../api/authApi';

const MAX_DESCRIPTION_LENGTH = 15000;

function JobComparison({ cvId, cvName }) {
  const [jobDescription, setJobDescription] = useState('');
  const [comparison, setComparison] = useState(null);
  const [comparisonError, setComparisonError] = useState('');
  const [isComparing, setIsComparing] = useState(false);
  const requestRef = useRef(0);

  useEffect(() => {
    requestRef.current += 1;
    setComparison(null);
    setComparisonError('');
    setIsComparing(false);
    return () => { requestRef.current += 1; };
  }, [cvId]);

  const descriptionTooLong = jobDescription.length > MAX_DESCRIPTION_LENGTH;

  const changeDescription = (value) => {
    requestRef.current += 1;
    setJobDescription(value);
    setComparison(null);
    setComparisonError('');
    setIsComparing(false);
  };

  const handleCompare = async () => {
    if (!cvId || !jobDescription.trim() || descriptionTooLong || isComparing) return;
    const requestId = ++requestRef.current;
    setComparison(null);
    setComparisonError('');
    setIsComparing(true);
    try {
      const response = await compareCVToJob(cvId, jobDescription);
      if (requestId !== requestRef.current) return;
      if (!Array.isArray(response.comparison?.requirements)) {
        throw new Error('Invalid comparison response.');
      }
      setComparison(response.comparison);
    } catch (error) {
      if (requestId !== requestRef.current) return;
      console.error('Could not compare CV with job:', error);
      setComparisonError(error.response?.data?.message || 'Could not compare your CV with this job. Please try again.');
    } finally {
      if (requestId === requestRef.current) setIsComparing(false);
    }
  };

  return (
    <section className="job-comparison" id="job-comparison" aria-labelledby="job-comparison-title">
      <h2 id="job-comparison-title">Job comparison</h2>
      <p>Paste a job description to compare it with {cvName || 'a selected CV'}.</p>
      <div className="job-comparison__controls">
        <label>
          Job description
          <textarea
            value={jobDescription}
            onChange={(event) => changeDescription(event.target.value)}
            placeholder="Paste the job description and requirements here"
            rows={7}
            aria-invalid={descriptionTooLong}
            aria-describedby="job-description-limit"
          />
        </label>
        <p id="job-description-limit" role={descriptionTooLong ? 'alert' : undefined}>
          {jobDescription.length} / {MAX_DESCRIPTION_LENGTH} characters
          {descriptionTooLong && ' - Please shorten the description before comparing.'}
        </p>
        <button type="button" onClick={handleCompare} disabled={!cvId || !jobDescription.trim() || descriptionTooLong || isComparing}>
          {isComparing ? 'Comparing...' : 'Compare'}
        </button>
      </div>
      {!cvId && <p>Select or upload a CV to compare.</p>}
      {isComparing && <p role="status">Comparing your CV with the job...</p>}
      {comparisonError && <p role="alert">{comparisonError}</p>}
      {comparison && (
        <div className="job-comparison__result">
          <h3>Comparison results</h3>
          <p>AI-generated analysis. “Not found” means the requirement was not identified in your CV; it does not mean you lack it.</p>
          {comparison.requirements.length ? (
            <div className="job-comparison__table-wrap">
              <table>
                <thead><tr><th>Job requirement</th><th>CV evidence</th><th>Result</th></tr></thead>
                <tbody>{comparison.requirements.map((item, index) => (
                  <tr key={index}><td>{item.requirement}</td><td>{item.evidence}</td><td>{item.status === 'matched' ? 'Match' : 'Not found in CV'}</td></tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p>No job requirements were identified for comparison.</p>}
        </div>
      )}
    </section>
  );
}

export default JobComparison;
