import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import CandidateDashboard, {
  CandidatePageContext,
} from '../pages/candidate/CandidateDashboard/CandidateDashboard';
import DashboardPage from '../pages/candidate/DashboardPage/DashboardPage';
import CandidateNotificationsPage from '../pages/candidate/Notifications/CandidateNotificationsPage';
import CandidateSidebar from '../components/common/CandidateSidebar';
import TopBar from '../components/TopBar/TopBar';
import { fetchMyInvitations } from '../api/assessmentApi';
import { fetchApplications } from '../api/applicationApi';
import { fetchMyInterviews } from '../api/interviewApi';
import { getCandidateCVs } from '../api/authApi';
import { getToken, getUser } from '../services/storage';
import { buildAssessmentNotifications } from '../utils/assessmentInviteUtils';

jest.mock('../api/assessmentApi', () => ({
  fetchMyInvitations: jest.fn(),
}));

jest.mock('../api/applicationApi', () => ({
  fetchApplications: jest.fn(),
}));

jest.mock('../api/interviewApi', () => ({
  fetchMyInterviews: jest.fn(),
}));

jest.mock('../api/authApi', () => ({
  getCandidateCVs: jest.fn(),
}));

jest.mock('../services/storage', () => ({
  getToken: jest.fn(),
  getUser: jest.fn(),
}));

const MOCK_USER = {
  id: 42,
  name: 'Hansi Upekka',
  full_name: 'Hansi Upekka',
  email: 'hansi@example.com',
  role: 'candidate',
};

const SAMPLE_INVITATIONS = [
  {
    id: 'INV-1',
    assessmentId: 101,
    assessmentCode: 'A-1001',
    assessmentTitle: 'Senior React Assessment',
    company: 'IntelliHire',
    jobRole: 'Senior Frontend Engineer',
    inviteMode: 'Mandatory',
    duration: 60,
    status: 'Sent',
    sentAt: '2026-12-27T09:00:00Z',
    expiresAt: '2026-12-30T09:00:00Z',
  },
  {
    id: 'INV-2',
    assessmentId: 102,
    assessmentCode: 'A-1002',
    assessmentTitle: 'System Design Assessment',
    company: 'CloudCore',
    jobRole: 'Platform Architect',
    inviteMode: 'Optional',
    duration: 45,
    status: 'Started',
    sentAt: '2026-12-26T09:00:00Z',
    expiresAt: '2026-12-29T09:00:00Z',
  },
  {
    id: 'INV-3',
    assessmentId: 103,
    assessmentCode: 'A-1003',
    assessmentTitle: 'Backend API Assessment',
    company: 'DataPulse',
    jobRole: 'Backend Engineer',
    inviteMode: 'Mandatory',
    duration: 50,
    status: 'Completed',
    sentAt: '2026-12-24T09:00:00Z',
    completedAt: '2026-12-25T11:00:00Z',
  },
  {
    id: 'INV-4',
    assessmentId: 104,
    assessmentCode: 'A-1004',
    assessmentTitle: 'Legacy SQL Screening',
    company: 'FinStack',
    jobRole: 'Data Engineer',
    inviteMode: 'Mandatory',
    duration: 30,
    status: 'Expired',
    sentAt: '2026-12-18T09:00:00Z',
    expiresAt: '2026-12-20T09:00:00Z',
  },
];

const renderWithAuth = (ui, { initialEntries = ['/candidate'] } = {}) =>
  render(
    <AuthContext.Provider
      value={{
        user: MOCK_USER,
        loading: false,
        logout: jest.fn(),
        updateAuthUser: jest.fn(),
      }}
    >
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </AuthContext.Provider>
  );

describe('Candidate live assessment notifications & dashboard alerts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getToken.mockReturnValue('valid-jwt-token');
    getUser.mockReturnValue(MOCK_USER);
    fetchApplications.mockResolvedValue({ applications: [] });
    fetchMyInterviews.mockResolvedValue({ interviews: [] });
    getCandidateCVs.mockResolvedValue({ cvs: [] });
  });

  test('CandidateDashboard loads invitations, populates TopBar dropdown & sidebar badges, and navigates via View All and item clicks', async () => {
    fetchMyInvitations.mockResolvedValue({ invitations: SAMPLE_INVITATIONS });

    renderWithAuth(
      <Routes>
        <Route path="/candidate" element={<CandidateDashboard />}>
          <Route index element={<DashboardPage />} />
          <Route path="notifications" element={<CandidateNotificationsPage />} />
          <Route
            path="assessments"
            element={<div data-testid="assessments-route">My Assessments Route</div>}
          />
        </Route>
        <Route
          path="/a/:code"
          element={<div data-testid="take-assessment-route">Take Assessment Page</div>}
        />
      </Routes>
    );

    await waitFor(() => expect(fetchMyInvitations).toHaveBeenCalled());

    // Dashboard home banner displays the 2 pending invitations
    const alertRegion = await screen.findByRole('region', {
      name: 'Pending assessment invitations',
    });
    expect(within(alertRegion).getByText(/You have 2 pending assessment invitation/i)).toBeTruthy();
    expect(within(alertRegion).getByText('Senior React Assessment')).toBeTruthy();
    expect(within(alertRegion).getByText('System Design Assessment')).toBeTruthy();
    expect(within(alertRegion).getByRole('button', { name: /Start Assessment/i })).toBeTruthy();
    expect(within(alertRegion).getByRole('button', { name: /Continue Assessment/i })).toBeTruthy();

    // Sidebar badges appear on My assessments and Notifications
    const sidebarNav = screen.getByRole('complementary', { name: 'Candidate navigation' });
    const assessmentsLink = within(sidebarNav).getByRole('link', { name: /My assessments/i });
    const notificationsLink = within(sidebarNav).getByRole('link', { name: /Notifications/i });
    expect(within(assessmentsLink).getByText('2')).toBeTruthy();
    expect(within(notificationsLink).getByText('2')).toBeTruthy();

    // Open TopBar bell dropdown and verify items + View All navigation
    const bellBtn = screen.getByRole('button', { name: /notification/i });
    expect(within(bellBtn).getByText('2')).toBeTruthy();
    fireEvent.click(bellBtn);

    const dropdown = screen.getByRole('dialog', { name: 'Assessment notifications' });
    expect(within(dropdown).getByText('2 pending')).toBeTruthy();
    expect(within(dropdown).getByText('Senior React Assessment')).toBeTruthy();
    expect(within(dropdown).getByText('System Design Assessment')).toBeTruthy();

    fireEvent.click(within(dropdown).getByRole('button', { name: 'View All' }));
    expect(
      await screen.findByText(
        'Track assessment invitations sent by recruiters, deadlines, and submission updates.'
      )
    ).toBeTruthy();

    // Open dropdown again and click first pending notification item -> /a/A-1001
    fireEvent.click(screen.getByRole('button', { name: /notification/i }));
    const reopenedDropdown = screen.getByRole('dialog', { name: 'Assessment notifications' });
    const firstNotifBtn = within(reopenedDropdown).getByRole('button', {
      name: /Senior React Assessment/i,
    });
    fireEvent.click(firstNotifBtn);

    expect(await screen.findByTestId('take-assessment-route')).toBeTruthy();
  });

  test('DashboardPage hides pending invitations banner when no invitations are pending and navigates when Start Assessment is clicked', async () => {
    const setPageLabel = jest.fn();

    const { rerender } = render(
      <AuthContext.Provider
        value={{ user: MOCK_USER, loading: false, logout: jest.fn(), updateAuthUser: jest.fn() }}
      >
        <CandidatePageContext.Provider
          value={{
            setPageLabel,
            invitations: [],
            pendingInvites: [],
            assessmentNotifications: [],
            invitationsLoading: false,
          }}
        >
          <MemoryRouter initialEntries={['/candidate']}>
            <Routes>
              <Route path="/candidate" element={<DashboardPage />} />
              <Route
                path="/a/:code"
                element={<div data-testid="started-assessment">Started Assessment</div>}
              />
            </Routes>
          </MemoryRouter>
        </CandidatePageContext.Provider>
      </AuthContext.Provider>
    );

    expect(screen.queryByRole('region', { name: 'Pending assessment invitations' })).toBeNull();
    expect(setPageLabel).toHaveBeenCalledWith('DASHBOARD');

    rerender(
      <AuthContext.Provider
        value={{ user: MOCK_USER, loading: false, logout: jest.fn(), updateAuthUser: jest.fn() }}
      >
        <CandidatePageContext.Provider
          value={{
            setPageLabel,
            invitations: [SAMPLE_INVITATIONS[0]],
            pendingInvites: [SAMPLE_INVITATIONS[0]],
            assessmentNotifications: buildAssessmentNotifications([SAMPLE_INVITATIONS[0]]),
            invitationsLoading: false,
          }}
        >
          <MemoryRouter initialEntries={['/candidate']}>
            <Routes>
              <Route path="/candidate" element={<DashboardPage />} />
              <Route
                path="/a/:code"
                element={<div data-testid="started-assessment">Started Assessment</div>}
              />
            </Routes>
          </MemoryRouter>
        </CandidatePageContext.Provider>
      </AuthContext.Provider>
    );

    const banner = screen.getByRole('region', { name: 'Pending assessment invitations' });
    fireEvent.click(within(banner).getByRole('button', { name: /Start Assessment/i }));
    expect(await screen.findByTestId('started-assessment')).toBeTruthy();
  });

  test('CandidateNotificationsPage filters tabs accurately and supports refreshInvitations & navigation', async () => {
    const setPageLabel = jest.fn();
    const refreshInvitations = jest.fn();
    const notifications = buildAssessmentNotifications(SAMPLE_INVITATIONS);

    render(
      <CandidatePageContext.Provider
        value={{
          setPageLabel,
          invitations: SAMPLE_INVITATIONS,
          pendingInvites: SAMPLE_INVITATIONS.slice(0, 2),
          assessmentNotifications: notifications,
          invitationsLoading: false,
          refreshInvitations,
        }}
      >
        <MemoryRouter initialEntries={['/candidate/notifications']}>
          <Routes>
            <Route path="/candidate/notifications" element={<CandidateNotificationsPage />} />
            <Route
              path="/candidate/assessments"
              element={<div data-testid="assessments-list-target">Assessments List</div>}
            />
            <Route
              path="/a/:code"
              element={<div data-testid="assessment-target">Assessment Landing</div>}
            />
          </Routes>
        </MemoryRouter>
      </CandidatePageContext.Provider>
    );

    expect(setPageLabel).toHaveBeenCalledWith('NOTIFICATIONS');
    expect(screen.getByRole('tab', { name: 'All (4)' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Action Required (2)' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Completed / Expired (2)' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Refresh/i }));
    expect(refreshInvitations).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('tab', { name: 'Action Required (2)' }));
    expect(screen.getByText('Senior React Assessment')).toBeTruthy();
    expect(screen.getByText('System Design Assessment')).toBeTruthy();
    expect(screen.queryByText('Backend API Assessment')).toBeNull();
    expect(screen.queryByText('Legacy SQL Screening')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Completed / Expired (2)' }));
    expect(screen.queryByText('Senior React Assessment')).toBeNull();
    expect(screen.getByText('Backend API Assessment')).toBeTruthy();
    expect(screen.getByText('Legacy SQL Screening')).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: 'Open Assessments' })[0]);
    expect(await screen.findByTestId('assessments-list-target')).toBeTruthy();
  });

  test('TopBar notification dropdown closes on outside click and CandidateSidebar omits 0 count badge', () => {
    const notifications = buildAssessmentNotifications([SAMPLE_INVITATIONS[2]]);

    renderWithAuth(
      <div>
        <div data-testid="outside-area">Outside</div>
        <TopBar
          user={MOCK_USER}
          notificationsCount={0}
          notifications={notifications}
          notificationsLinkPath="/candidate/notifications"
        />
        <CandidateSidebar pendingAssessmentsCount={0} />
      </div>
    );

    const sidebarNav = screen.getByRole('complementary', { name: 'Candidate navigation' });
    expect(within(sidebarNav).getByRole('link', { name: 'My assessments' })).toBeTruthy();
    expect(within(sidebarNav).getByRole('link', { name: 'Notifications' })).toBeTruthy();
    expect(within(sidebarNav).queryByText('0')).toBeNull();

    const bellBtn = screen.getByRole('button', { name: /notification/i });
    fireEvent.click(bellBtn);

    const dialog = screen.getByRole('dialog', { name: 'Assessment notifications' });
    expect(within(dialog).getByText('All caught up')).toBeTruthy();

    fireEvent.mouseDown(screen.getByTestId('outside-area'));
    expect(screen.queryByRole('dialog', { name: 'Assessment notifications' })).toBeNull();
  });
});
