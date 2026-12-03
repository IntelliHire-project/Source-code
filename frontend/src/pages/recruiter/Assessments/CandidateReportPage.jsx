import React, { useEffect, useMemo, useState } from 'react';
import {
  Award, BarChart3, CheckCircle2, ChevronDown, ChevronUp, Clock3,
  FileCode, FileText, Loader2, MessageSquare, Printer, Share2, Zap, Check
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { evaluateSubmission, fetchSubmissionReport } from '../../../api/assessmentApi';
import AssessmentShell from './AssessmentShell';
import './AssessmentFlow.css';

const SAMPLE_REPORTS = [
  {
    title: 'Algorithmic Efficiency & Code Quality',
    score: 94,
    level: 'Expert',
    feedback: 'Exceptional performance in time complexity optimization (O(N) vs O(N^2)). Code structure is clean, uses proper variable scoping, and handles edge cases gracefully.',
    strengths: ['Big O Awareness', 'Edge Case Handling', 'Memory Optimization'],
  },
  {
    title: 'System Architecture & Data Modeling',
    score: 62,
    level: 'Intermediate',
    feedback: 'Solid understanding of basic REST microservices and indexing, but struggled with distributed caching invalidation patterns.',
    strengths: ['Database Normalization', 'API Contract Definition'],
    growth: ['Message Queues', 'Distributed Cache Invalidation'],
  },
  {
    title: 'React Hooks & State Management',
    score: 95,
    level: 'Expert',
    feedback: 'Excellent mastery of custom hooks, component lifecycle isolation, and memoization techniques.',
    strengths: ['Custom React Hooks', 'Reconciliation', 'Web Vitals Optimization'],
  },
];

const SAMPLE_AUDIT_QUESTIONS = [
  {
    id: 'Q1',
    title: 'React Virtual DOM & Reconciliation',
    category: 'Frontend Core',
    type: 'Multiple Choice (MCQ)',
    rawType: 'MCQ',
    points: 15,
    maxPoints: 15,
    status: 'Passed',
    prompt: "Which of the following best describes React's Reconciliation algorithm when comparing Virtual DOM trees?",
    candidateAnswer: 'Option B: It uses a heuristic O(n) algorithm by comparing element types and key attributes.',
    correctAnswer: 'Option B: It uses a heuristic O(n) algorithm by comparing element types and key attributes.',
    isCorrect: true,
  },
  {
    id: 'Q2',
    title: 'Web Performance & Lazy Loading Architecture',
    category: 'Performance & Architecture',
    type: 'Written Technical Answer',
    rawType: 'Short Answer',
    points: 25,
    maxPoints: 25,
    status: 'Passed',
    prompt: 'Explain how code-splitting, lazy loading, and React.memo improve web application performance under heavy traffic loads.',
    candidateAnswer: 'Code-splitting breaks large JS bundles into smaller chunks loaded on-demand via dynamic imports. Combined with React.lazy and Suspense, it drastically reduces Initial Page Load Time (FCP & LCP).',
    benchmarkNotes: 'Key points to look for: FCP/LCP metrics awareness, dynamic import() syntax, memo shallow prop comparison caveats.',
    isCorrect: true,
  },
  {
    id: 'Q3',
    title: 'Algorithm: Custom Debounce Utility',
    category: 'Algorithms & Coding',
    type: 'Coding',
    rawType: 'Coding',
    points: 40,
    maxPoints: 40,
    status: 'Passed',
    language: 'JavaScript (Node.js)',
    prompt: 'Implement a custom debounce function that delays invoking the target function until after wait milliseconds have elapsed.',
    submittedCode: `function debounce(func, wait) {\n  let timeout;\n  return function(...args) {\n    const context = this;\n    clearTimeout(timeout);\n    timeout = setTimeout(() => {\n      func.apply(context, args);\n    }, wait);\n  };\n}`,
    isCorrect: true,
  },
];

const formatTimeUsed = (seconds = 0) => {
  const s = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
};

function CandidateReportPage() {
  const { candidateId } = useParams();
  const navigate = useNavigate();

  const [submission, setSubmission] = useState(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState([0, 1, 2]);
  const [copied, setCopied] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [showNoteEditor, setShowNoteEditor] = useState(false);
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const loadReport = async () => {
      try {
        setLoading(true);
        const res = await fetchSubmissionReport(candidateId);
        const sub = res?.submission || res?.data?.submission;
        if (sub && isMounted) {
          setSubmission(sub);
          setNoteInput(sub.evaluatorNotes || '');
        }
      } catch (err) {
        console.warn('Could not fetch live submission report, falling back to preview data:', err.message);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    if (candidateId && candidateId !== 'marcus-chen') {
      loadReport();
    } else {
      setLoading(false);
    }

    return () => {
      isMounted = false;
    };
  }, [candidateId]);

  const toggle = (i) => setOpen(open.includes(i) ? open.filter((item) => item !== i) : [...open, i]);

  const handleExportPDF = () => {
    window.print();
  };

  const handleCopyLink = () => {
    navigator.clipboard?.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSaveNote = async () => {
    if (!submission || savingNote) return;
    setSavingNote(true);
    try {
      const res = await evaluateSubmission(submission.id, { evaluatorNotes: noteInput });
      if (res?.submission) setSubmission(res.submission);
      setShowNoteEditor(false);
    } catch (err) {
      console.error('Failed to save recruiter note:', err);
    } finally {
      setSavingNote(false);
    }
  };

  // Derived fields (live DB submission or fallback)
  const displayName = submission?.candidateName || submission?.name || 'Marcus Chen';
  const displayInitials = submission?.initials || 'MC';
  const displayRole = submission?.jobRole || 'Senior Frontend Engineer';
  const displayCode = submission?.submissionCode || submission?.id || '#C-9042';
  const displayDate = submission?.submittedAt
    ? new Date(submission.submittedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : 'Jul 24, 2026';

  const auditQuestions = useMemo(() => {
    if (submission && Array.isArray(submission.questionResults) && submission.questionResults.length > 0) {
      return submission.questionResults;
    }
    return SAMPLE_AUDIT_QUESTIONS;
  }, [submission]);

  const overallScore = submission
    ? (submission.finalScore != null ? submission.finalScore : submission.autoScore)
    : 84;

  const durationMins = submission?.duration || 60;
  const timeUsedStr = submission ? formatTimeUsed(submission.timeSpentSeconds) : '42m 15s';
  const timeUsedPct = submission && durationMins > 0
    ? Math.min(100, Math.round(((submission.timeSpentSeconds || 0) / (durationMins * 60)) * 100))
    : 70;

  const domainBreakdown = useMemo(() => {
    if (!submission) return SAMPLE_REPORTS;
    const grouped = new Map();
    auditQuestions.forEach((q) => {
      const cat = q.category || 'Technical Assessment';
      const entry = grouped.get(cat) || { earned: 0, max: 0, count: 0 };
      entry.earned += Number(q.points) || 0;
      entry.max += Number(q.maxPoints) || 10;
      entry.count += 1;
      grouped.set(cat, entry);
    });
    return Array.from(grouped.entries()).map(([cat, stats]) => {
      const pct = stats.max > 0 ? Math.round((stats.earned / stats.max) * 100) : 0;
      const level = pct >= 85 ? 'Expert' : pct >= 65 ? 'Proficient' : 'Needs Review';
      return {
        title: cat,
        score: pct,
        level,
        feedback: `Candidate earned ${stats.earned} out of ${stats.max} points across ${stats.count} question${stats.count > 1 ? 's' : ''} in ${cat}.`,
        strengths: pct >= 70 ? ['Strong Accuracy', cat] : [cat],
        growth: pct < 70 ? ['Further Review Recommended'] : null,
      };
    });
  }, [submission, auditQuestions]);

  const accuracyStats = useMemo(() => {
    const passed = auditQuestions.filter((q) => q.isCorrect === true).length;
    const incorrect = auditQuestions.filter((q) => q.isCorrect === false).length;
    const pending = auditQuestions.filter((q) => q.isCorrect == null).length;
    return { passed, incorrect, pending };
  }, [auditQuestions]);

  if (loading) {
    return (
      <AssessmentShell currentPage="Candidate Report">
        <main className="af-page" style={{ textAlign: 'center', padding: '80px 0', color: '#94a3b8' }}>
          <Loader2 size={34} className="spin" style={{ margin: '0 auto 12px' }} />
          <p>Loading candidate evaluation dossier...</p>
        </main>
      </AssessmentShell>
    );
  }

  return (
    <AssessmentShell currentPage={`${displayName} Report`}>
      <main className="af-page report-page print-container">
        {/* Header Profile & Action Buttons */}
        <header className="report-profile">
          <div className="report-avatar">
            {displayInitials}<span><CheckCircle2 size={15} /></span>
          </div>
          <div>
            <h1>{displayName}</h1>
            <p>
              <b>{displayRole}</b> · Submitted: {displayDate} · Report ID: {displayCode}
              {submission?.assessmentTitle ? ` · ${submission.assessmentTitle}` : ''}
            </p>
          </div>
          <div className="report-buttons no-print">
            <button className="af-secondary" onClick={handleExportPDF} title="Download Report as PDF or Print">
              <Printer size={16} /> Export PDF / Print
            </button>
            <button className="af-secondary" onClick={handleCopyLink}>
              {copied ? <Check size={16} color="#4ade80" /> : <Share2 size={16} />}
              {copied ? 'Link Copied' : 'Share Dossier'}
            </button>
            <button className="af-primary" onClick={() => navigate('/recruiter/interviews/allocation')}>
              Move to Technical Interview
            </button>
          </div>
        </header>

        {/* Printable Header Banner (Only visible on PDF print) */}
        <div className="print-only-header" style={{ display: 'none' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '12px', marginBottom: '20px', borderBottom: '2px solid #333' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '22px' }}>IntelliHire — Candidate Assessment Dossier</h2>
              <span style={{ fontSize: '13px', color: '#666' }}>Confidential Technical Interviewer Report</span>
            </div>
            <div style={{ textAlign: 'right', fontSize: '12px', color: '#666' }}>
              <div>Candidate: {displayName}</div>
              <div>Position: {displayRole}</div>
            </div>
          </div>
        </div>

        {/* Top KPIs */}
        <section className="report-kpis">
          {[
            [
              'Overall Proficiency',
              `${overallScore ?? 0}/100`,
              submission
                ? `${submission.earnedPoints}/${submission.totalPoints} points (${submission.recommendation || 'Pending'})`
                : 'Top 5% of candidates (Passed)',
              Award,
            ],
            [
              'Auto-Graded Score',
              `${submission ? submission.autoScore : 92}%`,
              submission ? 'Objective MCQ evaluation' : '+12% above benchmark average',
              BarChart3,
            ],
            [
              'Time Management',
              timeUsedStr,
              `Used ${timeUsedPct}% of ${durationMins}m duration`,
              Clock3,
            ],
            [
              'Evaluation Status',
              submission?.status || 'Verified',
              submission?.status === 'Needs Grading'
                ? 'Manual review required for written/coding items'
                : 'Ready for technical interview round',
              Zap,
            ],
          ].map(([label, value, sub, Icon]) => (
            <article key={label}>
              <div>
                <small>{label}</small>
                <strong>{value}</strong>
                <span>{sub}</span>
              </div>
              <Icon size={19} />
            </article>
          ))}
        </section>

        {/* Main Section Layout */}
        <div className="report-detail-layout">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>

            {/* Section 1: Detailed Evaluation Breakdown */}
            <section className="report-evaluation">
              <h2><FileText size={20} /> Domain Proficiency Breakdown</h2>
              {domainBreakdown.map((item, i) => (
                <article key={item.title}>
                  <header onClick={() => toggle(i)}>
                    <b>{item.score}%</b>
                    <div>
                      <strong>{item.title}</strong>
                      <span>Categorized Technical Assessment</span>
                    </div>
                    <em>{item.level}</em>
                    {open.includes(i) ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
                  </header>
                  {open.includes(i) && (
                    <div className="report-feedback">
                      <small>Evaluation Summary</small>
                      <p>{item.feedback}</p>
                      <div>
                        <div>
                          <small>Key Strengths</small>
                          {item.strengths.map((tag) => <span key={tag}>{tag}</span>)}
                        </div>
                        {item.growth && (
                          <div className="growth">
                            <small>Areas for Review</small>
                            {item.growth.map((tag) => <span key={tag}>{tag}</span>)}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </section>

            {/* Section 2: Itemized Question-by-Question Audit for Interviewers */}
            <section style={{ background: '#292a2f', border: '1px solid #3c3d44', borderRadius: '8px', padding: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', paddingBottom: '14px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
                <div>
                  <h2 style={{ fontSize: '1.25rem', margin: 0, color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <FileCode size={20} style={{ color: '#ffd400' }} /> Itemized Question & Code Submission Audit
                  </h2>
                  <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: '#a8a9b1' }}>
                    Full questions, candidate responses, code submissions, and evaluation status ({auditQuestions.length} questions).
                  </p>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                {auditQuestions.map((q) => {
                  const isCoding = q.rawType === 'Coding' || q.type === 'Coding' || q.type === 'Interactive Coding Challenge' || Boolean(q.submittedCode);
                  return (
                    <div key={q.id} style={{ background: '#1e1f24', border: '1px solid #3d3e46', borderRadius: '8px', padding: '18px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                          <span style={{ background: '#ffd400', color: '#16120a', fontWeight: '800', fontSize: '12px', padding: '3px 9px', borderRadius: '4px' }}>
                            {q.id}
                          </span>
                          <h3 style={{ margin: 0, fontSize: '15px', color: '#fff' }}>{q.title}</h3>
                          <span style={{ fontSize: '12px', background: 'rgba(99,102,241,0.2)', color: '#818cf8', padding: '2px 8px', borderRadius: '10px' }}>
                            {q.category}
                          </span>
                        </div>
                        <span style={{ color: q.status === 'Passed' ? '#4ade80' : q.status === 'Incorrect' ? '#f87171' : '#fcd34d', fontWeight: '700', fontSize: '13px' }}>
                          {q.points} / {q.maxPoints} pts ({q.status})
                        </span>
                      </div>

                      <p style={{ color: '#cbd5e1', fontSize: '14px', margin: '0 0 14px 0', lineHeight: '1.5' }}>
                        <strong>Prompt:</strong> {q.prompt}
                      </p>

                      {!isCoding && (
                        <div style={{ background: '#121318', padding: '12px 14px', borderRadius: '6px', fontSize: '13px', borderLeft: `3px solid ${q.isCorrect === false ? '#f87171' : '#4ade80'}` }}>
                          <div style={{ color: '#94a3b8', fontSize: '11px', textTransform: 'uppercase', fontWeight: '700', marginBottom: '4px' }}>Candidate Submission:</div>
                          <div style={{ color: '#f8fafc' }}>{q.candidateAnswer || 'No answer provided'}</div>
                          {q.correctAnswer && (
                            <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid rgba(255,255,255,0.08)', color: '#4ade80', fontSize: '12px' }}>
                              <strong>Correct Answer:</strong> {q.correctAnswer}
                            </div>
                          )}
                          {q.evaluatorComment && (
                            <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid rgba(255,255,255,0.08)', color: '#ffd400', fontSize: '12px' }}>
                              <strong>Evaluator Note:</strong> {q.evaluatorComment}
                            </div>
                          )}
                        </div>
                      )}

                      {isCoding && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                          <div style={{ background: '#0d1117', borderRadius: '6px', overflow: 'hidden', border: '1px solid #30363d' }}>
                            <div style={{ background: '#161b22', padding: '8px 14px', fontSize: '12px', color: '#8b949e', display: 'flex', justifyContent: 'space-between' }}>
                              <span>Candidate Code Submission ({q.language || 'JavaScript'})</span>
                              <span style={{ color: q.status === 'Passed' ? '#7ee787' : '#fcd34d' }}>
                                {q.status === 'Passed' ? '✔ Evaluated' : '⏳ Pending Manual Review'}
                              </span>
                            </div>
                            <pre style={{ margin: 0, padding: '14px', color: '#7ee787', fontFamily: 'monospace', fontSize: '13px', lineHeight: '1.5', overflowX: 'auto' }}>
                              {q.submittedCode || '// No code submitted'}
                            </pre>
                          </div>
                          {q.evaluatorComment && (
                            <div style={{ background: 'rgba(255, 212, 0, 0.08)', border: '1px solid rgba(255, 212, 0, 0.25)', borderRadius: '6px', padding: '12px', color: '#fef08a', fontSize: '13px' }}>
                              <strong>Evaluator Comment:</strong> {q.evaluatorComment}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Right Sidebar Details */}
          <aside className="report-side">
            <section>
              <h2>Submission Accuracy</h2>
              <div className="accuracy-ring">
                <strong>{overallScore ?? 0}%</strong>
                <span>Score</span>
              </div>
              <ul>
                <li><i /> Passed <b>{accuracyStats.passed} Qs</b></li>
                <li><i /> Incorrect <b>{accuracyStats.incorrect} Qs</b></li>
                <li><i /> Needs Review <b>{accuracyStats.pending} Qs</b></li>
              </ul>
            </section>

            <section className="report-note">
              <h2>
                Recruiter Notes{' '}
                {submission && (
                  <button type="button" onClick={() => setShowNoteEditor(!showNoteEditor)}>
                    {showNoteEditor ? 'Cancel' : 'Edit Note'}
                  </button>
                )}
              </h2>
              {showNoteEditor ? (
                <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <textarea
                    rows={4}
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="Add evaluation feedback or interview notes..."
                    style={{ width: '100%', padding: '8px', borderRadius: '6px', background: '#1e1f24', color: '#fff', border: '1px solid #4a4b53', fontSize: '13px' }}
                  />
                  <button className="af-primary" onClick={handleSaveNote} disabled={savingNote}>
                    {savingNote ? 'Saving...' : 'Save Note'}
                  </button>
                </div>
              ) : (
                <blockquote>
                  “{submission?.evaluatorNotes || 'Review question responses and code quality to record your hiring recommendation.'}”
                  <small>— {submission?.recommendation || 'Pending'} Decision</small>
                </blockquote>
              )}
            </section>

            <div className="report-next">
              <small>Recommended Next Steps</small>
              <button onClick={handleExportPDF}>
                <Printer size={18} />
                <span><b>Print / Download PDF Dossier</b>Generate interviewer packet</span>
              </button>
              <button onClick={() => navigate('/recruiter/interviews/allocation')}>
                <MessageSquare size={18} />
                <span><b>Schedule Tech Interview</b>Proceed to candidate allocation</span>
              </button>
            </div>
          </aside>
        </div>
      </main>

      {/* CSS Rules for PDF Printing & Export */}
      <style>{`
        @media print {
          body { background: #ffffff !important; color: #000000 !important; }
          .no-print, nav, header:not(.report-profile), .af-toolbar, .qb-pagination, .report-next, aside { display: none !important; }
          .print-container { padding: 0 !important; background: #ffffff !important; color: #000000 !important; }
          .print-only-header { display: block !important; }
          .report-profile h1 { color: #000000 !important; }
          .report-profile p { color: #333333 !important; }
          .report-kpis article, .report-charts > article, .report-evaluation > article { background: #ffffff !important; border: 1px solid #cccccc !important; color: #000000 !important; }
          .report-kpis strong, .report-kpis small, .report-kpis span { color: #000000 !important; }
          pre { background: #f8fafc !important; color: #0f172a !important; border: 1px solid #cbd5e1 !important; }
        }
      `}</style>
    </AssessmentShell>
  );
}

export default CandidateReportPage;
