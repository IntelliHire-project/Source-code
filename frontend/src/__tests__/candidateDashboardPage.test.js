import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import { CandidatePageContext } from '../pages/candidate/CandidateDashboard/CandidateDashboard';
import DashboardPage from '../pages/candidate/DashboardPage/DashboardPage';
import { fetchApplications } from '../api/applicationApi';
import { fetchMyInterviews } from '../api/interviewApi';
import { getCandidateCVs } from '../api/authApi';

jest.mock('../api/applicationApi', () => ({
  fetchApplications: jest.fn(),
}));

jest.mock('../api/interviewApi', () => ({
  fetchMyInterviews: jest.fn(),
}));

jest.mock('../api/authApi', () => ({
  getCandidateCVs: jest.fn(),
}));

const NEW_USER = {
  id: 99,
  name: 'Nimali Perera',
  full_name: 'Nimali Perera',
  email: 'nimali@example.com',
  role: 'candidate',
};

const renderDashboard = ({
  user = NEW_USER,
  invitations = [],
  pendingInvites = [],
  invitationsLoading = false,
} = {}) => {
  const setPageLabel = jest.fn();

  return render(
    <AuthContext.Provider
      value={{ user, loading: false, logout: jest.fn(), updateAuthUser: jest.fn() }}
    >
      <CandidatePageContext.Provider
        value={{
          setPageLabel,
          user,
          invitations,
          pendingInvites,
          assessmentNotifications: [],
          invitationsLoading,
        }}
      >
        <MemoryRouter initialEntries={['/candidate/dashboard']}>
          <Routes>
            <Route path="/candidate/dashboard" element={<DashboardPage />} />
            <Route
              path="/candidate/cv-management"
              element={<div data-testid="cv-management-route">CV Management Page</div>}
            />
            <Route
              path="/candidate/jobs"
              element={<div data-testid="jobs-route">Find Jobs Page</div>}
            />
            <Route
              path="/candidate/applications"
              element={<div data-testid="applications-route">My Applications Page</div>}
            />
            <Route
              path="/candidate/applications/:id"
              element={<div data-testid="application-detail-route">Application Detail</div>}
            />
            <Route
              path="/candidate/assessments"
              element={<div data-testid="assessments-route">My Assessments Page</div>}
            />
            <Route
              path="/candidate/cv-insights"
              element={<div data-testid="cv-insights-route">CV Insights Page</div>}
            />
            <Route
              path="/a/:code"
              element={<div data-testid="take-assessment-route">Take Assessment Page</div>}
            />
          </Routes>
        </MemoryRouter>
      </CandidatePageContext.Provider>
    </AuthContext.Provider>
  );
};

describe('DashboardPage — New Candidate vs Active Candidate Experience', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('shows zeroed KPIs, onboarding empty state, and zero mock data for a brand-new candidate', async () => {
    fetchApplications.mockResolvedValue({ applications: [] });
    fetchMyInterviews.mockResolvedValue({ interviews: [] });
    getCandidateCVs.mockResolvedValue({ cvs: [] });

    renderDashboard();

    await waitFor(() => expect(getCandidateCVs).toHaveBeenCalledTimes(1));
    expect(fetchApplications).toHaveBeenCalledTimes(1);
    expect(fetchMyInterviews).toHaveBeenCalledWith({ email: 'nimali@example.com' });

    expect(await screen.findByText('Welcome, Nimali')).toBeTruthy();
    expect(
      screen.getByText(
        'Start by uploading your CV, browsing open jobs, or tracking assessment invitations.'
      )
    ).toBeTruthy();

    expect(screen.getByRole('button', { name: /Applications Submitted\s*0/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Interviews Scheduled\s*0/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /CV Status\s*Not Uploaded/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Pending Assessments\s*0/i })).toBeTruthy();

    // Ensure no hardcoded mock demo strings exist
    expect(screen.queryByText(/TechFlow Systems/i)).toBeNull();
    expect(screen.queryByText(/Nexus Creative/i)).toBeNull();
    expect(screen.queryByText('78%')).toBeNull();
    expect(screen.queryByText(/Job Matches/i)).toBeNull();

    const emptyBox = screen.getByLabelText('No recent activity');
    expect(within(emptyBox).getByText('No recent activity yet')).toBeTruthy();

    fireEvent.click(within(emptyBox).getByRole('button', { name: /Upload Your CV/i }));
    expect(await screen.findByTestId('cv-management-route')).toBeTruthy();
  });

  test('navigates to Find Jobs from the new-candidate empty state Browse Open Jobs button', async () => {
    fetchApplications.mockResolvedValue({ applications: [] });
    fetchMyInterviews.mockResolvedValue({ interviews: [] });
    getCandidateCVs.mockResolvedValue({ cvs: [] });

    renderDashboard();

    const emptyBox = await screen.findByLabelText('No recent activity');
    fireEvent.click(within(emptyBox).getByRole('button', { name: /Browse Open Jobs/i }));
    expect(await screen.findByTestId('jobs-route')).toBeTruthy();
  });

  test('renders live KPI metrics, sorted recent activity, and working navigation for an active candidate', async () => {
    const invite = {
      id: 'INV-1',
      assessmentCode: 'A-1001',
      assessmentTitle: 'Frontend React Evaluation',
      company: 'Acme Cloud',
      jobRole: 'Frontend Engineer',
      inviteMode: 'Mandatory',
      duration: 60,
      status: 'Sent',
      sentAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
    };

    fetchApplications.mockResolvedValue({
      applications: [
        {
          id: 501,
          title: 'Frontend Engineer',
          company: 'Acme Cloud',
          appliedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
        },
        {
          id: 502,
          title: 'UI Engineer',
          company: 'BrightLabs',
          appliedAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
        },
      ],
    });
    fetchMyInterviews.mockResolvedValue({
      interviews: [
        {
          allocationId: 11,
          jobPosition: 'Frontend Engineer',
          interviewDate: new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(),
          displayDate: 'Jan 1, 2027',
          startTime: '02:00 PM',
          status: 'SCHEDULED',
        },
        {
          allocationId: 12,
          jobPosition: 'Old Vacancy',
          interviewDate: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
          status: 'CANCELLED',
        },
      ],
    });
    getCandidateCVs.mockResolvedValue({
      cvs: [
        {
          id: 7,
          cv_name: 'Nimali_Resume.pdf',
          is_active: true,
          insights: { atsScore: 86 },
          created_at: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
        },
      ],
    });

    renderDashboard({
      invitations: [invite],
      pendingInvites: [invite],
    });

    expect(await screen.findByText('Welcome back, Nimali')).toBeTruthy();
    expect(await screen.findByRole('button', { name: /Applications Submitted\s*2/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Interviews Scheduled\s*1/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /CV Score\s*86%/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Pending Assessments\s*1/i })).toBeTruthy();

    expect(
      screen.getByRole('button', { name: /Assessment invitation: Frontend React Evaluation/i })
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Applied to Frontend Engineer @ Acme Cloud/i })
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /Uploaded CV: Nimali_Resume\.pdf/i })).toBeTruthy();

    // Clicking CV Score navigates straight to CV Insights
    fireEvent.click(screen.getByRole('button', { name: /CV Score\s*86%/i }));
    expect(await screen.findByTestId('cv-insights-route')).toBeTruthy();
  });

  test('degrades gracefully on partial API failures without falling back to mock values', async () => {
    fetchApplications.mockResolvedValue({
      applications: [
        {
          id: 88,
          title: 'Backend Developer',
          company: 'DataPulse',
          appliedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
        },
      ],
    });
    fetchMyInterviews.mockRejectedValue(new Error('Interviews unavailable'));
    getCandidateCVs.mockRejectedValue(new Error('CVs unavailable'));

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Applications Submitted\s*1/i })).toBeTruthy();
    });

    expect(screen.getByRole('button', { name: /Interviews Scheduled\s*0/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /CV Status\s*Not Uploaded/i })).toBeTruthy();
    expect(screen.queryByText(/TechFlow Systems/i)).toBeNull();
    expect(screen.queryByText('78%')).toBeNull();
  });
});
