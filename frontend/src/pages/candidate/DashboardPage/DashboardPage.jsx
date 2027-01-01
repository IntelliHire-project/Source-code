import React, { useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText,
  FileCheck,
  Calendar,
  Sparkles,
  Briefcase,
  ArrowRight,
  Clock,
  Mail,
  Upload,
} from 'lucide-react';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import { fetchApplications } from '../../../api/applicationApi';
import { fetchMyInterviews } from '../../../api/interviewApi';
import { getCandidateCVs } from '../../../api/authApi';
import {
  extractCandidateApplicationsList,
  extractCandidateCvsList,
  extractCandidateInterviewsList,
  buildCandidateDashboardStats,
  buildCandidateRecentActivities,
} from '../../../utils/candidateDashboardUtils';
import './DashboardPage.css';

const KPI_ICONS = {
  applications: FileText,
  interviews: Calendar,
  cv: Sparkles,
  assessments: FileCheck,
};

const ACTIVITY_ICONS = {
  application: FileText,
  assessment: FileCheck,
  interview: Calendar,
  cv: Sparkles,
};

const QUICK_ACTIONS = [
  { label: 'My Assessments', icon: FileCheck, path: '/candidate/assessments' },
  { label: 'Browse Jobs', icon: Briefcase, path: '/candidate/jobs' },
  { label: 'My Applications', icon: FileText, path: '/candidate/applications' },
  { label: 'Improve CV Score', icon: Sparkles, path: '/candidate/cv-insights' },
];

/* ── Dashboard Page ── */

function DashboardPage() {
  const navigate = useNavigate();
  const pageCtx = useContext(CandidatePageContext);
  const setPageLabel = pageCtx?.setPageLabel;
  const user = pageCtx?.user;
  const invitations = useMemo(
    () => (Array.isArray(pageCtx?.invitations) ? pageCtx.invitations : []),
    [pageCtx?.invitations]
  );
  const pendingInvites = useMemo(
    () => (Array.isArray(pageCtx?.pendingInvites) ? pageCtx.pendingInvites : []),
    [pageCtx?.pendingInvites]
  );
  const invitationsLoading = Boolean(pageCtx?.invitationsLoading);
  const userId = user?.id ?? null;
  const userEmail = user?.email || '';

  const [applications, setApplications] = useState([]);
  const [interviews, setInterviews] = useState([]);
  const [cvs, setCvs] = useState([]);
  const [dashboardLoading, setDashboardLoading] = useState(false);

  useEffect(() => {
    if (setPageLabel) setPageLabel('DASHBOARD');
  }, [setPageLabel]);

  useEffect(() => {
    let isMounted = true;

    if (!userId && !userEmail) {
      setApplications([]);
      setInterviews([]);
      setCvs([]);
      setDashboardLoading(false);
      return undefined;
    }

    const loadDashboardSummary = async () => {
      try {
        setDashboardLoading(true);
        const [appsRes, interviewsRes, cvsRes] = await Promise.allSettled([
          fetchApplications(),
          fetchMyInterviews(userEmail ? { email: userEmail } : {}),
          getCandidateCVs(),
        ]);

        if (!isMounted) return;

        setApplications(
          appsRes.status === 'fulfilled' ? extractCandidateApplicationsList(appsRes.value) : []
        );
        setInterviews(
          interviewsRes.status === 'fulfilled'
            ? extractCandidateInterviewsList(interviewsRes.value)
            : []
        );
        setCvs(cvsRes.status === 'fulfilled' ? extractCandidateCvsList(cvsRes.value) : []);
      } finally {
        if (isMounted) setDashboardLoading(false);
      }
    };

    loadDashboardSummary();

    return () => {
      isMounted = false;
    };
  }, [userId, userEmail]);

  const stats = useMemo(
    () =>
      buildCandidateDashboardStats({
        applications,
        interviews,
        cvs,
        pendingInvites,
      }),
    [applications, interviews, cvs, pendingInvites]
  );

  const activities = useMemo(
    () =>
      buildCandidateRecentActivities({
        applications,
        invitations,
        interviews,
        cvs,
      }),
    [applications, invitations, interviews, cvs]
  );

  const firstName = user?.name?.split(' ')[0] || 'Candidate';
  const isNewCandidate =
    !dashboardLoading &&
    !invitationsLoading &&
    applications.length === 0 &&
    interviews.length === 0 &&
    cvs.length === 0 &&
    invitations.length === 0;

  return (
    <div className="cdp">
      {/* Welcome Banner */}
      <div className="cdp-welcome">
        <div>
          <h1 className="cdp-welcome__title">
            {isNewCandidate ? `Welcome, ${firstName}` : `Welcome back, ${firstName}`}
          </h1>
          <p className="cdp-welcome__sub">
            {isNewCandidate
              ? 'Start by uploading your CV, browsing open jobs, or tracking assessment invitations.'
              : "Here's a snapshot of your job search activity."}
          </p>
        </div>
        <div className="cdp-welcome__badge">
          <span className="cdp-welcome__badge-dot" />
          Profile Active
        </div>
      </div>

      {/* Pending Assessment Invitations Banner */}
      {pendingInvites.length > 0 && (
        <section className="cdp-invites-card" aria-label="Pending assessment invitations">
          <div className="cdp-invites-card__header">
            <div className="cdp-invites-card__title-group">
              <div className="cdp-invites-card__icon">
                <Mail size={20} />
              </div>
              <div>
                <h3>
                  You have {pendingInvites.length} pending assessment invitation
                  {pendingInvites.length === 1 ? '' : 's'}
                </h3>
                <p>Complete invited technical assessments before their deadlines to stay shortlisted.</p>
              </div>
            </div>
            <button
              type="button"
              className="cdp-card__link"
              onClick={() => navigate('/candidate/assessments')}
            >
              View All Assessments
            </button>
          </div>

          <div className="cdp-invites-list">
            {pendingInvites.slice(0, 3).map((inv) => {
              const code = inv.assessmentCode || inv.assessmentId;
              const dueLabel = inv.expiresAt
                ? new Date(inv.expiresAt).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })
                : 'Flexible';
              const isStarted = inv.status === 'Started';

              return (
                <div key={inv.id || code} className="cdp-invite-row">
                  <div className="cdp-invite-row__info">
                    <div className="cdp-invite-row__badges">
                      <span className="cdp-invite-badge">{inv.company || 'IntelliHire'}</span>
                      <span className="cdp-invite-badge cdp-invite-badge--mode">
                        {inv.inviteMode || 'Optional'}
                      </span>
                      <span className={`cdp-invite-badge ${isStarted ? 'is-started' : 'is-new'}`}>
                        {isStarted ? 'In Progress' : inv.status === 'Opened' ? 'Opened' : 'New Invite'}
                      </span>
                    </div>
                    <strong>{inv.assessmentTitle || 'Technical Assessment'}</strong>
                    <span className="cdp-invite-row__meta">
                      {inv.jobRole ? `${inv.jobRole} • ` : ''}
                      <Clock size={12} /> {inv.duration || 60} mins • Due: {dueLabel}
                    </span>
                  </div>

                  <button
                    type="button"
                    className="cdp-invite-row__cta"
                    onClick={() => navigate(`/a/${code}`)}
                  >
                    {isStarted ? 'Continue Assessment' : 'Start Assessment'}
                    <ArrowRight size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* KPI Grid */}
      <div className="cdp-kpi-grid">
        {stats.map((stat) => {
          const Icon = KPI_ICONS[stat.key] || Briefcase;
          return (
            <button
              key={stat.key}
              type="button"
              className="cdp-kpi-card"
              onClick={() => navigate(stat.path)}
            >
              <div className={`cdp-kpi-icon cdp-kpi-icon--${stat.variant}`}>
                <Icon size={20} />
              </div>
              <div className="cdp-kpi-info">
                <span className="cdp-kpi-label">{stat.label}</span>
                <span className="cdp-kpi-value">{stat.value}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Bottom Grid */}
      <div className="cdp-bottom-grid">
        {/* Recent Activity */}
        <div className="cdp-card">
          <div className="cdp-card__header">
            <h3 className="cdp-card__title">Recent Activity</h3>
            {activities.length > 0 && (
              <button
                type="button"
                className="cdp-card__link"
                onClick={() => navigate('/candidate/applications')}
              >
                View All
              </button>
            )}
          </div>
          {activities.length === 0 ? (
            dashboardLoading || invitationsLoading ? (
              <div className="cdp-activity-loading" role="status">
                Loading your recent activity...
              </div>
            ) : (
              <div className="cdp-activity-empty" aria-label="No recent activity">
                <div className="cdp-activity-empty__icon">
                  <Sparkles size={22} />
                </div>
                <h4 className="cdp-activity-empty__title">No recent activity yet</h4>
                <p className="cdp-activity-empty__desc">
                  Upload your CV to unlock AI insights or browse open vacancies to submit your first application.
                </p>
                <div className="cdp-activity-empty__actions">
                  <button
                    type="button"
                    className="cdp-empty-btn cdp-empty-btn--primary"
                    onClick={() => navigate('/candidate/cv-management')}
                  >
                    <Upload size={15} />
                    Upload Your CV
                  </button>
                  <button
                    type="button"
                    className="cdp-empty-btn cdp-empty-btn--secondary"
                    onClick={() => navigate('/candidate/jobs')}
                  >
                    <Briefcase size={15} />
                    Browse Open Jobs
                  </button>
                </div>
              </div>
            )
          ) : (
            <div className="cdp-activity-list">
              {activities.map((item) => {
                const Icon = ACTIVITY_ICONS[item.type] || FileText;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="cdp-activity-item"
                    onClick={() => navigate(item.path || '/candidate/applications')}
                  >
                    <div className={`cdp-activity-icon cdp-activity-icon--${item.variant}`}>
                      <Icon size={16} />
                    </div>
                    <div className="cdp-activity-text">
                      <span className="cdp-activity-title">{item.title}</span>
                      <span className="cdp-activity-time">{item.time}</span>
                    </div>
                    <ArrowRight size={15} className="cdp-activity-arrow" />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Quick Actions */}
        <div className="cdp-card">
          <div className="cdp-card__header">
            <h3 className="cdp-card__title">Quick Actions</h3>
          </div>
          <div className="cdp-quick-list">
            {QUICK_ACTIONS.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.label}
                  className="cdp-quick-btn"
                  onClick={() => navigate(action.path)}
                >
                  <span className="cdp-quick-btn__left">
                    <Icon size={18} className="cdp-quick-btn__icon" />
                    {action.label}
                  </span>
                  <ArrowRight size={16} className="cdp-quick-btn__arrow" />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export default DashboardPage;
