import React, { useState, useMemo, useContext, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  ArrowUpDown,
  Briefcase,
  MapPin,
  Calendar,
  AlertTriangle,
  ChevronRight,
} from 'lucide-react';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import { fetchApplications } from '../../../api/applicationApi';
import { formatApplicationStatus as formatStatus } from '../../../utils/applicationFormatting';
import { formatJobDate } from '../jobs/jobFormatting';
import './applications.css';

const STATUS_STEPS = ['Applied', 'Under Review', 'Assessment', 'Interview', 'Decision'];

const STATUS_STEP_INDEX = {
  'Under Review': 1,
  'Assessment Invited': 2,
  'Assessment In Progress': 2,
  'Assessment Completed': 2,
  'Interview Scheduled': 3,
  'Rejected': 1,
  'Withdrawn': 0,
  'Offer Received': 4,
};

const SORT_OPTIONS = [
  { label: 'Most Recent', value: 'newest' },
  { label: 'Oldest', value: 'oldest' },
  { label: 'Company A-Z', value: 'company' },
];

/* ── Sub-components ── */

function getStatusBadgeClass(status) {
  switch (status) {
    case 'Under Review':
      return 'app-card__status-badge--under-review';
    case 'Interview Scheduled':
      return 'app-card__status-badge--interview';
    case 'Rejected':
      return 'app-card__status-badge--rejected';
    case 'Withdrawn':
      return 'app-card__status-badge--withdrawn';
    case 'Offer Received':
      return 'app-card__status-badge--offer';
    default:
      return '';
  }
}

function getCompanyInitial(company) {
  return company ? company.charAt(0).toUpperCase() : '?';
}

function getCurrentStep(status) {
  return STATUS_STEP_INDEX[status] ?? 0;
}

export function ApplicationCard({ application, onViewDetails, onWithdraw }) {
  const [expanded, setExpanded] = useState(false);
  const isMuted = application.status === 'Rejected' || application.status === 'Withdrawn';

  return (
    <div className={`app-card ${isMuted ? 'app-card--muted' : ''}`}>
      <div className="app-card__content">
        <div className="app-card__top-row">
          <div className="app-card__info">
            <h3 className="app-card__title">{application.title}</h3>
            <p className="app-card__company">
              {application.company}
              <span className="app-card__company-location">
                <MapPin size={12} />
                {application.location}
              </span>
            </p>
          </div>
          <span className="app-card__status-badge">{application.status}</span>
        </div>

        <div className="app-card__meta">
          <span className="app-card__meta-item">
            <Calendar size={13} />
            Applied on {formatJobDate(application.appliedAt)}
          </span>
        </div>
      </div>

      <div className="app-card__actions">
        <button
          type="button"
          className="app-card__btn app-card__btn--outline"
          onClick={() => onViewDetails && onViewDetails(application)}
        >
          View Details
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

export function WithdrawConfirmModal({ application, onConfirm, onCancel }) {
  if (!application) return null;

  return (
    <div className="withdraw-overlay" onClick={onCancel}>
      <div className="withdraw-modal" onClick={(e) => e.stopPropagation()}>
        <div className="withdraw-modal__icon">
          <AlertTriangle />
        </div>

        <h2 className="withdraw-modal__title">Withdraw this application?</h2>
        <p className="withdraw-modal__text">
          This action cannot be undone. You'll need to reapply if you change your mind.
        </p>

        <div className="withdraw-modal__actions">
          <button className="withdraw-modal__btn withdraw-modal__btn--cancel" onClick={onCancel}>
            Cancel
          </button>
          <button className="withdraw-modal__btn withdraw-modal__btn--withdraw" onClick={onConfirm}>
            Yes, Withdraw
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── Main Page ── */

function MyApplications() {
  const navigate = useNavigate();
  const { setPageLabel } = useContext(CandidatePageContext);
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [activeTab, setActiveTab] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('newest');

  useEffect(() => {
    setPageLabel('MY APPLICATIONS');
  }, [setPageLabel]);

  useEffect(() => {
    // Ignore results from requests superseded by a retry or page navigation.
    let active = true;
    setLoading(true);
    setError('');
    fetchApplications()
      .then(({ applications: result }) => {
        if (active) setApplications(result);
      })
      .catch((err) => {
        if (!active) return;
        console.error('Failed to load applications:', err);
        setError('Unable to load applications. Please try again.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [retry]);

  const tabs = useMemo(() => {
    const counts = { All: applications.length };
    applications.forEach((app) => {
      const status = formatStatus(app.status);
      const key = status === 'Interview Scheduled' ? 'Interview' : status;
      counts[key] = (counts[key] || 0) + 1;
    });
    return ['All', 'Applied', 'Under Review', 'Interview', 'Rejected', 'Withdrawn'].map(
      (label) => ({
        label,
        count: counts[label] || 0,
      })
    );
  }, [applications]);

  const filtered = useMemo(() => {
    let result = [...applications];

    if (activeTab !== 'All') {
      if (activeTab === 'Interview') {
        result = result.filter((app) => formatStatus(app.status) === 'Interview Scheduled');
      } else {
        result = result.filter((app) => formatStatus(app.status) === activeTab);
      }
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (app) =>
          app.title.toLowerCase().includes(q) ||
          app.company.toLowerCase().includes(q) ||
          app.location.toLowerCase().includes(q) ||
          String(app.id).toLowerCase().includes(q)
      );
    }

    switch (sortBy) {
      case 'newest':
        result.sort(
          (a, b) => new Date(b.appliedAt) - new Date(a.appliedAt)
        );
        break;
      case 'oldest':
        result.sort(
          (a, b) => new Date(a.appliedAt) - new Date(b.appliedAt)
        );
        break;
      case 'company':
        result.sort((a, b) => a.company.localeCompare(b.company));
        break;
      default:
        break;
    }

    return result;
  }, [applications, activeTab, searchQuery, sortBy]);

  function handleViewDetails(application) {
    navigate(`/candidate/applications/${application.id}`);
  }

  return (
    <div className="my-applications">
      {/* Header */}
      <div className="my-applications__header">
        <div className="my-applications__count-badge">
          <strong>{applications.length}</strong> Applications
        </div>
      </div>

      {/* Tabs */}
      <div className="my-applications__tabs">
        {tabs.map((tab) => (
          <button
            key={tab.label}
            className={`my-applications__tab ${
              activeTab === tab.label ? 'my-applications__tab--active' : ''
            }`}
            onClick={() => setActiveTab(tab.label)}
          >
            {tab.label} ({tab.count})
          </button>
        ))}
      </div>

      {/* Controls */}
      <div className="my-applications__controls">
        <div className="my-applications__search-wrap">
          <Search size={18} className="my-applications__search-icon" />
          <input
            type="text"
            className="my-applications__search-input"
            placeholder="Search applications..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <div className="my-applications__sort-wrap">
          <ArrowUpDown size={15} />
          <select
            className="my-applications__sort-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* List or Empty */}
      {loading ? <p role="status">Loading applications...</p> : error ? (
        <div role="alert">{error} <button onClick={() => setRetry((value) => value + 1)}>Retry</button></div>
      ) : filtered.length > 0 ? (
        <div className="my-applications__list">
          {filtered.map((app) => (
            <ApplicationCard
              key={app.id}
              application={{ ...app, status: formatStatus(app.status) }}
              onViewDetails={handleViewDetails}
            />
          ))}
        </div>
      ) : (
        <div className="my-applications__empty">
          <div className="my-applications__empty-icon">
            <Briefcase />
          </div>
          <h3 className="my-applications__empty-title">No applications found</h3>
          <p className="my-applications__empty-desc">
            {searchQuery || activeTab !== 'All'
              ? 'Try adjusting your search or filter to see more results.'
              : "You haven't applied to any jobs yet. Start exploring opportunities!"}
          </p>
          <button
            className="my-applications__empty-btn"
            onClick={() => navigate('/candidate/jobs')}
          >
            Browse Jobs
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

export default MyApplications;
