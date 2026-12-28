import React, { useContext, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Calendar, Clock, MapPin, Briefcase, Check, ClipboardCheck, FileText, Video, CalendarClock, ChevronRight } from 'lucide-react';
import { getApplication } from '../../../api/applicationApi';
import { formatApplicationStatus } from '../../../utils/applicationFormatting';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import { fetchMyInvitations } from '../../../api/assessmentApi';
import { getToken } from '../../../services/storage';
import { matchInvitationForApplication } from '../../../utils/assessmentInviteUtils';
import { formatJobDate } from '../jobs/jobFormatting';
import '../MyApplications/applications.css';
import './ApplicationDetails.css';

/* ── Application status ── */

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
  'Accepted': 3,
};

function getCurrentStep(status) {
  return STATUS_STEP_INDEX[status] ?? 0;
}

/* ── Cards ── */

  function AssessmentCard({ assessment, onNavigate }) {
    if (!assessment) {
      return (
        <section className="application-detail__card">
          <div className="application-detail__card-header">
            <h3 className="application-detail__card-title">
              <ClipboardCheck size={16} />
              Assessment
            </h3>
          </div>
          <p className="application-detail__muted">No assessment taken for this application.</p>
        </section>
      );
    }

    if (assessment.state === 'invited') {
      const assessmentCodeOrId = assessment.assessmentCode || assessment.assessmentId;
      const targetRoute =
        assessment.assessmentRoute ||
        (assessmentCodeOrId ? `/a/${assessmentCodeOrId}` : '/candidate/my-assessments');

      return (
        <section className="application-detail__card application-detail__invite-card">
          <div className="application-detail__card-header">
            <h3 className="application-detail__card-title">
              <ClipboardCheck size={16} />
              Assessment Invitation
            </h3>
            <span className="application-detail__invite-mode">{assessment.mode}</span>
          </div>

          <div className="application-detail__invite-hero">
            <div>
              <p className="application-detail__invite-kicker">Shortlisted before first interview</p>
              <h2 className="application-detail__invite-title">{assessment.name}</h2>
              <p className="application-detail__text">{assessment.message}</p>
            </div>
            <div className="application-detail__invite-linkbox">
              <span>Secure link</span>
              <strong>{assessment.startLink}</strong>
            </div>
          </div>

          <div className="application-detail__invite-grid">
            <article>
              <small>Duration</small>
              <strong>{assessment.duration}</strong>
            </article>
            <article>
              <small>Deadline</small>
              <strong>{assessment.dueDate}</strong>
            </article>
            <article>
              <small>Attempts</small>
              <strong>{assessment.attempts}</strong>
            </article>
            <article>
              <small>Delivery</small>
              <strong>Email + in-app</strong>
            </article>
          </div>

          <div className="application-detail__invite-actions">
            <button
              type="button"
              className="application-detail__invite-primary"
              disabled={assessment.isExpired}
              onClick={() => onNavigate && onNavigate(targetRoute)}
            >
              {assessment.isExpired ? 'Invitation expired' : 'Start assessment'}
            </button>
            <button
              type="button"
              className="application-detail__invite-secondary"
              disabled={assessment.isExpired}
              onClick={() => onNavigate && onNavigate(targetRoute)}
            >
              Review instructions
            </button>
          </div>

          <p className="application-detail__invite-note">
            {assessment.isExpired
              ? 'This assessment invitation has expired. Ask your recruiter to resend it.'
              : 'The recruiter will see when you open, start, or complete the assessment.'}
          </p>
        </section>
      );
    }

    const pct = Math.round((assessment.score / assessment.maxScore) * 100);

    return (
      <section className="application-detail__card">
        <div className="application-detail__card-header">
          <h3 className="application-detail__card-title">
            <ClipboardCheck size={16} />
            Assessment
          </h3>
        </div>

        <div className="application-detail__assessment">
          <div className="application-detail__assessment-top">
            <div className="application-detail__assessment-score">
              <span className="application-detail__assessment-number">{assessment.score}</span>
              <span className="application-detail__assessment-max">/ {assessment.maxScore}</span>
            </div>
            <div className="application-detail__assessment-info">
              <span className="application-detail__assessment-name">{assessment.name}</span>
              <span className="application-detail__assessment-date">
                Completed {assessment.completedDate}
              </span>
            </div>
          </div>
          <div className="application-detail__assessment-bar">
            <div
              className={`application-detail__assessment-bar-fill ${assessment.passed ? 'application-detail__assessment-bar-fill--passed' : ''
                }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </section>
    );
  }

  function InterviewPhaseCard({ interviews, upcoming }) {
    if (!interviews || interviews.total === 0) {
      return (
        <section className="application-detail__card">
          <div className="application-detail__card-header">
            <h3 className="application-detail__card-title">
              <Video size={16} />
              Interview Phase
            </h3>
          </div>
          <p className="application-detail__muted">No interviews scheduled for this application.</p>
        </section>
      );
    }

    const total = interviews.total;
    const taken = Math.min(interviews.currentRound, total);
    const left = Math.max(total - taken, 0);

    return (
      <section className="application-detail__card">
        <div className="application-detail__card-header">
          <h3 className="application-detail__card-title">
            <Video size={16} />
            Interview Phase
          </h3>
        </div>

        <div className="application-detail__phase-summary">
          <div className="application-detail__phase-stat">
            <strong>{total}</strong>
            <span>Total Interviews</span>
          </div>
          <div className="application-detail__phase-stat">
            <strong>{taken}</strong>
            <span>Taken</span>
          </div>
          <div className="application-detail__phase-stat">
            <strong>{left}</strong>
            <span>Left</span>
          </div>
        </div>

        <div className="application-detail__upcoming">
          <span className="application-detail__summary-label">Upcoming Interviews</span>
          {upcoming && upcoming.length > 0 ? (
            <div className="application-detail__interview-list">
              {upcoming.map((interview, i) => (
                <div key={i} className="application-detail__interview">
                  <div className="application-detail__interview-icon">
                    <Video size={16} />
                  </div>
                  <div className="application-detail__interview-info">
                    <span className="application-detail__interview-round">{interview.round}</span>
                    <span className="application-detail__interview-meta">
                      <CalendarClock size={12} />
                      {interview.date} • {interview.time}
                    </span>
                    <span className="application-detail__interview-meta">
                      <Briefcase size={12} />
                      {interview.format} • Interviewer: {interview.interviewer}
                    </span>
                  </div>
                  <button type="button" className="application-detail__interview-join">
                    Join Link
                    <ChevronRight size={13} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="application-detail__muted">No upcoming interviews scheduled.</p>
          )}
        </div>
      </section>
    );
  }

  function ApplicationSummaryCard({ detail }) {
    return (
      <section className="application-detail__card">
        <div className="application-detail__card-header">
          <h3 className="application-detail__card-title">
            <FileText size={16} />
            Application Summary
          </h3>
        </div>

        {detail.about && (
          <p className="application-detail__text">{detail.about}</p>
        )}

        {detail.nextStep && (
          <div className="application-detail__summary-block">
            <span className="application-detail__summary-label">Next Step</span>
            <p className="application-detail__text">{detail.nextStep}</p>
          </div>
        )}

        {detail.timeline && (
          <div className="application-detail__summary-block">
            <span className="application-detail__summary-label">Timeline</span>
            <div className="application-detail__timeline">
              {Object.entries(detail.timeline).map(([key, value]) => (
                <div key={key} className="application-detail__timeline-item">
                  <span className="application-detail__timeline-key">
                    {key.replace(/([A-Z])/g, ' $1').trim()}
                  </span>
                  <span className="application-detail__timeline-value">{value}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    );
  }

  /* ── Main Page ── */

  function ApplicationDetails() {
    const navigate = useNavigate();
    const { applicationId } = useParams();
    const { setPageLabel } = useContext(CandidatePageContext);
    // Keep the server record separate from display fields and any matched invitation.
    const [application, setApplication] = useState(null);
    const [detail, setDetail] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [inviteError, setInviteError] = useState('');
    const [retry, setRetry] = useState(0);

    useEffect(() => {
      setPageLabel('APPLICATION DETAILS');
    }, [setPageLabel]);

    // Load the requested application rather than showing mock details for unknown IDs.
    useEffect(() => {
      let active = true;
      setApplication(null);
      setDetail(null);
      setLoading(true);
      setError('');
      getApplication(applicationId)
        .then((response) => {
          if (!active) return;
          setApplication(response.application);
          setDetail({
            ...response.application,
            status: formatApplicationStatus(response.application.status),
            appliedDate: formatJobDate(response.application.appliedAt),
            applicationId: response.application.id,
          });
        })
        .catch((err) => {
          if (!active) return;
          console.error('Failed to load application:', err);
          setError(err.response?.status === 404 ? 'Application not found.' : 'Unable to load this application. Please try again.');
        })
        .finally(() => { if (active) setLoading(false); });
      return () => { active = false; };
    }, [applicationId, retry]);

    // Match invitations against the loaded application, and ignore results after navigation.
    useEffect(() => {
      if (!application) return undefined;
      if (!getToken()) return undefined;
      let isMounted = true;
      setInviteError('');

      const loadMatchingInvitation = async () => {
        try {
          const res = await fetchMyInvitations();
          if (!isMounted) return;
          const invitations = res?.invitations || res?.data?.invitations || [];
          const matched = matchInvitationForApplication(invitations, application);
          if (!matched) return;

          const targetCode = matched.assessmentCode || matched.assessmentId;
          const targetRoute = targetCode ? `/a/${targetCode}` : '/candidate/my-assessments';
          const origin = typeof window !== 'undefined' ? window.location.origin : '';
          const formattedDueDate = matched.expiresAt
            ? new Date(matched.expiresAt).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })
            : 'Flexible';

          setDetail((prev) => {
            if (matched.status === 'Completed') {
              const score = matched.submissionFinalScore ?? matched.submissionAutoScore ?? 0;
              return {
                ...prev,
                assessment: {
                  name: matched.assessmentTitle || prev.assessment?.name || 'Technical Assessment',
                  score,
                  maxScore: 100,
                  passed: score >= (matched.passingScore || 70),
                  completedDate: matched.completedAt
                    ? new Date(matched.completedAt).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })
                    : 'Recently',
                },
              };
            }

            return {
              ...prev,
              assessment: {
                state: 'invited',
                assessmentCode: targetCode,
                assessmentRoute: targetRoute,
                name: matched.assessmentTitle || 'Technical Assessment',
                mode: matched.inviteMode || 'Optional',
                message:
                  matched.assessmentDescription ||
                  'Check your email invitation link or start directly from here before the deadline.',
                startLink: origin ? `${origin}${targetRoute}` : targetRoute,
                duration: `${matched.duration || 60} minutes`,
                dueDate: formattedDueDate,
                attempts: '1',
                isExpired: matched.status === 'Expired',
              },
            };
          });
        } catch (err) {
          if (!isMounted) return;
          console.error('Failed to load assessment invitations:', err);
          setInviteError('Unable to load assessment invitations.');
        }
      };

      loadMatchingInvitation();

      return () => {
        isMounted = false;
      };
    }, [application]);

    // Do not display another application's details while loading or after an error.
    if (loading) return <p role="status">Loading application...</p>;
    if (error) return <div role="alert">{error} <button type="button" onClick={() => setRetry((value) => value + 1)}>Retry</button></div>;
    if (!detail) return null;
    const currentStep = getCurrentStep(detail.status);

    return (
      <div className="application-detail">
        <button
          type="button"
          className="application-detail__back"
          onClick={() => navigate('/candidate/applications')}
        >
          <ArrowLeft size={16} />
          BACK TO MY APPLICATIONS
        </button>

        {/* Header */}
        <header className="application-detail__header">
          <div className="application-detail__header-info">
            <h1 className="application-detail__title">{detail.title}</h1>
            <p className="application-detail__company">
              {detail.company}
              <span className="application-detail__company-location">
                <MapPin size={12} />
                {detail.location}
              </span>
            </p>
            <div className="application-detail__meta">
              <span className="application-detail__meta-item">
                <Calendar size={13} />
                Applied on {detail.appliedDate}
              </span>
              <span className="application-detail__meta-item">
                <Clock size={13} />
                {detail.applicationId}
              </span>
            </div>
          </div>
        </header>

        {/* Status Progress */}
        <section className="application-detail__card application-detail__status-card">
          <div className="application-detail__card-header">
            <h3 className="application-detail__card-title">Application Status</h3>
          </div>
          <div className="app-card__progress">
            {STATUS_STEPS.map((step, i) => (
              <React.Fragment key={step}>
                {i > 0 && (
                  <div
                    className={`app-card__step-line ${i <= currentStep ? 'app-card__step-line--done' : ''
                      }`}
                  />
                )}
                <div className="app-card__step">
                  <div
                    className={`app-card__step-circle ${i < currentStep
                        ? 'app-card__step-circle--done'
                        : i === currentStep
                          ? 'app-card__step-circle--current'
                          : ''
                      }`}
                  >
                    {i < currentStep ? (
                      <Check size={12} />
                    ) : i === currentStep ? (
                      <div
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: '50%',
                          background: 'var(--primary)',
                        }}
                      />
                    ) : null}
                  </div>
                  <span
                    className={`app-card__step-label ${i === currentStep ? 'app-card__step-label--active' : ''
                      }`}
                  >
                    {step}
                  </span>
                </div>
              </React.Fragment>
            ))}
          </div>
        </section>

        {/* Body */}
        <div className="application-detail__grid">
          <div className="application-detail__column">
            <ApplicationSummaryCard detail={detail} />
          </div>
          <div className="application-detail__column">
            {/* An invitation failure is not the same as having no assessment. */}
            {inviteError ? <p role="alert">{inviteError}</p> : <AssessmentCard assessment={detail.assessment} onNavigate={navigate} />}
          </div>
        </div>

        {/* Interview data is not supplied by this application endpoint; do not invent it. */}
        {detail.interviews && <InterviewPhaseCard
          interviews={detail.interviews}
          upcoming={detail.upcomingInterviews}
        />}
        {/* Withdrawal was mock-only, so it is hidden until a persistent action exists. */}
      </div>
    );
  }

  export default ApplicationDetails;
