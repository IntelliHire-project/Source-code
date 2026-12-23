import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import TakeAssessmentPage from '../pages/candidate/Assessments/TakeAssessmentPage';
import {
  getAssessmentById,
  resolveAssessmentInvite,
  submitAssessment,
} from '../api/assessmentApi';

const mockUseAuth = jest.fn();

jest.mock('../hooks/useAuth', () => ({
  __esModule: true,
  useAuth: () => mockUseAuth(),
  default: () => mockUseAuth(),
}));

jest.mock('../api/assessmentApi', () => ({
  getAssessmentById: jest.fn(),
  resolveAssessmentInvite: jest.fn(),
  startAssessmentInvite: jest.fn(),
  submitAssessment: jest.fn(),
}));

function LocationDisplay() {
  const loc = useLocation();
  return <div data-testid="location-display">{`${loc.pathname}${loc.search}`}</div>;
}

const renderAtRoute = (initialEntry) =>
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/a/:assessmentId" element={<TakeAssessmentPage />} />
        <Route path="/candidate/assessments/:assessmentId" element={<TakeAssessmentPage />} />
        <Route path="/signin" element={<LocationDisplay />} />
        <Route path="/candidate/my-assessments" element={<div>My Assessments Page</div>} />
        <Route path="/candidate/dashboard" element={<div>Candidate Dashboard</div>} />
        <Route path="/recruiter/dashboard" element={<div>Recruiter Dashboard</div>} />
      </Routes>
    </MemoryRouter>
  );

describe('Step 4.2 — TakeAssessmentPage Invite Resolution & Login Gate', () => {
  const logoutMock = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    logoutMock.mockResolvedValue();
    submitAssessment.mockResolvedValue({ working: true, submission: { status: 'Graded', finalScore: 90 } });
  });

  test('resolves ?invite token before redirecting unauthenticated user to /signin with pre-filled email', async () => {
    mockUseAuth.mockReturnValue({ user: null, loading: false, logout: logoutMock });
    resolveAssessmentInvite.mockResolvedValueOnce({
      working: true,
      requiresAuth: true,
      isCompleted: false,
      invitation: {
        assessmentId: 5,
        assessmentCode: 'A-1001',
        candidateEmail: 'alice@example.com',
        status: 'Opened',
      },
    });

    renderAtRoute('/a/A-1001?invite=tok-123');

    await waitFor(() => {
      expect(screen.getByTestId('location-display')).toHaveTextContent(
        '/signin?redirect=%2Fa%2FA-1001%3Finvite%3Dtok-123&email=alice%40example.com'
      );
    });

    expect(resolveAssessmentInvite).toHaveBeenCalledWith('tok-123');
    expect(getAssessmentById).not.toHaveBeenCalled();
  });

  test('shows Invitation Link Expired card without redirecting when unauthenticated user opens expired invite', async () => {
    mockUseAuth.mockReturnValue({ user: null, loading: false, logout: logoutMock });
    resolveAssessmentInvite.mockRejectedValueOnce({
      response: {
        status: 410,
        data: {
          message: 'This assessment invitation link has expired. Please ask the recruiter to resend it.',
        },
      },
    });

    renderAtRoute('/a/A-1001?invite=expired-tok');

    expect(await screen.findByText('Invitation Link Expired')).toBeInTheDocument();
    expect(
      screen.getByText('This assessment invitation link has expired. Please ask the recruiter to resend it.')
    ).toBeInTheDocument();
    expect(screen.queryByTestId('location-display')).not.toBeInTheDocument();
    expect(getAssessmentById).not.toHaveBeenCalled();
  });

  test('redirects unauthenticated direct /a/:id visitor to /signin preserving return path', async () => {
    mockUseAuth.mockReturnValue({ user: null, loading: false, logout: logoutMock });

    renderAtRoute('/a/A-1001');

    await waitFor(() => {
      expect(screen.getByTestId('location-display')).toHaveTextContent(
        '/signin?redirect=%2Fa%2FA-1001'
      );
    });

    expect(resolveAssessmentInvite).not.toHaveBeenCalled();
    expect(getAssessmentById).not.toHaveBeenCalled();
  });

  test('allows wrong-account / wrong-role signed-in user to Sign Out & Switch Account', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 9, email: 'bob@example.com', role: 'candidate' },
      loading: false,
      logout: logoutMock,
    });
    resolveAssessmentInvite.mockRejectedValueOnce({
      response: {
        status: 403,
        data: {
          message: 'This invitation was sent to a different email address. Please sign in with the invited account.',
        },
      },
    });

    renderAtRoute('/a/A-1001?invite=tok-alice');

    expect(await screen.findByText('Account Mismatch or Access Restricted')).toBeInTheDocument();
    expect(screen.getByText(/bob@example\.com/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Sign Out & Switch Account/i }));

    await waitFor(() => {
      expect(screen.getByTestId('location-display')).toHaveTextContent(
        '/signin?redirect=%2Fa%2FA-1001%3Finvite%3Dtok-alice'
      );
    });
    expect(logoutMock).toHaveBeenCalledTimes(1);
  });

  test('shows Assessment Already Completed screen when invited candidate has already submitted', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 42, email: 'alice@example.com', role: 'candidate' },
      loading: false,
      logout: logoutMock,
    });
    resolveAssessmentInvite.mockResolvedValueOnce({
      working: true,
      requiresAuth: false,
      isCompleted: true,
      invitation: {
        id: 'INV-1001',
        assessmentId: 5,
        assessmentCode: 'A-1001',
        assessmentTitle: 'Frontend Architecture Test',
        jobRole: 'Senior Frontend Engineer',
        company: 'Acme Corp',
        candidateEmail: 'alice@example.com',
        status: 'Completed',
        completedAt: '2026-12-20T10:00:00.000Z',
        submissionCode: 'SUB-1008',
        submissionStatus: 'Graded',
        submissionFinalScore: 88,
      },
    });

    renderAtRoute('/a/A-1001?invite=tok-done');

    expect(await screen.findByText('Assessment Already Completed')).toBeInTheDocument();
    expect(screen.getByText('SUB-1008')).toBeInTheDocument();
    expect(screen.getByText('88%')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Start Assessment Session/i })).not.toBeInTheDocument();
    expect(getAssessmentById).not.toHaveBeenCalled();
  });

  test('loads live assessment and shows invited email in instructions modal for active invite', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 42, email: 'alice@example.com', role: 'candidate' },
      loading: false,
      logout: logoutMock,
    });
    resolveAssessmentInvite.mockResolvedValueOnce({
      working: true,
      requiresAuth: false,
      isCompleted: false,
      invitation: {
        id: 'INV-1002',
        assessmentId: 5,
        assessmentCode: 'A-1001',
        candidateEmail: 'alice@example.com',
        status: 'Opened',
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      },
    });
    getAssessmentById.mockResolvedValueOnce({
      assessment: {
        id: 5,
        assessmentCode: 'A-1001',
        title: 'Backend Engineer Assessment',
        jobRole: 'Senior Backend Engineer',
        company: 'TechNova',
        duration: 45,
        passingScore: 70,
        questions: [
          {
            id: 1,
            title: 'HTTP Status Codes',
            type: 'mcq',
            points: 10,
            prompt: 'Which status indicates Gone?',
            options: ['404', '410', '403', '409'],
          },
        ],
      },
    });

    renderAtRoute('/a/A-1001?invite=tok-active');

    expect(
      await screen.findByRole('heading', { level: 3, name: 'Backend Engineer Assessment' })
    ).toBeInTheDocument();
    expect(screen.getByText(/alice@example\.com/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start Assessment Session/i })).toBeInTheDocument();
    expect(getAssessmentById).toHaveBeenCalledWith('A-1001');
  });

  test('loads direct authenticated /a/A-001 route without invite param (E2E backwards compatible)', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 42, email: 'candidate@intellihire.com', role: 'candidate' },
      loading: false,
      logout: logoutMock,
    });
    getAssessmentById.mockRejectedValueOnce({ response: { status: 404 }, message: 'Not found' });

    renderAtRoute('/a/A-001');

    expect(await screen.findByRole('button', { name: /Start Assessment Session/i })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: 'Senior Frontend Engineer Assessment' })
    ).toBeInTheDocument();
    expect(resolveAssessmentInvite).not.toHaveBeenCalled();
  });

  test('blocks recruiter accounts on direct /a/:id route and offers switching to candidate account', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 7, email: 'recruiter@intellihire.com', role: 'recruiter' },
      loading: false,
      logout: logoutMock,
    });

    renderAtRoute('/a/A-1001');

    expect(await screen.findByText('Candidate Account Required')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sign Out & Switch Account/i })).toBeInTheDocument();
    expect(getAssessmentById).not.toHaveBeenCalled();
  });

  test('blocks mismatched assessment route when invite token belongs to another assessment', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 42, email: 'alice@example.com', role: 'candidate' },
      loading: false,
      logout: logoutMock,
    });
    resolveAssessmentInvite.mockResolvedValueOnce({
      working: true,
      requiresAuth: true,
      isCompleted: false,
      invitation: {
        assessmentId: 5,
        assessmentCode: 'A-1001',
        candidateEmail: 'alice@example.com',
        status: 'Opened',
      },
    });

    renderAtRoute('/a/A-9999?invite=tok-123');

    expect(await screen.findByText('Assessment Link Mismatch')).toBeInTheDocument();
    expect(getAssessmentById).not.toHaveBeenCalled();
  });
});
