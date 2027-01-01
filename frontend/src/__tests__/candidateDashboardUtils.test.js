import {
  extractCandidateCvsList,
  extractCandidateApplicationsList,
  extractCandidateInterviewsList,
  formatRelativeTime,
  resolveCvStatusSummary,
  buildCandidateDashboardStats,
  buildCandidateRecentActivities,
} from '../utils/candidateDashboardUtils';

describe('candidateDashboardUtils', () => {
  test('extracts API lists cleanly across response envelope shapes', () => {
    expect(extractCandidateCvsList({ cvs: [{ id: 1 }] })).toEqual([{ id: 1 }]);
    expect(extractCandidateCvsList({ data: { cvs: [{ id: 2 }] } })).toEqual([{ id: 2 }]);
    expect(extractCandidateCvsList(null)).toEqual([]);

    expect(extractCandidateApplicationsList({ applications: [{ id: 10 }] })).toEqual([{ id: 10 }]);
    expect(extractCandidateApplicationsList({ data: [{ id: 11 }] })).toEqual([{ id: 11 }]);

    expect(extractCandidateInterviewsList({ interviews: [{ allocationId: 20 }] })).toEqual([
      { allocationId: 20 },
    ]);
    expect(extractCandidateInterviewsList(undefined)).toEqual([]);
  });

  test('formatRelativeTime handles recent, past, future, and invalid timestamps safely', () => {
    const now = new Date('2027-01-01T12:00:00Z');
    expect(formatRelativeTime('2027-01-01T11:59:30Z', now)).toBe('Just now');
    expect(formatRelativeTime('2027-01-01T11:45:00Z', now)).toBe('15 mins ago');
    expect(formatRelativeTime('2027-01-01T10:00:00Z', now)).toBe('2 hours ago');
    expect(formatRelativeTime('2026-12-29T12:00:00Z', now)).toBe('3 days ago');
    expect(formatRelativeTime('2027-01-05T10:00:00Z', now)).toBe('Jan 5, 2027');
    expect(formatRelativeTime('invalid-date', now)).toBe('Recently');
    expect(formatRelativeTime(null, now)).toBe('Recently');
  });

  test('resolveCvStatusSummary returns Not Uploaded for new candidate without fake score', () => {
    expect(resolveCvStatusSummary([])).toEqual({
      hasCv: false,
      cvCount: 0,
      activeCvName: '',
      atsScore: null,
      label: 'CV Status',
      value: 'Not Uploaded',
    });

    expect(
      resolveCvStatusSummary([
        { id: 1, cv_name: 'Candidate_CV.pdf', is_active: true, insights: null },
      ])
    ).toEqual({
      hasCv: true,
      cvCount: 1,
      activeCvName: 'Candidate_CV.pdf',
      atsScore: null,
      label: 'CV Status',
      value: 'Uploaded',
    });

    expect(
      resolveCvStatusSummary([
        {
          id: 2,
          cv_name: 'Scored_CV.pdf',
          is_active: true,
          insights: JSON.stringify({ atsScore: 84 }),
        },
      ])
    ).toEqual({
      hasCv: true,
      cvCount: 1,
      activeCvName: 'Scored_CV.pdf',
      atsScore: 84,
      label: 'CV Score',
      value: '84%',
    });
  });

  test('buildCandidateDashboardStats returns zeroed metrics for a brand-new candidate', () => {
    const stats = buildCandidateDashboardStats();
    expect(stats).toEqual([
      {
        key: 'applications',
        label: 'Applications Submitted',
        value: '0',
        variant: 'gold',
        path: '/candidate/applications',
      },
      {
        key: 'interviews',
        label: 'Interviews Scheduled',
        value: '0',
        variant: 'blue',
        path: '/candidate/applications',
      },
      {
        key: 'cv',
        label: 'CV Status',
        value: 'Not Uploaded',
        variant: 'gold',
        path: '/candidate/cv-management',
      },
      {
        key: 'assessments',
        label: 'Pending Assessments',
        value: '0',
        variant: 'green',
        path: '/candidate/assessments',
      },
    ]);
  });

  test('buildCandidateDashboardStats counts live items and excludes cancelled interviews', () => {
    const stats = buildCandidateDashboardStats({
      applications: [{ id: 1 }, { id: 2 }],
      interviews: [
        { allocationId: 1, status: 'SCHEDULED' },
        { allocationId: 2, status: 'CANCELLED' },
      ],
      cvs: [{ id: 9, cv_name: 'Resume.pdf', is_active: true, insights: { atsScore: 91 } }],
      pendingInvites: [{ id: 'INV-1', status: 'Sent' }],
    });

    expect(stats.map((item) => [item.label, item.value])).toEqual([
      ['Applications Submitted', '2'],
      ['Interviews Scheduled', '1'],
      ['CV Score', '91%'],
      ['Pending Assessments', '1'],
    ]);
    expect(stats[2].path).toBe('/candidate/cv-insights');
  });

  test('buildCandidateRecentActivities returns empty array when new and sorts live activity newest-first', () => {
    const now = new Date('2027-01-01T12:00:00Z');
    expect(buildCandidateRecentActivities({ now })).toEqual([]);
    expect(buildCandidateRecentActivities({ now, cvs: [{ id: 1 }], limit: 0 })).toEqual([]);

    const activities = buildCandidateRecentActivities({
      now,
      applications: [
        {
          id: 14,
          title: 'Frontend Developer',
          company: 'Acme Corp',
          appliedAt: '2027-01-01T10:00:00Z',
        },
      ],
      invitations: [
        {
          id: 'INV-1',
          assessmentCode: 'A-1001',
          assessmentTitle: 'React Coding Test',
          company: 'Acme Corp',
          status: 'Sent',
          sentAt: '2027-01-01T11:30:00Z',
        },
        {
          id: 'INV-SKIP',
          assessmentCode: 'A-1002',
          status: 'Skipped',
          sentAt: '2027-01-01T11:50:00Z',
        },
      ],
      interviews: [
        {
          allocationId: 5,
          jobPosition: 'Frontend Developer',
          interviewDate: '2027-01-01T08:00:00Z',
          displayDate: 'Jan 1, 2027',
          startTime: '10:00 AM',
          status: 'SCHEDULED',
        },
        {
          allocationId: 6,
          jobPosition: 'Old Role',
          interviewDate: '2027-01-01T11:55:00Z',
          status: 'CANCELLED',
        },
      ],
      cvs: [
        {
          id: 3,
          cv_name: 'Hansi_CV.pdf',
          created_at: '2026-12-31T12:00:00Z',
        },
      ],
    });

    expect(activities.map((a) => a.type)).toEqual([
      'assessment',
      'application',
      'interview',
      'cv',
    ]);
    expect(activities[0]).toMatchObject({
      type: 'assessment',
      title: 'Assessment invitation: React Coding Test (Acme Corp)',
      time: '30 mins ago',
      path: '/a/A-1001',
    });
    expect(activities[1].path).toBe('/candidate/applications/14');
    expect(activities[3]).toMatchObject({
      type: 'cv',
      title: 'Uploaded CV: Hansi_CV.pdf',
      time: '1 day ago',
      path: '/candidate/cv-management',
    });
  });
});
