import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock3, Eye, Loader2, Search, Users } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { fetchAssessmentSubmissions, getAssessmentById } from '../../../api/assessmentApi';
import AssessmentShell from './AssessmentShell';
import './AssessmentFlow.css';

const formatDurationUsed = (totalSec = 0) => {
  const secs = Math.max(0, Number(totalSec) || 0);
  const mins = Math.floor(secs / 60);
  const remSecs = secs % 60;
  return `${mins}m ${String(remSecs).padStart(2, '0')}s`;
};

function AssessmentCandidatesPage() {
  const navigate = useNavigate();
  const { assessmentId } = useParams();
  const [assessment, setAssessment] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    let isMounted = true;

    const loadData = async () => {
      try {
        setLoading(true);
        setError('');
        const [assessRes, subsRes] = await Promise.allSettled([
          getAssessmentById(assessmentId),
          fetchAssessmentSubmissions(assessmentId),
        ]);

        if (!isMounted) return;

        if (assessRes.status === 'fulfilled' && assessRes.value?.assessment) {
          setAssessment(assessRes.value.assessment);
        }

        if (subsRes.status === 'fulfilled') {
          const rawSubs = subsRes.value?.submissions || subsRes.value?.data?.submissions || [];
          setSubmissions(rawSubs);
        } else {
          setError('Unable to load candidate submissions for this assessment.');
        }
      } catch (err) {
        if (isMounted) setError('Failed to load candidate submissions.');
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadData();
    return () => {
      isMounted = false;
    };
  }, [assessmentId]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return submissions.filter((sub) => {
      const name = (sub.candidateName || sub.name || '').toLowerCase();
      const email = (sub.email || '').toLowerCase();
      return !q || name.includes(q) || email.includes(q);
    });
  }, [submissions, query]);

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
            <p>Review submissions and open individual evaluation reports.</p>
          </div>
          <button className="af-secondary" onClick={() => navigate(`/recruiter/assessments/${assessmentId}`)}>
            Assessment Preview
          </button>
        </div>

        <section className="acr-summary">
          <article><Users /><div><strong>{totalCount}</strong><span>Submitted</span></div></article>
          <article><CheckCircle2 /><div><strong>{gradedCount}</strong><span>Graded</span></div></article>
          <article><Clock3 /><div><strong>{pendingCount}</strong><span>Needs Review</span></div></article>
          <article><strong>{avgScore != null ? `${avgScore}%` : '—'}</strong><span>Average Score</span></article>
        </section>

        <label className="af-search acr-search">
          <Search size={17} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search candidates..." />
        </label>

        {error && (
          <div className="af-error" style={{ padding: '12px 16px', marginBottom: '16px', borderRadius: '8px', background: 'rgba(239,68,68,0.1)', color: '#ef4444' }}>
            {error}
          </div>
        )}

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
          ) : visible.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '48px 16px', color: '#94a3b8' }}>
              <p style={{ margin: 0, fontWeight: 600, color: '#e2e8f0' }}>No candidate submissions yet</p>
              <p style={{ marginTop: '6px', fontSize: '13px' }}>
                Submissions will appear here automatically once candidates complete this assessment.
              </p>
            </div>
          ) : (
            visible.map((sub) => {
              const displayScore = sub.finalScore != null ? sub.finalScore : sub.autoScore;
              const statusLabel = sub.status || 'Needs Grading';
              const submittedDate = sub.submittedAt
                ? new Date(sub.submittedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                : '—';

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
      </main>
    </AssessmentShell>
  );
}

export default AssessmentCandidatesPage;
