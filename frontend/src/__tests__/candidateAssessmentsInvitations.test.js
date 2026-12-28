import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import CandidateAssessmentsListPage from '../pages/candidate/Assessments/CandidateAssessmentsListPage';
import ApplicationDetails from '../pages/candidate/ApplicationDetails/ApplicationDetails';
import { CandidatePageContext } from '../pages/candidate/CandidateDashboard/CandidateDashboard';
import {
  fetchAssessments,
  fetchMySubmissions,
  fetchMyInvitations,
} from '../api/assessmentApi';
import { getToken, getUser } from '../services/storage';
import { getApplication } from '../api/applicationApi';

const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
  useParams: () => ({ applicationId: '1' }),
}));

jest.mock('../api/assessmentApi', () => ({
  fetchAssessments: jest.fn(),
  fetchMySubmissions: jest.fn(),
  fetchMyInvitations: jest.fn(),
}));
jest.mock('../api/applicationApi', () => ({ getApplication: jest.fn() }));

jest.mock('../services/storage', () => ({
  getToken: jest.fn(),
  getUser: jest.fn(),
}));

jest.mock('../pages/candidate/CandidateDashboard/CandidateDashboard', () => ({
  CandidatePageContext: require('react').createContext({
    setPageLabel: jest.fn(),
  }),
}));

describe('Step 4.4 — Candidate Assessments & Application Invitations Integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    getToken.mockReturnValue('valid-jwt-token');
    getUser.mockReturnValue({ id: 42, role: 'candidate' });
  });

  test('CandidateAssessmentsListPage merges fetchMyInvitations, disables expired cards, and navigates to active assessment', async () => {
    fetchAssessments.mockResolvedValueOnce({ assessments: [] });
    fetchMySubmissions.mockResolvedValueOnce({ submissions: [] });
    fetchMyInvitations.mockResolvedValueOnce({
      invitations: [
        {
          id: 'INV-1001',
          assessmentId: 5,
          assessmentCode: 'A-1001',
          assessmentTitle: 'Frontend Take-Home Screen',
          jobRole: 'Senior React Engineer',
          company: 'Acme Labs',
          inviteMode: 'Mandatory',
          status: 'Started',
          duration: 45,
          questionCount: 4,
          passingScore: 75,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        },
        {
          id: 'INV-1002',
          assessmentId: 8,
          assessmentCode: 'A-2002',
          assessmentTitle: 'Cloud Architecture Screen',
          jobRole: 'Platform Engineer',
          company: 'Orbit Cloud',
          inviteMode: 'Optional',
          status: 'Expired',
          duration: 60,
          questionCount: 3,
          passingScore: 70,
          expiresAt: '2026-10-01T10:00:00.000Z',
        },
      ],
    });

    render(
      <MemoryRouter>
        <Routes>
          <Route path="*" element={<CandidateAssessmentsListPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('Frontend Take-Home Screen')).toBeInTheDocument();
    expect(screen.getByText(/Invited • Mandatory/i)).toBeInTheDocument();
    expect(screen.getByText('Invitation Expired')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All (2)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'In Progress (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Expired (1)' })).toBeInTheDocument();

    // Filter to Expired tab and verify only the expired assessment stays visible
    fireEvent.click(screen.getByRole('button', { name: 'Expired (1)' }));
    expect(screen.queryByText('Frontend Take-Home Screen')).not.toBeInTheDocument();
    expect(screen.getByText('Cloud Architecture Screen')).toBeInTheDocument();

    // Switch back to All and click Continue Assessment
    fireEvent.click(screen.getByRole('button', { name: 'All (2)' }));
    const continueBtn = screen.getByRole('button', { name: /Continue Assessment/i });
    fireEvent.click(continueBtn);
    expect(mockNavigate).toHaveBeenCalledWith('/a/A-1001');
  });

  test('ApplicationDetails loads live matched invitation and replaces hardcoded /a/A-001 navigation', async () => {
    // Invitations are now matched against a loaded application instead of a mock detail.
    getApplication.mockResolvedValueOnce({ application: {
      id: 1, title: 'Senior Frontend Engineer', company: 'TechFlow Systems',
      location: 'Remote', status: 'applied', appliedAt: '2026-12-01T10:00:00Z',
    } });
    fetchMyInvitations.mockResolvedValueOnce({
      invitations: [
        {
          id: 'INV-55',
          assessmentId: 12,
          assessmentCode: 'A-4040',
          assessmentTitle: 'TechFlow Senior React Challenge',
          jobRole: 'Senior Frontend Engineer',
          company: 'TechFlow Systems',
          inviteMode: 'Mandatory',
          status: 'Opened',
          duration: 50,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        },
      ],
    });

    render(
      <CandidatePageContext.Provider value={{ setPageLabel: jest.fn() }}>
        <ApplicationDetails />
      </CandidatePageContext.Provider>
    );

    expect(await screen.findByText('TechFlow Senior React Challenge')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Start assessment/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/a/A-4040');

    fireEvent.click(screen.getByRole('button', { name: /Review instructions/i }));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenNthCalledWith(2, '/a/A-4040');
    });
  });

  test('CandidateAssessmentsListPage completed footer shows only Completed (Pending Review) until final score is graded', async () => {
    fetchAssessments.mockResolvedValueOnce({ assessments: [] });
    fetchMySubmissions.mockResolvedValueOnce({
      submissions: [
        {
          id: 'SUB-1',
          assessmentId: 5,
          assessmentCode: 'A-1001',
          autoScore: 100,
          finalScore: null,
          status: 'Needs Grading',
        },
      ],
    });
    fetchMyInvitations.mockResolvedValueOnce({
      invitations: [
        {
          id: 'INV-1001',
          assessmentId: 5,
          assessmentCode: 'A-1001',
          assessmentTitle: 'Senior Software Engineer — React Assessment',
          jobRole: 'Senior Software Engineer — React',
          company: 'IntelliHire',
          inviteMode: 'Mandatory',
          status: 'Completed',
          duration: 90,
          questionCount: 4,
          passingScore: 75,
          sentAt: '2026-12-20T10:00:00.000Z',
          completedAt: '2026-12-22T12:00:00.000Z',
          submissionAutoScore: 100,
          submissionFinalScore: null,
        },
      ],
    });

    render(
      <MemoryRouter>
        <Routes>
          <Route path="*" element={<CandidateAssessmentsListPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('Completed (Pending Review)')).toBeInTheDocument();
    expect(screen.queryByText(/Score:/i)).not.toBeInTheDocument();
    // Redundant role subtitle is omitted while code + invite date and card metrics render cleanly
    expect(screen.queryByText('Senior Software Engineer — React')).not.toBeInTheDocument();
    expect(screen.getByText(/A-1001/)).toBeInTheDocument();
    expect(screen.getByText('4 Questions')).toBeInTheDocument();
    expect(screen.getByText('Pass: 75%')).toBeInTheDocument();
    expect(screen.getByText(/Ref: SUB-1/i)).toBeInTheDocument();
  });
});
