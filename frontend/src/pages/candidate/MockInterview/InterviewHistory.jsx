import React, { useState, useContext, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import {
  Users,
  TrendingUp,
  Briefcase,
  Clock,
  Search,
  ChevronDown,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Filter,
  Check,
  Play,
  Trash2,
} from 'lucide-react';
import {
  fetchMockInterviewSessions,
  deleteMockInterviewSession,
} from '../../../api/mockInterviewApi';
import './InterviewHistory.css';

const ROLE_OPTIONS = [
  { id: 'all', label: 'All Roles' },
  { id: 'backend', label: 'Backend Developer' },
  { id: 'frontend', label: 'Frontend Developer' },
  { id: 'uiux', label: 'UI/UX Designer' },
  { id: 'qa', label: 'QA Engineer' },
  { id: 'data', label: 'Data Analyst' },
];

const STATUS_OPTIONS = [
  { id: 'all', label: 'All Statuses' },
  { id: 'completed', label: 'Completed' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'abandoned', label: 'Ended Early' },
];

const PAGE_SIZE = 6;

const formatSessionDate = (dateVal) => {
  if (!dateVal) return '—';
  try {
    return new Date(dateVal).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
};

const formatDurationLabel = (seconds) => {
  const secs = Number(seconds) || 0;
  if (secs <= 0) return '—';
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
};

const statusBadgeMeta = (status) => {
  if (status === 'completed') return { label: 'Completed', className: 'status-hired' };
  if (status === 'in_progress') return { label: 'In Progress', className: 'status-round2' };
  return { label: 'Ended Early', className: 'status-rejected' };
};

export default function InterviewHistory() {
  const navigate = useNavigate();
  const pageCtx = useContext(CandidatePageContext);

  useEffect(() => {
    if (pageCtx?.setPageLabel) {
      pageCtx.setPageLabel('MOCK INTERVIEWS');
    }
  }, [pageCtx]);

  const [sessions, setSessions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [deletingId, setDeletingId] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedRole, setSelectedRole] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [showRoleDD, setShowRoleDD] = useState(false);
  const [showStatusDD, setShowStatusDD] = useState(false);
  const roleRef = useRef(null);
  const statusRef = useRef(null);

  useEffect(() => {
    const close = (e) => {
      if (roleRef.current && !roleRef.current.contains(e.target)) setShowRoleDD(false);
      if (statusRef.current && !statusRef.current.contains(e.target)) setShowStatusDD(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    fetchMockInterviewSessions()
      .then((res) => {
        if (!cancelled && Array.isArray(res?.sessions)) {
          setSessions(res.sessions);
        }
      })
      .catch(() => {
        if (!cancelled) setSessions([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeRoleLabel = ROLE_OPTIONS.find((r) => r.id === selectedRole)?.label || 'All Roles';
  const activeStatusLabel = STATUS_OPTIONS.find((s) => s.id === selectedStatus)?.label || 'All Statuses';

  const filteredSessions = sessions.filter((item) => {
    const q = searchQuery.toLowerCase().trim();
    const matchSearch =
      !q ||
      String(item.roleTitle || '').toLowerCase().includes(q) ||
      String(item.sessionCode || '').toLowerCase().includes(q) ||
      String(item.candidateName || '').toLowerCase().includes(q);
    const matchRole =
      selectedRole === 'all' ||
      item.roleId === selectedRole ||
      String(item.roleTitle || '').toLowerCase().includes(selectedRole);
    const matchStatus = selectedStatus === 'all' || item.status === selectedStatus;
    return matchSearch && matchRole && matchStatus;
  });

  const totalPages = Math.max(1, Math.ceil(filteredSessions.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pagedSessions = filteredSessions.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const completedSessions = sessions.filter((s) => s.status === 'completed' && s.overallScore !== null);
  const avgScore =
    completedSessions.length > 0
      ? (
          completedSessions.reduce((sum, s) => sum + Number(s.overallScore || 0), 0) /
          completedSessions.length
        ).toFixed(1)
      : '—';
  const activeRoundsCount = sessions.filter((s) => s.status === 'in_progress').length;

  const handleNewInterview = () => {
    navigate('/candidate/mock-interviews/roleselection');
  };

  const handleResumeSession = (item) => {
    navigate('/candidate/mock-interviews/session', {
      state: {
        sessionId: item.sessionCode || item.id,
        roleTitle: item.roleTitle,
        candidateName: item.candidateName,
        interviewMode: item.interviewMode,
      },
    });
  };

  const handleViewDetails = (item) => {
    navigate('/candidate/mock-interviews/feedback', {
      state: {
        roleTitle: item.roleTitle,
        candidateName: item.candidateName,
        score: item.overallScore,
        evaluation: item.evaluation || null,
        sessionId: item.sessionCode || `#INT-${item.id}`,
        sessionNumericId: item.id,
        dateStr: formatSessionDate(item.completedAt || item.updatedAt),
      },
    });
  };

  const handleDeleteSession = async (item) => {
    if (!window.confirm(`Delete mock interview session ${item.sessionCode || item.id}?`)) {
      return;
    }
    setDeletingId(item.id);
    try {
      await deleteMockInterviewSession(item.id);
      setSessions((prev) => prev.filter((s) => s.id !== item.id));
    } catch (err) {
      console.warn('Could not delete session:', err.message);
    } finally {
      setDeletingId(null);
    }
  };

  // Build SVG trend line points from up to 6 most recent completed sessions
  const trendSessions = [...completedSessions].slice(0, 6).reverse();
  const trendPoints = trendSessions.map((s, idx) => {
    const x =
      trendSessions.length === 1
        ? 160
        : Math.round(40 + (idx / (trendSessions.length - 1)) * 240);
    const score = Math.max(0, Math.min(100, Number(s.overallScore) || 0));
    const y = Math.round(145 - (score / 100) * 125);
    return { x, y, label: formatSessionDate(s.completedAt || s.updatedAt).split(',')[0] };
  });

  const polylinePath =
    trendPoints.length > 1
      ? trendPoints.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x},${p.y}`).join(' ')
      : 'M 40,80 Q 120,60 200,50 T 280,35';

  return (
    <div className="interview-history-container">
      {/* Main Content Workspace */}
      <div className="history-main-content">
        {/* Page Header */}
        <div className="history-page-header">
          <div className="header-titles">
            <h1 className="page-main-title">Interview Session History</h1>
            <p className="page-sub-title">
              Resume in-progress mock interviews, review AI evaluation reports, and track score progression.
            </p>
          </div>
          <button type="button" className="new-interview-btn" onClick={handleNewInterview}>
            New Interview
            <ExternalLink size={15} />
          </button>
        </div>

        {/* KPI Summary Cards */}
        <div className="kpi-cards-grid">
          <div className="kpi-card">
            <div className="kpi-header">
              <span className="kpi-label">TOTAL SESSIONS</span>
              <div className="kpi-icon-box">
                <Users size={16} />
              </div>
            </div>
            <div className="kpi-value-row">
              <span className="kpi-value">{sessions.length}</span>
              <span className="kpi-trend positive">{completedSessions.length} completed</span>
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-header">
              <span className="kpi-label">AVG. SCORE</span>
              <div className="kpi-icon-box">
                <TrendingUp size={16} />
              </div>
            </div>
            <div className="kpi-value-row">
              <span className="kpi-value">{avgScore}</span>
              <span className="kpi-trend positive">out of 100</span>
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-header">
              <span className="kpi-label">IN-PROGRESS SESSIONS</span>
              <div className="kpi-icon-box">
                <Clock size={16} />
              </div>
            </div>
            <div className="kpi-value-row">
              <span className="kpi-value">{activeRoundsCount}</span>
            </div>
          </div>
        </div>

        {/* Search & Filter Controls */}
        <div className="search-filters-bar">
          <div className="search-input-box">
            <Search size={16} className="search-icon" />
            <input
              type="text"
              placeholder="Search by job role or session code..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
            />
          </div>

          <div className="filters-right-group">
            {/* Roles dropdown */}
            <div className="filter-dropdown-wrap" ref={roleRef}>
              <div
                className={`filter-dropdown ${showRoleDD ? 'open' : ''}`}
                onClick={() => {
                  setShowRoleDD((p) => !p);
                  setShowStatusDD(false);
                }}
              >
                <Briefcase size={15} />
                <span>{activeRoleLabel}</span>
                <ChevronDown size={14} className={`fd-chevron ${showRoleDD ? 'rotated' : ''}`} />
              </div>
              {showRoleDD && (
                <ul className="fd-menu">
                  {ROLE_OPTIONS.map((opt) => (
                    <li
                      key={opt.id}
                      className={`fd-option ${selectedRole === opt.id ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedRole(opt.id);
                        setShowRoleDD(false);
                        setCurrentPage(1);
                      }}
                    >
                      {opt.label}
                      {selectedRole === opt.id && <Check size={13} />}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Status dropdown */}
            <div className="filter-dropdown-wrap" ref={statusRef}>
              <div
                className={`filter-dropdown ${showStatusDD ? 'open' : ''}`}
                onClick={() => {
                  setShowStatusDD((p) => !p);
                  setShowRoleDD(false);
                }}
              >
                <Filter size={15} />
                <span>{activeStatusLabel}</span>
                <ChevronDown size={14} className={`fd-chevron ${showStatusDD ? 'rotated' : ''}`} />
              </div>
              {showStatusDD && (
                <ul className="fd-menu">
                  {STATUS_OPTIONS.map((opt) => (
                    <li
                      key={opt.id}
                      className={`fd-option ${selectedStatus === opt.id ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedStatus(opt.id);
                        setShowStatusDD(false);
                        setCurrentPage(1);
                      }}
                    >
                      {opt.label}
                      {selectedStatus === opt.id && <Check size={13} />}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>

        {/* Workspace Layout Grid: Left Table & Right Analytics */}
        <div className="history-content-grid">
          <div className="evaluations-table-card">
            <div className="table-card-header">
              <h3 className="card-heading">Mock Interview Sessions</h3>
            </div>

            <div className="table-responsive-wrapper">
              <table className="evaluations-table">
                <thead>
                  <tr>
                    <th>SESSION</th>
                    <th>JOB ROLE</th>
                    <th>DATE</th>
                    <th>STATUS</th>
                    <th>SCORE</th>
                    <th>ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading ? (
                    <tr>
                      <td colSpan={6} className="empty-sessions-cell">
                        Loading your mock interview sessions...
                      </td>
                    </tr>
                  ) : pagedSessions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="empty-sessions-cell">
                        No mock interview sessions found. Start a new mock interview to begin practicing.
                      </td>
                    </tr>
                  ) : (
                    pagedSessions.map((item) => {
                      const badge = statusBadgeMeta(item.status);
                      const hasScore = item.overallScore !== null && item.overallScore !== undefined;
                      const scoreClass =
                        hasScore && Number(item.overallScore) < 60 ? 'score-low' : '';
                      return (
                        <tr key={item.id}>
                          <td>
                            <div className="session-id-cell">
                              <span className="session-code-text">{item.sessionCode}</span>
                              <span className="session-mode-sub">
                                {(item.interviewMode || 'text').toUpperCase()} &bull; {formatDurationLabel(item.durationSeconds)}
                              </span>
                            </div>
                          </td>
                          <td className="role-text">{item.roleTitle}</td>
                          <td className="date-text">
                            {formatSessionDate(item.completedAt || item.updatedAt || item.createdAt)}
                          </td>
                          <td>
                            <span className={`session-status-pill ${badge.className}`}>
                              {badge.label}
                            </span>
                          </td>
                          <td>
                            <span className={`score-badge ${scoreClass}`}>
                              {hasScore ? item.overallScore : '—'}
                            </span>
                          </td>
                          <td>
                            <div className="session-row-actions">
                              {item.status === 'in_progress' ? (
                                <button
                                  type="button"
                                  className="view-details-btn resume-btn"
                                  onClick={() => handleResumeSession(item)}
                                >
                                  <Play size={12} />
                                  Resume
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="view-details-btn"
                                  onClick={() => handleViewDetails(item)}
                                >
                                  View Report
                                </button>
                              )}
                              <button
                                type="button"
                                className="session-delete-btn"
                                title="Delete Session"
                                disabled={deletingId === item.id}
                                onClick={() => handleDeleteSession(item)}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="table-card-footer">
              <span className="showing-records-text">
                Showing {pagedSessions.length} of {filteredSessions.length} sessions
              </span>

              <div className="pagination-controls">
                <button
                  type="button"
                  className="page-btn"
                  onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                  disabled={safePage === 1}
                >
                  <ChevronLeft size={14} />
                </button>
                {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => (
                  <button
                    key={pageNum}
                    type="button"
                    className={`page-btn ${safePage === pageNum ? 'active' : ''}`}
                    onClick={() => setCurrentPage(pageNum)}
                  >
                    {pageNum}
                  </button>
                ))}
                <button
                  type="button"
                  className="page-btn"
                  onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                  disabled={safePage === totalPages}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </div>

          {/* Right Analytics Panel */}
          <div className="analytics-right-panel">
            <div className="trend-card">
              <div className="trend-card-header">
                <div className="trend-title-group">
                  <TrendingUp size={16} className="trend-header-icon" />
                  <h4>PERFORMANCE TREND</h4>
                </div>
                <p className="trend-subtitle">
                  {trendPoints.length > 0
                    ? `Score progression across your last ${trendPoints.length} completed session(s)`
                    : 'Complete a mock interview session to plot your score trend'}
                </p>
              </div>

              <div className="area-chart-wrapper">
                <svg className="trend-svg" viewBox="0 0 320 160">
                  <line x1="30" y1="20" x2="300" y2="20" stroke="#252731" strokeDasharray="3 3" />
                  <text x="20" y="24" className="y-axis-label">100</text>
                  <line x1="30" y1="55" x2="300" y2="55" stroke="#252731" strokeDasharray="3 3" />
                  <text x="20" y="59" className="y-axis-label">75</text>
                  <line x1="30" y1="90" x2="300" y2="90" stroke="#252731" strokeDasharray="3 3" />
                  <text x="20" y="94" className="y-axis-label">50</text>
                  <line x1="30" y1="125" x2="300" y2="125" stroke="#252731" strokeDasharray="3 3" />
                  <text x="20" y="129" className="y-axis-label">25</text>
                  <line x1="30" y1="145" x2="300" y2="145" stroke="#252731" />
                  <text x="20" y="148" className="y-axis-label">0</text>

                  <path
                    d={polylinePath}
                    fill="none"
                    stroke="#ffc107"
                    strokeWidth="2.5"
                    strokeDasharray={trendPoints.length === 0 ? '4 4' : undefined}
                  />
                  {trendPoints.map((pt, idx) => (
                    <g key={idx}>
                      <circle cx={pt.x} cy={pt.y} r="4" fill="#ffc107" />
                      <text x={pt.x} y="158" className="x-axis-label">
                        {pt.label}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>

              <div className="trend-stats-rows">
                <div className="stat-subrow">
                  <div className="stat-sublabel-group">
                    <span className="stat-sublabel">COMPLETED SESSIONS</span>
                    <span className="stat-subval">{completedSessions.length}</span>
                  </div>
                  <span className="stat-badge-small positive">Tracked</span>
                </div>

                <div className="stat-subrow">
                  <div className="stat-sublabel-group">
                    <span className="stat-sublabel">AVERAGE SCORE</span>
                    <span className="stat-subval">{avgScore}</span>
                  </div>
                  <span className="stat-badge-small ahead">
                    {avgScore !== '—' && Number(avgScore) >= 75 ? 'On Track' : 'Building'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Footer */}
      <footer className="history-footer">
        <span className="footer-copyright">
          <strong>IntelliHire</strong> &copy; 2026 TalentGold Intelligence Platform. All rights reserved.
        </span>
        <div className="footer-links">
          <button type="button" className="footer-link" onClick={handleNewInterview}>
            Start Mock Interview
          </button>
        </div>
      </footer>
    </div>
  );
}
