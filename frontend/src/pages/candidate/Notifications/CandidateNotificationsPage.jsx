import React, { useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  Clock,
  Calendar,
  ChevronRight,
  RefreshCw,
  CheckCircle2,
  Mail,
} from 'lucide-react';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import { buildAssessmentNotifications } from '../../../utils/assessmentInviteUtils';
import './CandidateNotificationsPage.css';

export default function CandidateNotificationsPage() {
  const navigate = useNavigate();
  const pageCtx = useContext(CandidatePageContext);
  const setPageLabel = pageCtx?.setPageLabel;
  const invitations = Array.isArray(pageCtx?.invitations) ? pageCtx.invitations : [];
  const notifications = Array.isArray(pageCtx?.assessmentNotifications)
    ? pageCtx.assessmentNotifications
    : buildAssessmentNotifications(invitations);
  const loading = Boolean(pageCtx?.invitationsLoading);
  const refreshInvitations = pageCtx?.refreshInvitations;

  const [filter, setFilter] = useState('all');

  useEffect(() => {
    if (setPageLabel) setPageLabel('NOTIFICATIONS');
  }, [setPageLabel]);

  const visibleItems = notifications.filter((item) => {
    if (filter === 'pending') return item.isPending;
    if (filter === 'history') return !item.isPending;
    return true;
  });

  const pendingCount = notifications.filter((n) => n.isPending).length;

  return (
    <div className="cn-page">
      <div className="cn-header">
        <div>
          <h1 className="cn-title">
            <Bell size={24} /> Notifications
          </h1>
          <p className="cn-subtitle">
            Track assessment invitations sent by recruiters, deadlines, and submission updates.
          </p>
        </div>

        <div className="cn-actions">
          {refreshInvitations && (
            <button
              type="button"
              className="cn-btn-sec"
              onClick={refreshInvitations}
              disabled={loading}
            >
              <RefreshCw size={15} className={loading ? 'cn-spin' : ''} />
              {loading ? 'Refreshing...' : 'Refresh'}
            </button>
          )}
          <button
            type="button"
            className="cn-btn-prim"
            onClick={() => navigate('/candidate/assessments')}
          >
            My Assessments
          </button>
        </div>
      </div>

      <div className="cn-filters" role="tablist" aria-label="Notification filter">
        {[
          { key: 'all', label: `All (${notifications.length})` },
          { key: 'pending', label: `Action Required (${pendingCount})` },
          { key: 'history', label: `Completed / Expired (${notifications.length - pendingCount})` },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={filter === tab.key}
            className={`cn-filter-btn ${filter === tab.key ? 'is-active' : ''}`}
            onClick={() => setFilter(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {visibleItems.length === 0 ? (
        <div className="cn-empty">
          <CheckCircle2 size={36} />
          <h3>No notifications to show</h3>
          <p>
            {filter === 'pending'
              ? 'You have no pending assessment invitations right now.'
              : 'When recruiters send you an assessment link or deadline update, it will appear here.'}
          </p>
        </div>
      ) : (
        <div className="cn-list">
          {visibleItems.map((item) => (
            <article
              key={item.id}
              className={`cn-card ${item.isPending ? 'is-pending' : ''}`}
            >
              <div className="cn-card__icon">
                <Mail size={18} />
              </div>

              <div className="cn-card__body">
                <div className="cn-card__top">
                  <h3>{item.title}</h3>
                  <span className={`cn-status is-${item.status.toLowerCase()}`}>{item.status}</span>
                </div>
                <p className="cn-card__msg">{item.message}</p>
                <div className="cn-card__meta">
                  <span>{item.company}</span>
                  <span>• {item.jobRole}</span>
                  <span>• {item.mode}</span>
                  <span>
                    <Clock size={12} /> {item.duration} mins
                  </span>
                  {item.dueText && (
                    <span>
                      <Calendar size={12} /> Due: {item.dueText}
                    </span>
                  )}
                  {item.sentText && <span>• Sent: {item.sentText}</span>}
                </div>
              </div>

              <div className="cn-card__cta">
                {item.isPending ? (
                  <button
                    type="button"
                    className="cn-btn-prim"
                    onClick={() => navigate(item.targetPath)}
                  >
                    {item.actionLabel} <ChevronRight size={15} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="cn-btn-sec"
                    onClick={() => navigate('/candidate/assessments')}
                  >
                    Open Assessments
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
