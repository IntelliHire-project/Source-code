import React, { useState, useContext, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Star, Check, DollarSign, Clock, Briefcase, CalendarDays, MapPin } from 'lucide-react';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import { getPublishedVacancyById } from '../../../api/vacancyApi';
import { submitApplication } from '../../../api/applicationApi';
import { formatJobDate, formatJobLabel } from './jobFormatting';
import './jobs.css';

function JobDetail() {
  const navigate = useNavigate();
  // This parameter name must match the candidate jobs route.
  const { jobId } = useParams();
  const { setPageLabel } = useContext(CandidatePageContext);
  const [job, setJob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [applying, setApplying] = useState(false);
  const [applicationError, setApplicationError] = useState('');

  useEffect(() => {
    setPageLabel('JOB DETAIL');
  }, [setPageLabel]);

  useEffect(() => {
    // Ignore responses for a previous job if navigation happens before they finish.
    let active = true;
    setJob(null);
    setLoading(true);
    setError('');
    getPublishedVacancyById(jobId)
      .then((response) => {
        if (active) setJob(response.vacancy);
      })
      .catch((err) => {
        if (!active) return;
        console.error('Failed to load job:', err);
        setError(err.response?.status === 404
          ? 'This job is no longer available.'
          : 'Unable to load this job. Please try again.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [jobId, retry]);

  async function handleApply() {
    setApplying(true);
    setApplicationError('');
    try {
      const { application } = await submitApplication(job.id);
      // Only show confirmation after the server saves the application.
      navigate('/candidate/application-confirmation', { state: { application }, replace: true });
    } catch (err) {
      console.error('Failed to submit application:', err);
      setApplicationError(err.response?.data?.message || 'Unable to submit your application. Please try again.');
      setApplying(false);
    }
  }

  return (
    <div className="job-detail">
      <button className="job-detail__back" onClick={() => navigate('/candidate/jobs')}>
        <ArrowLeft size={16} /> BACK TO JOB SEARCH
      </button>
      {loading && <p role="status">Loading job...</p>}
      {error && <div role="alert">{error} <button onClick={() => setRetry((value) => value + 1)}>Retry</button></div>}
      {job && (
        <div className="job-detail__body">
          <main className="job-detail__main">
            <header className="job-detail__header">
              <div className="job-detail__header-top">
                <h1 className="job-detail__title">{job.title}</h1>
                <button
                  className="job-detail__apply-btn"
                  onClick={handleApply}
                  disabled={applying}
                >
                  {applying ? 'Applying...' : 'Apply'}
                </button>
              </div>
              <p>Applying records your interest. A CV is not attached.</p>
              {applicationError && <p role="alert">{applicationError}</p>}
              <div className="job-detail__meta">
                <span>{job.company || 'Company not specified'}</span>
                <span className="job-detail__meta-sep" />
                <span><MapPin size={14} />{job.location}</span>
                {job.createdAt && <><span className="job-detail__meta-sep" /><span><Clock size={14} />Posted {formatJobDate(job.createdAt)}</span></>}
              </div>
            </header>
            <section className="job-detail__section">
              <h2 className="job-detail__section-title">ABOUT THE ROLE</h2>
              <p className="job-detail__text" style={{ whiteSpace: 'pre-wrap' }}>{job.description || 'No description provided.'}</p>
            </section>
            {job.responsibilities?.length > 0 && (
              <section className="job-detail__section">
                <h2 className="job-detail__section-title"><Star size={18} />KEY RESPONSIBILITIES</h2>
                <ul className="job-detail__bullet-list">
                  {job.responsibilities.map((item, index) => (
                    <li key={index} className="job-detail__bullet-item"><span className="job-detail__bullet-dot" /><span>{item}</span></li>
                  ))}
                </ul>
              </section>
            )}
            {job.requirements?.length > 0 && (
              <section className="job-detail__section">
                <h2 className="job-detail__section-title">REQUIREMENTS &amp; QUALIFICATIONS</h2>
                <div className="job-detail__req-list">
                  {job.requirements.map((item, index) => (
                    <div key={index} className="job-detail__req-card">
                      <div className="job-detail__req-check"><Check size={16} /></div>
                      <p className="job-detail__req-text">{item}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </main>
          <aside className="job-detail__sidebar">
            <div className="job-detail__card">
              <h3 className="job-detail__card-title">JOB SUMMARY</h3>
              <div className="job-detail__summary-rows">
                {[
                  [DollarSign, 'Offered Salary', job.salaryRange || 'Not specified'],
                  [Clock, 'Experience', formatJobLabel(job.experienceLevel)],
                  [CalendarDays, 'Deadline', formatJobDate(job.deadline)],
                  [Briefcase, 'Work Type', formatJobLabel(job.jobType)],
                  [MapPin, 'Work Mode', formatJobLabel(job.workMode)],
                ].map(([Icon, label, value]) => (
                  <div className="job-detail__summary-row" key={label}>
                    <div className="job-detail__summary-icon"><Icon size={16} /></div>
                    <div className="job-detail__summary-text">
                      <span className="job-detail__summary-label">{label}</span>
                      <span className="job-detail__summary-value">{value}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            {job.skills?.length > 0 && (
              <div className="job-detail__card">
                <h3 className="job-detail__card-title">TARGET SKILLS</h3>
                <div className="job-detail__skill-tags">
                  {job.skills.map((skill) => <span key={skill} className="job-detail__skill-tag">{skill}</span>)}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

export default JobDetail;
