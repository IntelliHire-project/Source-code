import React, { useState, useContext, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Star, Check, DollarSign, Clock, Briefcase, CalendarDays, MapPin, FileText, X } from 'lucide-react';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import { getPublishedVacancyById } from '../../../api/vacancyApi';
import { submitApplication } from '../../../api/applicationApi';
import { getCandidateCVs, uploadCandidateCV } from '../../../api/authApi';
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
  // Keep CV selection and retry state separate from loading the vacancy itself.
  const [cvs, setCvs] = useState([]);
  const [selectedCvId, setSelectedCvId] = useState('');
  const [loadingCvs, setLoadingCvs] = useState(true);
  const [cvError, setCvError] = useState('');
  const [cvRetry, setCvRetry] = useState(0);
  const [showCvPrompt, setShowCvPrompt] = useState(false);
  const [uploadingCv, setUploadingCv] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const promptRef = useRef(null);
  const applyButtonRef = useRef(null);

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

  // Default to the active CV, but selecting another here does not change it globally.
  useEffect(() => {
    let active = true;
    setLoadingCvs(true);
    setCvError('');
    getCandidateCVs()
      .then(({ cvs: documents }) => {
        if (!active) return;
        setCvs(documents);
        const activeCv = documents.find((document) => document.is_active);
        setSelectedCvId(activeCv ? String(activeCv.id) : '');
      })
      .catch((err) => {
        if (!active) return;
        console.error('Failed to load CVs:', err);
        setCvError('Unable to load your CVs. Please try again.');
      })
      .finally(() => {
        if (active) setLoadingCvs(false);
      });
    return () => { active = false; };
  }, [cvRetry]);

  // Focus the dialog on open and return focus to Apply when it closes.
  useEffect(() => {
    if (!showCvPrompt) return undefined;
    promptRef.current?.querySelector('button')?.focus();
    return () => { applyButtonRef.current?.focus(); };
  }, [showCvPrompt]);

  // Keep keyboard navigation inside the dialog and prevent closing during a request.
  useEffect(() => {
    if (!showCvPrompt) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !applying && !uploadingCv) {
        setShowCvPrompt(false);
      }
      if (event.key !== 'Tab') return;
      const controls = Array.from(promptRef.current?.querySelectorAll(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]'
      ) || []);
      if (!controls.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [showCvPrompt, applying, uploadingCv]);

  function openCvPrompt() {
    const activeCv = cvs.find((cv) => cv.is_active);
    setSelectedCvId(activeCv ? String(activeCv.id) : '');
    setApplicationError('');
    setUploadError('');
    setShowCvPrompt(true);
  }

  async function handleCvUpload(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploadError('');
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setUploadError('Only PDF files are allowed.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError('The PDF must be 5 MB or smaller.');
      return;
    }
    setUploadingCv(true);
    try {
      // Save the new CV without changing the candidate's active CV.
      const { cv } = await uploadCandidateCV(file, false);
      if (!cv?.id) throw new Error('The uploaded CV was not returned by the server.');
      setCvs((previous) => [cv, ...previous.filter((item) => item.id !== cv.id)]);
      setSelectedCvId(String(cv.id));
    } catch (err) {
      console.error('Failed to upload CV:', err);
      setUploadError(err.response?.data?.message || 'Unable to upload your CV. Please try again.');
    } finally {
      setUploadingCv(false);
    }
  }

  async function handleApply() {
    if (!selectedCvId || applying || uploadingCv) return;
    setApplying(true);
    setApplicationError('');
    try {
      const { application } = await submitApplication(job.id, Number(selectedCvId));
      // Only show confirmation after the server saves the application.
      // The scoring response does not include the job title or company needed by that page.
      navigate('/candidate/application-confirmation', {
        state: { application: { ...application, title: job.title, company: job.company } },
        replace: true,
      });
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
                  ref={applyButtonRef}
                  className="job-detail__apply-btn"
                  onClick={openCvPrompt}
                >
                  Apply
                </button>
              </div>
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
                  {/* Older vacancies use strings; newer scoring criteria may use skill objects. */}
                  {job.skills.map((skill) => {
                    const name = typeof skill === 'string' ? skill : skill?.name || skill?.skill || skill?.skill_name;
                    return name && <span key={name} className="job-detail__skill-tag">{name}</span>;
                  })}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
      {showCvPrompt && (
        <div
          className="job-detail__overlay"
          onClick={(event) => {
            if (event.target === event.currentTarget && !applying && !uploadingCv) setShowCvPrompt(false);
          }}
        >
          <div
            ref={promptRef}
            className="job-detail__prompt"
            role="dialog"
            aria-modal="true"
            aria-labelledby="application-cv-title"
            aria-describedby="application-cv-description"
          >
            <div className="job-detail__prompt-top">
              <span className="job-detail__prompt-badge">Job application</span>
              <button
                type="button"
                className="job-detail__prompt-close"
                aria-label="Close CV selection"
                disabled={applying || uploadingCv}
                onClick={() => setShowCvPrompt(false)}
              >
                <X size={18} />
              </button>
            </div>
            <h2 id="application-cv-title" className="job-detail__prompt-title">Choose your CV</h2>
            <p id="application-cv-description" className="job-detail__prompt-subtitle">
              Select the CV to use for {job?.title}. Your active CV will not change.
            </p>

            {loadingCvs && <p role="status">Loading your CVs...</p>}
            {cvError && <p role="alert">{cvError} <button type="button" onClick={() => setCvRetry((value) => value + 1)}>Retry</button></p>}
            {!loadingCvs && !cvError && (
              <>
                {cvs.length > 0 ? (
                  <fieldset className="job-detail__cv-list">
                    <legend className="job-detail__prompt-heading">Your uploaded CVs</legend>
                    {cvs.map((cv) => (
                      <label key={cv.id} className={`cv-selector-card ${selectedCvId === String(cv.id) ? 'cv-selector-card--active' : ''}`}>
                        <input
                          className="job-detail__cv-radio"
                          type="radio"
                          name="application-cv"
                          value={cv.id}
                          checked={selectedCvId === String(cv.id)}
                          disabled={applying || uploadingCv}
                          onChange={(event) => setSelectedCvId(event.target.value)}
                        />
                        <span className="cv-selector-card__icon"><FileText size={17} /></span>
                        <span className="cv-selector-card__info"><span className="cv-selector-card__filename">{cv.cv_name}</span></span>
                        {cv.is_active && <span className="cv-selector-card__active-badge">Active</span>}
                      </label>
                    ))}
                  </fieldset>
                ) : <p className="job-detail__prompt-subtitle">Upload a CV to continue.</p>}

                <div className="job-detail__cv-upload">
                  <label htmlFor="application-cv-upload" className="job-detail__prompt-heading">Upload a new CV</label>
                  <input
                    id="application-cv-upload"
                    type="file"
                    accept=".pdf,application/pdf"
                    disabled={applying || uploadingCv}
                    onChange={handleCvUpload}
                  />
                  <p className="job-detail__prompt-subtitle">
                    PDF up to 5 MB. The uploaded CV is saved in CV Management, even if you cancel.
                  </p>
                  {uploadingCv && <p role="status">Uploading CV...</p>}
                  {uploadError && <p role="alert">{uploadError}</p>}
                </div>
              </>
            )}
            {applicationError && <p role="alert">{applicationError}</p>}
            <div className="job-detail__cv-actions">
              <button type="button" className="app-confirm__btn app-confirm__btn--outline" disabled={applying || uploadingCv} onClick={() => setShowCvPrompt(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="app-confirm__btn app-confirm__btn--gold"
                disabled={applying || uploadingCv || loadingCvs || Boolean(cvError) || !selectedCvId}
                onClick={handleApply}
              >
                {applying ? 'Applying...' : 'Submit application'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default JobDetail;
