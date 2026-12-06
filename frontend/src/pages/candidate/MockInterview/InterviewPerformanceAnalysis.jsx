import React, { useContext, useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import {
  CheckCircle2,
  XCircle,
  MessageSquare,
  TrendingUp,
  RotateCcw,
  Download,
  ArrowLeft,
  Award,
  ListChecks,
} from 'lucide-react';
import { getMockInterviewSessionById } from '../../../api/mockInterviewApi';
import './InterviewPerformanceAnalysis.css';

const DEFAULT_EVALUATION = {
  overallScore: 84,
  skillsDistribution: {
    technical: 88,
    communication: 82,
    leadership: 76,
    systemDesign: 90,
  },
  coreStrengths: [
    'Demonstrated proficiency in core architectural principles during the technical deep-dive.',
    'Articulated complex concepts clearly and adapted explanations based on interviewer prompts.',
    'Strong evidence of structured problem solving throughout the session.',
  ],
  areasForImprovement: [
    'Include specific quantitative metrics when discussing scalability and performance.',
    'Use the STAR method consistently for behavioral and ownership examples.',
    'Address failure modes and edge cases earlier in system design walkthroughs.',
  ],
  feedbackSummary:
    'Strong foundational command of role-specific concepts and technical reasoning. Refining metric-driven storytelling and explicit trade-off comparisons will elevate readiness for senior interviews.',
  improvementSuggestions: [
    {
      title: 'Quantify Technical & Delivery Impact',
      description: 'Focus on articulating concrete latency, reliability, or throughput results from past projects.',
      priority: 'High',
    },
  ],
  estimatedScoreGain: 12,
  questionEvaluations: [],
};

const clampPercent = (val, fallback = 75) => {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(10, Math.min(100, Math.round(n)));
};

export default function InterviewPerformanceAnalysis() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const pageCtx = useContext(CandidatePageContext);

  useEffect(() => {
    if (pageCtx?.setPageLabel) {
      pageCtx.setPageLabel('MOCK INTERVIEWS');
    }
  }, [pageCtx]);

  const lookupSessionId =
    location.state?.sessionNumericId ||
    location.state?.sessionId ||
    searchParams.get('sessionId') ||
    null;

  const [roleTitle, setRoleTitle] = useState(
    location.state?.roleTitle || 'Mock Interview Feedback'
  );
  const [sessionId, setSessionId] = useState(location.state?.sessionId || '#INT-99218');
  const [dateStr, setDateStr] = useState(
    location.state?.dateStr ||
      new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  );
  const [candidateName, setCandidateName] = useState(
    location.state?.candidateName || 'Candidate'
  );
  const [evaluation, setEvaluation] = useState(
    location.state?.evaluation && typeof location.state.evaluation === 'object'
      ? location.state.evaluation
      : {
          ...DEFAULT_EVALUATION,
          overallScore:
            location.state?.score !== undefined
              ? clampPercent(location.state.score, 84)
              : DEFAULT_EVALUATION.overallScore,
        }
  );
  const [isLoadingSession, setIsLoadingSession] = useState(false);

  useEffect(() => {
    if (location.state?.evaluation || !lookupSessionId || String(lookupSessionId) === '#INT-99218') {
      return;
    }

    let cancelled = false;
    setIsLoadingSession(true);

    getMockInterviewSessionById(lookupSessionId)
      .then((res) => {
        if (cancelled || !res?.session) return;
        const s = res.session;
        if (s.roleTitle) setRoleTitle(s.roleTitle);
        if (s.sessionCode) setSessionId(s.sessionCode);
        if (s.candidateName) setCandidateName(s.candidateName);
        if (s.completedAt || s.updatedAt) {
          setDateStr(
            new Date(s.completedAt || s.updatedAt).toLocaleDateString('en-US', {
              month: 'long',
              day: 'numeric',
              year: 'numeric',
            })
          );
        }
        if (s.evaluation && typeof s.evaluation === 'object') {
          setEvaluation(s.evaluation);
        } else if (s.overallScore !== null && s.overallScore !== undefined) {
          setEvaluation((prev) => ({
            ...prev,
            overallScore: clampPercent(s.overallScore, prev.overallScore),
          }));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingSession(false);
      });

    return () => {
      cancelled = true;
    };
  }, [lookupSessionId, location.state?.evaluation]);

  const handleDownloadReport = () => {
    window.print();
  };

  const handlePracticeAgain = () => {
    navigate('/candidate/mock-interviews/roleselection');
  };

  const handleReturnDashboard = () => {
    navigate('/candidate/dashboard');
  };

  const finalScore = clampPercent(
    evaluation?.overallScore ?? location.state?.score,
    84
  );
  const dist = evaluation?.skillsDistribution || DEFAULT_EVALUATION.skillsDistribution;
  const techPct = clampPercent(dist.technical, finalScore);
  const commPct = clampPercent(dist.communication, finalScore);
  const leadPct = clampPercent(dist.leadership, Math.max(40, finalScore - 5));
  const sysPct = clampPercent(dist.systemDesign, finalScore);

  // Dynamic SVG radar coordinates (center 150,120; max radius 80)
  const maxRadarRadius = 80;
  const topY = Math.round(120 - (techPct / 100) * maxRadarRadius);
  const rightX = Math.round(150 + (commPct / 100) * maxRadarRadius);
  const bottomY = Math.round(120 + (leadPct / 100) * maxRadarRadius);
  const leftX = Math.round(150 - (sysPct / 100) * maxRadarRadius);
  const radarPoints = `150,${topY} ${rightX},120 150,${bottomY} ${leftX},120`;

  const coreStrengths =
    Array.isArray(evaluation?.coreStrengths) && evaluation.coreStrengths.length > 0
      ? evaluation.coreStrengths
      : DEFAULT_EVALUATION.coreStrengths;
  const areasForImprovement =
    Array.isArray(evaluation?.areasForImprovement) && evaluation.areasForImprovement.length > 0
      ? evaluation.areasForImprovement
      : DEFAULT_EVALUATION.areasForImprovement;
  const feedbackSummary =
    evaluation?.feedbackSummary || DEFAULT_EVALUATION.feedbackSummary;
  const suggestions =
    Array.isArray(evaluation?.improvementSuggestions) && evaluation.improvementSuggestions.length > 0
      ? evaluation.improvementSuggestions
      : DEFAULT_EVALUATION.improvementSuggestions;
  const estimatedScoreGain = evaluation?.estimatedScoreGain || 12;
  const questionEvaluations = Array.isArray(evaluation?.questionEvaluations)
    ? evaluation.questionEvaluations
    : [];

  // SVG calculations for score gauge
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (finalScore / 100) * circumference;

  return (
    <div className="performance-analysis-container">
      {/* Top Header / Breadcrumb Bar */}
      <div className="analysis-top-nav">
        <div className="breadcrumb-trail">
          <span
            className="bc-muted"
            onClick={() => navigate('/candidate/mock-interviews/history')}
            style={{ cursor: 'pointer' }}
          >
            History
          </span>
          <span className="bc-separator">/</span>
          <span className="bc-active">{roleTitle}</span>
        </div>
      </div>

      <div className="analysis-content">
        {/* Title & Metadata Header */}
        <div className="analysis-header-row">
          <div className="header-titles">
            <h1 className="analysis-title">Interview Performance Analysis</h1>
            <p className="analysis-meta">
              Session ID: <span className="highlight-id">{sessionId}</span> &bull; Date: {dateStr}
              {isLoadingSession ? ' • Loading evaluation...' : ''}
            </p>
          </div>
          <div className="candidate-pool-badge">
            <Award size={14} />
            <span>{finalScore >= 75 ? 'Interview Ready' : 'Developing Readiness'}</span>
          </div>
        </div>

        {/* Top Cards Row: Overall Score & Radar Chart */}
        <div className="top-cards-grid">
          {/* Left: Overall Technical Score Card */}
          <div className="score-card">
            <div className="score-card-header">
              <h3 className="score-title">Overall Technical Score</h3>
              <p className="score-subtitle">
                Based on technical depth, clarity, and job description alignment
              </p>
            </div>

            <div className="donut-gauge-container">
              <svg className="gauge-svg" width="160" height="160" viewBox="0 0 160 160">
                <circle
                  className="gauge-bg"
                  cx="80"
                  cy="80"
                  r={radius}
                  strokeWidth="12"
                />
                <circle
                  className="gauge-fill"
                  cx="80"
                  cy="80"
                  r={radius}
                  strokeWidth="12"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  transform="rotate(-90 80 80)"
                />
              </svg>
              <div className="gauge-text-center">
                <span className="big-score-num">{finalScore}</span>
                <span className="out-of-text">Out of 100</span>
              </div>
            </div>
          </div>

          {/* Right: Skills Distribution Radar Chart Card */}
          <div className="skills-card">
            <h3 className="skills-title">Skills Distribution</h3>
            <div className="radar-chart-container">
              <svg className="radar-svg" viewBox="0 0 300 240">
                <polygon points="150,40 230,120 150,200 70,120" fill="none" stroke="#282a35" strokeWidth="1" />
                <polygon points="150,65 210,120 150,175 90,120" fill="none" stroke="#242630" strokeWidth="1" />
                <polygon points="150,90 190,120 150,150 110,120" fill="none" stroke="#242630" strokeWidth="1" />
                <line x1="150" y1="40" x2="150" y2="200" stroke="#282a35" strokeWidth="1" />
                <line x1="70" y1="120" x2="230" y2="120" stroke="#282a35" strokeWidth="1" />

                <polygon
                  points={radarPoints}
                  fill="rgba(234, 179, 8, 0.35)"
                  stroke="#facc15"
                  strokeWidth="2.5"
                />
                <circle cx="150" cy={topY} r="4" fill="#ffc107" />
                <circle cx={rightX} cy="120" r="4" fill="#ffc107" />
                <circle cx="150" cy={bottomY} r="4" fill="#ffc107" />
                <circle cx={leftX} cy="120" r="4" fill="#ffc107" />

                <text x="150" y="28" textAnchor="middle" className="radar-label">
                  TECHNICAL ({techPct}%)
                </text>
                <text x="242" y="124" textAnchor="start" className="radar-label">
                  COMM ({commPct}%)
                </text>
                <text x="150" y="218" textAnchor="middle" className="radar-label">
                  LEADERSHIP ({leadPct}%)
                </text>
                <text x="58" y="124" textAnchor="end" className="radar-label">
                  SYSTEM ({sysPct}%)
                </text>
              </svg>
            </div>
          </div>
        </div>

        {/* Middle Row: Core Strengths & Areas for Improvement */}
        <div className="comparison-cards-grid">
          <div className="feedback-block strengths-block">
            <div className="block-header strengths-header">
              <CheckCircle2 size={18} className="block-icon success-icon" />
              <h4>Core Strengths</h4>
            </div>
            <ul className="feedback-list">
              {coreStrengths.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>

          <div className="feedback-block improvement-block">
            <div className="block-header improvement-header">
              <XCircle size={18} className="block-icon alert-icon" />
              <h4>Areas for Improvement</h4>
            </div>
            <ul className="feedback-list">
              {areasForImprovement.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        </div>

        {/* Narrative Feedback Summary Card */}
        <div className="narrative-card">
          <div className="narrative-header">
            <MessageSquare size={18} className="narrative-icon" />
            <h3>Feedback Summary ({candidateName})</h3>
          </div>
          <p className="narrative-body">{feedbackSummary}</p>
        </div>

        {/* Actionable Improvement Suggestions Card */}
        <div className="suggestions-card">
          <div className="suggestions-header">
            <TrendingUp size={18} className="suggestions-icon" />
            <div>
              <h3>Improvement Suggestions</h3>
              <p className="suggestions-sub">
                Refining these areas can raise your score by an estimated {estimatedScoreGain} points in your next session.
              </p>
            </div>
          </div>

          <div className="suggestions-list-stack">
            {suggestions.map((sug, idx) => (
              <div key={idx} className="suggestions-inner-box">
                {sug.title && (
                  <div className="suggestion-item-head">
                    <strong>{sug.title}</strong>
                    {sug.priority && <span className="suggestion-priority-tag">{sug.priority}</span>}
                  </div>
                )}
                <p>{sug.description || sug}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Question-by-Question Breakdown */}
        {questionEvaluations.length > 0 && (
          <div className="question-breakdown-card">
            <div className="narrative-header">
              <ListChecks size={18} className="narrative-icon" />
              <h3>Question-by-Question Breakdown</h3>
            </div>
            <div className="question-breakdown-grid">
              {questionEvaluations.map((qe, idx) => (
                <div key={idx} className="qe-item-card">
                  <div className="qe-item-head">
                    <span className="qe-topic">{qe.topic || `Question ${idx + 1}`}</span>
                    <span className="qe-score-pill">{qe.score ?? finalScore}/100</span>
                  </div>
                  {Array.isArray(qe.strengths) && qe.strengths.length > 0 && (
                    <p className="qe-line">
                      <strong>Strength:</strong> {qe.strengths[0]}
                    </p>
                  )}
                  {Array.isArray(qe.areasToImprove) && qe.areasToImprove.length > 0 && (
                    <p className="qe-line muted">
                      <strong>Next Step:</strong> {qe.areasToImprove[0]}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Bottom Action Controls */}
        <div className="analysis-actions-bar">
          <button
            type="button"
            className="action-btn return-btn"
            onClick={handleReturnDashboard}
          >
            <ArrowLeft size={16} />
            Return to Dashboard
          </button>

          <div className="right-action-buttons">
            <button
              type="button"
              className="action-btn practice-again-btn"
              onClick={handlePracticeAgain}
            >
              <RotateCcw size={15} />
              Practice Again
            </button>
            <button
              type="button"
              className="action-btn download-report-btn"
              onClick={handleDownloadReport}
            >
              <Download size={15} />
              Download Full Report
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
