import React, { useState, useContext, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, MapPin, Briefcase, GraduationCap, X, ArrowDown, Clock, ChevronRight } from 'lucide-react';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import { fetchPublishedVacancies } from '../../../api/vacancyApi';
import { formatJobDate } from './jobFormatting';
import './jobs.css';

function JobCard({ job, onViewDetails }) {
  return (
    <div className="job-card">
      <div className="job-card__header">
        <div className="job-card__header-info">
          <h3 className="job-card__title">{job.title}</h3>
          <p className="job-card__company">
            {job.company || 'Company not specified'}
            <span className="job-card__location"><MapPin size={13} />{job.location}</span>
          </p>
        </div>
      </div>
      <div className="job-card__badges">
        {job.salaryRange && <span className="job-card__badge">{job.salaryRange}</span>}
        {job.createdAt && <span className="job-card__badge"><Clock size={13} />Posted {formatJobDate(job.createdAt)}</span>}
      </div>
      {job.skills?.length > 0 && (
        <div className="job-card__skills">
          {job.skills.map((skill) => <span key={skill} className="job-card__skill-tag">{skill}</span>)}
        </div>
      )}
      <div className="job-card__footer">
        <button className="job-card__btn job-card__btn--gold" onClick={onViewDetails}>View Details<ChevronRight size={15} /></button>
      </div>
    </div>
  );
}

function JobSearch() {
  const navigate = useNavigate();
  const { setPageLabel } = useContext(CandidatePageContext);
  const [search, setSearch] = useState('');
  const [jobType, setJobType] = useState('');
  const [experienceLevel, setExperienceLevel] = useState('');
  const [location, setLocation] = useState('');
  const [page, setPage] = useState(1);
  const [jobs, setJobs] = useState([]);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    setPageLabel('FIND JOBS');
  }, [setPageLabel]);

  useEffect(() => {
    // Ignore stale responses if filters change or the page unmounts mid-request.
    let active = true;
    setLoading(true);
    setError('');
    fetchPublishedVacancies({ search, jobType, experienceLevel, location, page })
      .then((response) => {
        if (!active) return;
        // A new search replaces the list; subsequent pages extend it.
        setJobs((previous) => page === 1 ? response.vacancies : [...previous, ...response.vacancies]);
        setTotalPages(response.totalPages);
      })
      .catch((err) => {
        if (!active) return;
        console.error('Failed to load jobs:', err);
        setError('Unable to load jobs. Please try again.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [search, jobType, experienceLevel, location, page, retry]);

  function changeFilter(setter, value) {
    // A changed filter starts a new result set, not another page of the old one.
    setJobs([]);
    setPage(1);
    setter(value);
  }

  function clearFilters() {
    setJobs([]);
    setPage(1);
    setSearch('');
    setJobType('');
    setExperienceLevel('');
    setLocation('');
  }

  return (
    <div className="job-search">
      <section className="job-search__filters">
        <div className="job-search__search-wrap">
          <Search size={18} className="job-search__search-icon" />
          <input
            type="text"
            className="job-search__search-input"
            aria-label="Search jobs"
            placeholder="Search for a role, company, or skill..."
            value={search}
            onChange={(e) => changeFilter(setSearch, e.target.value)}
          />
        </div>
        <div className="job-search__filter-row">
          <div className="job-search__filter-dropdowns">
            <div className="job-search__dropdown">
              <Briefcase size={15} />
              <select aria-label="Job type" value={jobType} onChange={(e) => changeFilter(setJobType, e.target.value)}>
                <option value="">All Types</option>
                <option value="full-time">Full-time</option>
                <option value="part-time">Part-time</option>
                <option value="contract">Contract</option>
                <option value="internship">Internship</option>
              </select>
            </div>
            <div className="job-search__dropdown">
              <GraduationCap size={15} />
              <select aria-label="Experience level" value={experienceLevel} onChange={(e) => changeFilter(setExperienceLevel, e.target.value)}>
                <option value="">Any Experience</option>
                <option value="junior">Junior</option>
                <option value="mid-level">Mid-Level</option>
                <option value="senior">Senior</option>
                <option value="lead">Lead</option>
              </select>
            </div>
            <div className="job-search__dropdown">
              <MapPin size={15} />
              <input aria-label="Location" placeholder="Any Location" value={location} onChange={(e) => changeFilter(setLocation, e.target.value)} />
            </div>
          </div>
          {(search || jobType || experienceLevel || location) && (
            <button className="job-search__clear-btn" onClick={clearFilters}><X size={14} />Clear All</button>
          )}
        </div>
      </section>

      <main className="job-search__main">
        {jobs.map((job) => (
          <JobCard
            key={job.id}
            job={job}
            onViewDetails={() => navigate(`/candidate/jobs/${encodeURIComponent(job.id)}`)}
          />
        ))}
        {loading && <p role="status">Loading jobs...</p>}
        {error && <div role="alert">{error} <button onClick={() => setRetry((value) => value + 1)}>Retry</button></div>}
        {!loading && !error && jobs.length === 0 && <p>No published jobs match your search.</p>}
        {!loading && !error && page < totalPages && (
          <button className="job-search__load-more" onClick={() => setPage((value) => value + 1)}>
            Load more opportunities<ArrowDown size={16} />
          </button>
        )}
      </main>
    </div>
  );
}

export default JobSearch;
