import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  Copy,
  Eye,
  Loader2,
  Mail,
  RefreshCw,
  Search,
  Send,
  UserPlus,
  Users,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  fetchAssessmentInvitations,
  fetchAssessmentSubmissions,
  getAssessmentById,
  sendAssessmentInvites,
} from '../../../api/assessmentApi';
import AssessmentShell from './AssessmentShell';
import './AssessmentFlow.css';

const formatDurationUsed = (totalSec = 0) => {
  const secs = Math.max(0, Number(totalSec) || 0);
  const mins = Math.floor(secs / 60);
  const remSecs = secs % 60;
  return `${mins}m ${String(remSecs).padStart(2, '0')}s`;
};

const formatShortDate = (value) => {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const getInitials = (name = '', email = '') => {
  const source = (name || email || 'CA').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
};

const copyToClipboard = (text) => {
  if (!text || typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return;
  }
  Promise.resolve(navigator.clipboard.writeText(text)).catch(() => {});
};

function AssessmentCandidatesPage() {
  const navigate = useNavigate();
  const { assessmentId } = useParams();
  const [assessment, setAssessment] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [activeView, setActiveView] = useState('all');

  // Quick-invite & resend state
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteMode, setInviteMode] = useState('Optional');
  const [sendingInvite, setSendingInvite] = useState(false);
  const [resendingKey, setResendingKey] = useState('');
  const [inviteFeedback, setInviteFeedback] = useState(null);
  const [inviteError, setInviteError] = useState('');

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const [assessRes, subsRes, invitesRes] = await Promise.allSettled([
        getAssessmentById(assessmentId),
        fetchAssessmentSubmissions(assessmentId),
        fetchAssessmentInvitations(assessmentId),
      ]);

      if (assessRes.status === 'fulfilled' && assessRes.value?.assessment) {
        setAssessment(assessRes.value.assessment);
      }

      if (subsRes.status === 'fulfilled') {
        const rawSubs = subsRes.value?.submissions || subsRes.value?.data?.submissions || [];
        setSubmissions(rawSubs);
      } else {
        setError('Unable to load candidate submissions for this assessment.');
      }

      if (invitesRes.status === 'fulfilled') {
        const rawInvites = invitesRes.value?.invitations || invitesRes.value?.data?.invitations || [];
        setInvitations(rawInvites);
      }
    } catch (err) {
      setError('Failed to load candidate submissions.');
    } finally {
      setLoading(false);
    }
  }, [assessmentId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const visibleSubmissions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return submissions.filter((sub) => {
      const name = (sub.candidateName || sub.name || '').toLowerCase();
      const email = (sub.email || '').toLowerCase();
      return !q || name.includes(q) || email.includes(q);
    });
  }, [submissions, query]);

  const visibleInvitations = useMemo(() => {
    const q = query.trim().toLowerCase();
    return invitations.filter((inv) => {
      const name = (inv.candidateName || '').toLowerCase();
      const email = (inv.candidateEmail || '').toLowerCase();
      const status = (inv.status || '').toLowerCase();
      return !q || name.includes(q) || email.includes(q) || status.includes(q);
    });
  }, [invitations, query]);

  const resolvedAssessmentCode = assessment?.assessmentCode || assessmentId;
  const assessmentStatus = String(assessment?.status || 'Active').trim().toLowerCase();
  const isDraft = assessmentStatus === 'draft';
  const isArchived = assessmentStatus === 'archived';
  const canInvite = !isDraft && !isArchived;

  const refreshInvitations = async () => {
    try {
      const res = await fetchAssessmentInvitations(assessmentId);
      const rawInvites = res?.invitations || res?.data?.invitations || [];
      setInvitations(rawInvites);
    } catch {
      // Non-fatal
    }
  };

  const handleQuickInviteSubmit = async (e) => {
    e.preventDefault();
    if (sendingInvite) return;
    setInviteError('');
    setInviteFeedback(null);

    if (!canInvite) {
      setInviteError(
        isDraft
          ? 'Cannot send invitations while the assessment is in Draft status. Publish it first.'
          : 'Invitations can only be sent for active assessments.'
      );
      return;
    }

    const email = inviteEmail.trim();
    if (!email) {
      setInviteError('Please enter a candidate email address.');
      return;
    }

    try {
      setSendingInvite(true);
      const res = await sendAssessmentInvites(resolvedAssessmentCode, {
        email,
        name: inviteName.trim() || undefined,
        mode: inviteMode,
      });

      const devUrl = res?.invitation?.devInviteUrl || '';
      if (devUrl) {
        copyToClipboard(devUrl);
      }

      setInviteFeedback({
        message: devUrl
          ? `Invitation recorded for ${email} (dev mode) and tokenized link copied.`
          : `Invitation email sent to ${email}.`,
        devUrl,
      });
      setInviteEmail('');
      setInviteName('');
      await refreshInvitations();
    } catch (err) {
      setInviteError(err.response?.data?.message || err.message || 'Failed to send invitation.');
      await refreshInvitations();
    } finally {
      setSendingInvite(false);
    }
  };

  const handleResendInvite = async (inv) => {
    if (!inv?.candidateEmail || resendingKey) return;
    setInviteError('');
    setInviteFeedback(null);

    if (!canInvite) {
      setInviteError(
        isDraft
          ? 'Cannot resend invitations while the assessment is in Draft status.'
          : 'Invitations can only be sent for active assessments.'
      );
      return;
    }

    const nextMode = inv.inviteMode === 'Skip' ? 'Optional' : (inv.inviteMode || 'Optional');
    const rowKey = inv.id || inv.candidateEmail;

    try {
      setResendingKey(rowKey);
      const res = await sendAssessmentInvites(resolvedAssessmentCode, {
        email: inv.candidateEmail,
        name: inv.candidateName || undefined,
        mode: nextMode,
      });

      const devUrl = res?.invitation?.devInviteUrl || '';
      if (devUrl) {
        copyToClipboard(devUrl);
      }

      setInviteFeedback({
        message: devUrl
          ? `Invitation refreshed for ${inv.candidateEmail} (dev mode) and link copied.`
          : `Invitation email resent to ${inv.candidateEmail}.`,
        devUrl,
      });
      await refreshInvitations();
    } catch (err) {
      setInviteError(err.response?.data?.message || err.message || 'Failed to resend invitation.');
      await refreshInvitations();
    } finally {
      setResendingKey('');
    }
  };

  const totalCount = submissions.length;
  const gradedCount = submissions.filter((s) => s.status === 'Graded').length;
  const pendingCount = submissions.filter((s) => s.status !== 'Graded').length;
  const scoredList = submissions.filter((s) => (s.finalScore ?? s.autoScore) != null);
  const avgScore = scoredList.length > 0
    ? Math.round(scoredList.reduce((acc, s) => acc + Number(s.finalScore ?? s.autoScore ?? 0), 0) / scoredList.length)
    : null;

  return (
    <AssessmentShell currentPage="Candidate Results" onSearch={setQuery} searchPlaceholder="Search candidates...">
      <main className="af-page">
        <div className="af-page-title">
          <div>
            <span className="af-eyebrow">{assessment?.title || `Assessment ${assessmentId}`}</span>
            <h1>Candidate Results</h1>
            <p>Review submissions, track invited candidates, and open individual evaluation reports.</p>
          </div>
          <div className="af-title-actions">
            <button
              type="button"
              className="af-secondary"
              onClick={() => navigate(`/recruiter/assessments/${assessmentId}`)}
            >
              Assessment Preview
            </button>
            <button
              type="button"
              className="af-primary"
              disabled={!canInvite}
              title={!canInvite ? 'Publish this assessment before sending invitations' : 'Invite a candidate via email'}
              onClick={() => {
                setShowInviteForm((prev) => !prev);
                setInviteError('');
              }}
            >
              <UserPlus size={16} /> Invite Candidate
            </button>
          </div>
        </div>

        <section className="acr-summary">
          <article><Users /><div><strong>{totalCount}</strong><span>Submitted</span></div></article>
          <article><CheckCircle2 /><div><strong>{gradedCount}</strong><span>Graded</span></div></article>
          <article><Clock3 /><div><strong>{pendingCount}</strong><span>Needs Review</span></div></article>
          <article><strong>{avgScore != null ? `${avgScore}%` : '—'}</strong><span>Average Score</span></article>
        </section>

        <div className="acr-tabs">
          <div className="acr-tab-group" role="tablist" aria-label="Candidate view filter">
            <button
              type="button"
              className={`acr-tab-btn ${activeView === 'all' ? 'is-active' : ''}`}
              onClick={() => setActiveView('all')}
            >
              All ({submissions.length + invitations.length})
            </button>
            <button
              type="button"
              className={`acr-tab-btn ${activeView === 'submissions' ? 'is-active' : ''}`}
              onClick={() => setActiveView('submissions')}
            >
              Submissions ({submissions.length})
            </button>
            <button
              type="button"
              className={`acr-tab-btn ${activeView === 'invitations' ? 'is-active' : ''}`}
              onClick={() => setActiveView('invitations')}
            >
              Invited Candidates ({invitations.length})
            </button>
          </div>
        </div>

        <label className="af-search acr-search">
          <Search size={17} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search candidates..." />
        </label>

        {error && (
          <div className="af-error" style={{ padding: '12px 16px', marginBottom: '16px', borderRadius: '8px', background: 'rgba(239,68,68,0.1)', color: '#ef4444' }}>
            {error}
          </div>
        )}

        {(activeView === 'all' || activeView === 'submissions') && (
          <section className="acr-table">
            <div className="acr-head">
              <span>Candidate</span>
              <span>Score</span>
              <span>Status</span>
              <span>Time Used</span>
              <span>Submitted</span>
              <span>Report</span>
            </div>

            {loading ? (
              <div style={{ textAlign: 'center', padding: '48px 0', color: '#94a3b8' }}>
                <Loader2 size={28} className="spin" style={{ margin: '0 auto 10px' }} />
                <p>Loading candidate submissions...</p>
              </div>
            ) : visibleSubmissions.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '48px 16px', color: '#94a3b8' }}>
                <p style={{ margin: 0, fontWeight: 600, color: '#e2e8f0' }}>No candidate submissions yet</p>
                <p style={{ marginTop: '6px', fontSize: '13px' }}>
                  Submissions will appear here automatically once candidates complete this assessment.
                </p>
              </div>
            ) : (
              visibleSubmissions.map((sub) => {
                const displayScore = sub.finalScore != null ? sub.finalScore : sub.autoScore;
                const statusLabel = sub.status || 'Needs Grading';
                const submittedDate = formatShortDate(sub.submittedAt);

                return (
                  <article key={sub.id}>
                    <div className="acr-candidate">
                      <b>{sub.initials || 'CA'}</b>
                      <strong>{sub.candidateName || sub.name}</strong>
                    </div>
                    <strong className={displayScore >= 80 ? 'high' : ''}>
                      {displayScore == null ? '—' : `${displayScore}%`}
                    </strong>
                    <span className={`acr-status ${statusLabel.toLowerCase().replace(/\s+/g, '-')}`}>
                      {statusLabel}
                    </span>
                    <span>{formatDurationUsed(sub.timeSpentSeconds)}</span>
                    <span>{submittedDate}</span>
                    <button onClick={() => navigate(`/recruiter/assessments/report/${sub.id}`)}>
                      <Eye size={16} /> View Report
                    </button>
                  </article>
                );
              })
            )}
          </section>
        )}

        {(activeView === 'all' || activeView === 'invitations') && (
          <section className="aci-section" aria-label="Invited candidates">
            <div className="aci-section-header">
              <div>
                <h2>
                  <Mail size={18} /> Invited Candidates ({invitations.length})
                </h2>
                <p>Track delivery status (Sent, Opened, Started, Completed, Expired) and resend pending links.</p>
              </div>
              {!canInvite && (
                <span className="ap-chip">
                  {isDraft ? 'Draft — Publish to Invite' : 'Archived'}
                </span>
              )}
            </div>

            {showInviteForm && (
              <form className="aci-invite-form" onSubmit={handleQuickInviteSubmit}>
                <label>
                  Candidate Email
                  <input
                    type="email"
                    required
                    placeholder="candidate@example.com"
                    value={inviteEmail}
                    onChange={(e) => {
                      setInviteEmail(e.target.value);
                      if (inviteError) setInviteError('');
                    }}
                  />
                </label>
                <label>
                  Candidate Name (Optional)
                  <input
                    type="text"
                    placeholder="Alex Rivera"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                  />
                </label>
                <label>
                  Mode
                  <select value={inviteMode} onChange={(e) => setInviteMode(e.target.value)}>
                    <option value="Optional">Optional</option>
                    <option value="Mandatory">Mandatory</option>
                  </select>
                </label>
                <button type="submit" className="af-primary" disabled={!canInvite || sendingInvite}>
                  {sendingInvite ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
                  {sendingInvite ? 'Sending...' : 'Send Invite'}
                </button>
              </form>
            )}

            {inviteError && (
              <div className="ap-invite-error" role="alert">
                <div className="ap-invite-error-row">
                  <AlertCircle size={16} />
                  <span>{inviteError}</span>
                </div>
              </div>
            )}

            {inviteFeedback && (
              <div className="aci-notice-bar" role="status">
                <span>{inviteFeedback.message}</span>
                {inviteFeedback.devUrl && (
                  <div className="aci-notice-actions">
                    <button
                      type="button"
                      className="aci-action-btn"
                      onClick={() => copyToClipboard(inviteFeedback.devUrl)}
                    >
                      <Copy size={14} /> Copy Invite Link
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="aci-table">
              <div className="aci-head">
                <span>Candidate</span>
                <span>Mode</span>
                <span>Status</span>
                <span>Sent / Expires</span>
                <span style={{ textAlign: 'right' }}>Action</span>
              </div>

              {loading ? (
                <div style={{ textAlign: 'center', padding: '36px 0', color: '#94a3b8' }}>
                  <Loader2 size={24} className="spin" style={{ margin: '0 auto 8px' }} />
                  <p>Loading invitations...</p>
                </div>
              ) : visibleInvitations.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '36px 16px', color: '#94a3b8' }}>
                  <p style={{ margin: 0, fontWeight: 600, color: '#e2e8f0' }}>No invitations sent yet</p>
                  <p style={{ marginTop: '6px', fontSize: '13px' }}>
                    Use Invite Candidate above or Assessment Preview to email unique assessment links.
                  </p>
                </div>
              ) : (
                visibleInvitations.map((inv) => {
                  const statusLabel = inv.status || 'Sent';
                  const statusClass = statusLabel.toLowerCase().replace(/\s+/g, '-');
                  const isCompleted = statusLabel === 'Completed';
                  const isSkipped = statusLabel === 'Skipped';
                  const rowKey = inv.id || inv.candidateEmail;
                  const isResending = resendingKey === rowKey;

                  return (
                    <div className="aci-row" key={rowKey}>
                      <div className="acr-candidate">
                        <b>{getInitials(inv.candidateName, inv.candidateEmail)}</b>
                        <div className="aci-candidate-meta">
                          <strong>{inv.candidateName || inv.candidateEmail}</strong>
                          <small>{inv.candidateEmail}</small>
                        </div>
                      </div>
                      <span className="aci-mode-pill">{inv.inviteMode || 'Optional'}</span>
                      <span className={`aci-status ${statusClass}`}>{statusLabel}</span>
                      <div className="aci-dates">
                        <span>Sent: {formatShortDate(inv.sentAt)}</span>
                        <small>Expires: {formatShortDate(inv.expiresAt)}</small>
                      </div>
                      <div className="aci-actions">
                        {isCompleted ? (
                          inv.submissionCode || inv.submissionId ? (
                            <button
                              type="button"
                              className="aci-action-btn"
                              onClick={() => navigate(`/recruiter/assessments/report/${inv.submissionCode || inv.submissionId}`)}
                            >
                              <Eye size={14} /> View Report
                            </button>
                          ) : (
                            <span className="aci-completed-label">
                              <CheckCircle2 size={14} /> Completed
                            </span>
                          )
                        ) : (
                          <button
                            type="button"
                            className="aci-action-btn"
                            disabled={!canInvite || Boolean(resendingKey)}
                            onClick={() => handleResendInvite(inv)}
                            title={
                              !canInvite
                                ? 'Publish assessment before sending invitations'
                                : isSkipped
                                  ? 'Send invitation email'
                                  : 'Resend invitation email with a new link'
                            }
                          >
                            {isResending ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
                            {isResending ? 'Sending...' : isSkipped ? 'Send Invite' : 'Resend Invite'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        )}
      </main>
    </AssessmentShell>
  );
}

export default AssessmentCandidatesPage;
