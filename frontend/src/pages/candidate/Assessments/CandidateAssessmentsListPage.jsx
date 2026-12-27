import React, { useState, useEffect, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileCheck,
  Clock,
  Calendar,
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Search,
  Loader2,
  Mail,
  HelpCircle,
  Award
} from 'lucide-react';
import { AuthContext } from '../../../context/AuthContext';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import {
  fetchAssessments,
  fetchMySubmissions,
  fetchMyInvitations
} from '../../../api/assessmentApi';
import { getUser } from '../../../services/storage';
import {
  mergeCandidateAssessments,
  isRoleRedundantInTitle,
  getStatusFilterCounts
} from '../../../utils/assessmentInviteUtils';
import './TakeAssessmentPage.css';

const ASSIGNMENTS_MOCK = [
  {
    id: 'A-001',
    title: 'Senior Frontend Engineer Assessment',
    jobRole: 'Senior Software Engineer — React',
    company: 'TechFlow Systems',
    dueDate: 'Nov 1, 2026',
    duration: '45 mins',
    questionsCount: 4,
    passingScore: '70%',
    status: 'Pending',
    mode: 'Required',
    description: 'Technical skills evaluation on React architecture, state management, and JavaScript coding.'
  },
  {
    id: 'shortlist-2048',
    title: 'Full Stack Engineering Evaluation',
    jobRole: 'Lead Full Stack Engineer',
    company: 'IntelliHire Tech',
    dueDate: 'Oct 30, 2026',
    duration: '60 mins',
    questionsCount: 3,
    passingScore: '75%',
    status: 'In Progress',
    mode: 'Required',
    description: 'REST API design, database indexing strategies, and two-pointer coding problem.'
  },
  {
    id: 'A-003',
    title: 'System Design & Architecture Quiz',
    jobRole: 'Backend Tech Lead',
    company: 'Financier AI',
    dueDate: 'Oct 15, 2026',
    duration: '30 mins',
    questionsCount: 5,
    passingScore: '80%',
    status: 'Completed',
    mode: 'Optional',
    scoreAchieved: '88%',
    completedDate: 'Oct 15, 2026',
    submissionId: 'SUB-MOCK-03',
    description: 'Scalability, microservices communication, and caching strategies evaluation.'
  }
];

const STATUS_FILTER_TABS = ['All', 'Pending', 'In Progress', 'Completed', 'Expired'];

export default function CandidateAssessmentsListPage() {
  const navigate = useNavigate();
  const authContext = useContext(AuthContext);
  const candidatePageCtx = useContext(CandidatePageContext);
  const setPageLabel = candidatePageCtx?.setPageLabel;
  const currentUserId = authContext?.user?.id ?? getUser()?.id ?? null;

  useEffect(() => {
    if (setPageLabel) setPageLabel('MY ASSESSMENTS');
  }, [setPageLabel]);

  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filterStatus, setFilterStatus] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    let isMounted = true;

    const loadCandidateAssessments = async () => {
      try {
        setLoading(true);
        setError(null);

        // Fetch assessments, submission history, and candidate's direct invitations in parallel
        const [assessRes, subsRes, invitesRes] = await Promise.allSettled([
          fetchAssessments(),
          fetchMySubmissions(),
          fetchMyInvitations(),
        ]);

        const rawList = assessRes.status === 'fulfilled'
          ? (assessRes.value?.data?.assessments || assessRes.value?.assessments || [])
          : [];

        const submissionsList = subsRes.status === 'fulfilled'
          ? (subsRes.value?.submissions || subsRes.value?.data?.submissions || [])
          : [];

        const invitationsList = invitesRes.status === 'fulfilled'
          ? (invitesRes.value?.invitations || invitesRes.value?.data?.invitations || [])
          : [];

        const merged = mergeCandidateAssessments({
          assessments: rawList,
          submissions: submissionsList,
          invitations: invitationsList,
          userId: currentUserId,
        });

        if (merged.length > 0) {
          if (isMounted) setAssignments(merged);
        } else {
          // Graceful fallback if database has no published/active assessments or invitations yet
          if (isMounted) setAssignments(ASSIGNMENTS_MOCK);
        }
      } catch (err) {
        console.error('Failed to load candidate assessments:', err);
        if (isMounted) {
          // Fallback to sample data so UI stays functional
          setAssignments(ASSIGNMENTS_MOCK);
          setError('Could not connect to assessment service. Showing preview data.');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadCandidateAssessments();

    return () => {
      isMounted = false;
    };
  }, [currentUserId]);

  const statusCounts = getStatusFilterCounts(assignments);

  const filteredAssignments = assignments.filter((item) => {
    const matchesStatus = filterStatus === 'All' || item.status === filterStatus;
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !query ||
      String(item.id || '').toLowerCase().includes(query) ||
      (item.title || '').toLowerCase().includes(query) ||
      (item.jobRole || '').toLowerCase().includes(query) ||
      (item.company || '').toLowerCase().includes(query);
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="cap-wrapper" style={{ padding: '32px 40px' }}>
      <div style={{ maxWidth: '1200px', margin: '0 auto', width: '100%' }}>
        {/* Header Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '32px' }}>
          <div>
            <h1 style={{ fontSize: '28px', fontWeight: 700, color: '#fff', margin: 0, display: 'flex', alignItems: 'center', gap: '12px' }}>
              <FileCheck style={{ color: '#818cf8' }} size={32} /> My Assigned Assessments
            </h1>
            <p style={{ color: '#9ca3af', fontSize: '14px', marginTop: '6px' }}>
              View and take assessments assigned to your job applications.
            </p>
          </div>

          <button className="cap-btn-sec" onClick={() => navigate('/candidate/dashboard')}>
            Dashboard Home
          </button>
        </div>

        {/* Filters and Search Bar */}
        <div style={{ display: 'flex', gap: '16px', marginBottom: '24px', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: '280px', position: 'relative' }}>
            <Search size={18} style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: '#6b7280' }} />
            <input
              type="text"
              placeholder="Search by assessment name, position, or company..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '12px 14px 12px 44px',
                background: 'rgba(30, 41, 59, 0.5)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '12px',
                color: '#fff',
                fontSize: '14px',
                outline: 'none'
              }}
            />
          </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {STATUS_FILTER_TABS.map((status) => {
                const count = statusCounts[status] ?? 0;
                const isActive = filterStatus === status;
                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setFilterStatus(status)}
                    data-count={count}
                    aria-label={`${status} (${count})`}
                    className={`cap-filter-btn ${isActive ? 'is-active' : ''} ${status === 'Expired' ? 'is-expired' : ''}`}
                  >
                    {status}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Loading Indicator */}
          {loading && (
            <div style={{ textAlign: 'center', padding: '60px 0', color: '#9ca3af' }}>
              <Loader2 size={36} className="animate-spin" style={{ margin: '0 auto 16px', color: '#818cf8', animation: 'spin 1s linear infinite' }} />
              <p style={{ fontSize: '15px', color: '#d1d5db' }}>Loading your assigned assessments...</p>
            </div>
          )}

          {/* Error / Notice Alert */}
          {!loading && error && (
            <div style={{
              background: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              borderRadius: '10px',
              padding: '12px 16px',
              marginBottom: '20px',
              color: '#f87171',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              fontSize: '13px'
            }}>
              <AlertCircle size={18} />
              <span>{error}</span>
            </div>
          )}

          {/* Empty State */}
          {!loading && filteredAssignments.length === 0 && (
            <div style={{ textAlign: 'center', padding: '60px 0', color: '#9ca3af' }}>
              <FileCheck size={44} style={{ margin: '0 auto 16px', color: '#6b7280' }} />
              <h3 style={{ color: '#fff', fontSize: '18px', marginBottom: '8px' }}>No assessments found</h3>
              <p style={{ fontSize: '14px' }}>There are no assessments matching your current filter.</p>
            </div>
          )}

          {/* Assessments Grid */}
          {!loading && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '20px' }}>
              {filteredAssignments.map(item => (
                <div
                  key={item.id}
                  className="cap-question-card"
                  style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px', gap: '8px' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                        <span className="cap-badge category">{item.company}</span>
                        {item.isInvited && (
                          <span
                            className="cap-badge"
                            style={{
                              background: 'rgba(56, 189, 248, 0.14)',
                              color: '#7dd3fc',
                              border: '1px solid rgba(56, 189, 248, 0.3)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                          >
                            <Mail size={11} /> Invited • {item.mode}
                          </span>
                        )}
                      </div>
                      <span
                        className="cap-badge"
                        style={{
                          background:
                            item.status === 'Completed'
                              ? 'rgba(16, 185, 129, 0.15)'
                              : item.status === 'In Progress'
                                ? 'rgba(245, 158, 11, 0.15)'
                                : item.status === 'Expired'
                                  ? 'rgba(239, 68, 68, 0.15)'
                                  : 'rgba(99, 102, 241, 0.15)',
                          color:
                            item.status === 'Completed'
                              ? '#34d399'
                              : item.status === 'In Progress'
                                ? '#fcd34d'
                                : item.status === 'Expired'
                                  ? '#f87171'
                                  : '#818cf8',
                          border: '1px solid currentColor'
                        }}
                      >
                        {item.status}
                      </span>
                    </div>

                    <h3 style={{ fontSize: '18px', fontWeight: 650, color: '#fff', marginBottom: '6px' }}>
                      {item.title}
                    </h3>
                    {(() => {
                      const subtitleParts = [
                        !isRoleRedundantInTitle(item.title, item.jobRole) ? item.jobRole : null,
                        item.id ? String(item.id) : null,
                        item.invitedDate ? `Invited ${item.invitedDate}` : null,
                      ].filter(Boolean);

                      return subtitleParts.length > 0 ? (
                        <p style={{ color: '#818cf8', fontSize: '13px', fontWeight: 500, marginBottom: '14px' }}>
                          {subtitleParts.join(' • ')}
                        </p>
                      ) : null;
                    })()}
                    <p style={{ color: '#9ca3af', fontSize: '13px', lineHeight: 1.5, marginBottom: '20px' }}>
                      {item.description}
                    </p>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '13px', color: '#d1d5db', marginBottom: '20px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Clock size={15} style={{ color: '#818cf8' }} /> {item.duration}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Calendar size={15} style={{ color: '#818cf8' }} /> Due: {item.dueDate}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <HelpCircle size={15} style={{ color: '#818cf8' }} /> {item.questionsCount || 0} {Number(item.questionsCount) === 1 ? 'Question' : 'Questions'}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Award size={15} style={{ color: '#818cf8' }} /> Pass: {item.passingScore || '70%'}
                      </div>
                    </div>
                  </div>

                  <div>
                    {item.status === 'Completed' && (item.completedDate || item.submissionId) && (
                      <div className="cap-submission-meta">
                        <span>{item.completedDate ? `Submitted ${item.completedDate}` : 'Submission recorded'}</span>
                        {item.submissionId && <span>Ref: {item.submissionId}</span>}
                      </div>
                    )}
                    {item.status === 'Completed' ? (
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: item.scoreAchieved ? 'space-between' : 'center',
                          alignItems: 'center',
                          gap: '12px',
                          flexWrap: 'wrap',
                          background: 'rgba(16, 185, 129, 0.1)',
                          padding: '12px 16px',
                          borderRadius: '10px',
                          border: '1px solid rgba(16, 185, 129, 0.2)',
                        }}
                      >
                        <span style={{ fontSize: '13px', color: '#34d399', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <CheckCircle2 size={16} />
                          {item.scoreAchieved ? 'Completed' : 'Completed (Pending Review)'}
                        </span>
                        {item.scoreAchieved && (
                          <span style={{ fontSize: '14px', fontWeight: 700, color: '#fff', textAlign: 'right' }}>
                            Score: {item.scoreAchieved}
                          </span>
                        )}
                      </div>
                    ) : item.isExpired ? (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(239, 68, 68, 0.1)', padding: '12px 16px', borderRadius: '10px', border: '1px solid rgba(239, 68, 68, 0.25)' }}>
                        <span style={{ fontSize: '13px', color: '#f87171', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <AlertCircle size={16} /> Invitation Expired
                        </span>
                        <span style={{ fontSize: '12px', color: '#fca5a5' }}>Ask recruiter to resend</span>
                      </div>
                    ) : (
                      <button
                        className="cap-btn-prim"
                        style={{ width: '100%', justifyContent: 'center' }}
                        onClick={() => navigate(`/a/${item.id}`)}
                      >
                        {item.status === 'In Progress' ? 'Continue Assessment' : 'Start Assessment'} <ChevronRight size={16} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      );
}
