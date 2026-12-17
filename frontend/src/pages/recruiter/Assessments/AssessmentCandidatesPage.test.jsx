import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AssessmentCandidatesPage from './AssessmentCandidatesPage';
import {
  fetchAssessmentInvitations,
  fetchAssessmentSubmissions,
  getAssessmentById,
  sendAssessmentInvites,
} from '../../../api/assessmentApi';

const mockNavigate = jest.fn();
let mockAssessmentId = 'A-1001';

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
  useParams: () => ({ assessmentId: mockAssessmentId }),
}));

jest.mock('./AssessmentShell', () => ({ children }) => <div data-testid="assessment-shell">{children}</div>);

jest.mock('../../../api/assessmentApi', () => ({
  getAssessmentById: jest.fn(),
  fetchAssessmentSubmissions: jest.fn(),
  fetchAssessmentInvitations: jest.fn(),
  sendAssessmentInvites: jest.fn(),
}));

describe('AssessmentCandidatesPage — Submissions & Invitation Tracking', () => {
  beforeEach(() => {
    mockAssessmentId = 'A-1001';
    jest.clearAllMocks();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: jest.fn().mockResolvedValue(undefined) },
    });
  });

  test('renders submissions and invitation tracking statuses, hiding resend on Completed rows', async () => {
    getAssessmentById.mockResolvedValueOnce({
      assessment: { id: 'A-1001', assessmentCode: 'A-1001', title: 'React Test', status: 'Active' },
    });
    fetchAssessmentSubmissions.mockResolvedValueOnce({
      submissions: [
        {
          id: 'SUB-1001',
          candidateName: 'Alex Rivera',
          initials: 'AR',
          autoScore: 90,
          finalScore: 90,
          status: 'Graded',
          timeSpentSeconds: 600,
          submittedAt: '2026-12-10T10:00:00.000Z',
        },
      ],
    });
    fetchAssessmentInvitations.mockResolvedValueOnce({
      invitations: [
        {
          id: 'INV-1001',
          candidateEmail: 'alex@example.com',
          candidateName: 'Alex Rivera',
          inviteMode: 'Mandatory',
          status: 'Completed',
          submissionCode: 'SUB-1001',
          sentAt: '2026-12-09T10:00:00.000Z',
          expiresAt: '2026-12-12T10:00:00.000Z',
        },
        {
          id: 'INV-1002',
          candidateEmail: 'sam@example.com',
          candidateName: 'Sam Lee',
          inviteMode: 'Optional',
          status: 'Opened',
          sentAt: '2026-12-10T10:00:00.000Z',
          expiresAt: '2026-12-13T10:00:00.000Z',
        },
        {
          id: 'INV-1003',
          candidateEmail: 'skip@example.com',
          inviteMode: 'Skip',
          status: 'Skipped',
          sentAt: '2026-12-10T10:00:00.000Z',
          expiresAt: '2026-12-13T10:00:00.000Z',
        },
      ],
    });

    render(<AssessmentCandidatesPage />);

    await waitFor(() => {
      expect(screen.getByText('Candidate Results')).toBeInTheDocument();
      expect(screen.getByText('sam@example.com')).toBeInTheDocument();
    });

    expect(screen.getByRole('heading', { name: /invited candidates \(3\)/i })).toBeInTheDocument();
    expect(screen.getByText('Opened')).toBeInTheDocument();
    expect(screen.getByText('Completed')).toBeInTheDocument();
    expect(screen.getByText('Skipped')).toBeInTheDocument();

    // Only non-completed rows offer resend/send action; completed row links to report
    expect(screen.getAllByRole('button', { name: /^resend invite$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^send invite$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /view report/i })).toHaveLength(2);
  });

  test('resends pending invitation and refreshes invitations list', async () => {
    getAssessmentById.mockResolvedValueOnce({
      assessment: { id: 'A-1001', assessmentCode: 'A-1001', title: 'React Test', status: 'Active' },
    });
    fetchAssessmentSubmissions.mockResolvedValueOnce({ submissions: [] });
    fetchAssessmentInvitations
      .mockResolvedValueOnce({
        invitations: [
          {
            id: 'INV-1002',
            candidateEmail: 'sam@example.com',
            candidateName: 'Sam Lee',
            inviteMode: 'Optional',
            status: 'Expired',
            sentAt: '2026-12-01T10:00:00.000Z',
            expiresAt: '2026-12-04T10:00:00.000Z',
          },
        ],
      })
      .mockResolvedValueOnce({
        invitations: [
          {
            id: 'INV-1002',
            candidateEmail: 'sam@example.com',
            candidateName: 'Sam Lee',
            inviteMode: 'Optional',
            status: 'Sent',
            sentAt: '2026-12-13T10:00:00.000Z',
            expiresAt: '2026-12-16T10:00:00.000Z',
          },
        ],
      });

    sendAssessmentInvites.mockResolvedValueOnce({
      working: true,
      sentCount: 1,
      invitation: {
        id: 'INV-1002',
        devInviteUrl: 'http://localhost:8080/a/A-1001?invite=fresh-tok',
      },
    });

    render(<AssessmentCandidatesPage />);

    const resendBtn = await screen.findByRole('button', { name: /resend invite/i });
    fireEvent.click(resendBtn);

    await waitFor(() => {
      expect(sendAssessmentInvites).toHaveBeenCalledWith('A-1001', {
        email: 'sam@example.com',
        name: 'Sam Lee',
        mode: 'Optional',
      });
    });

    expect(await screen.findByText(/invitation refreshed for sam@example.com/i)).toBeInTheDocument();
    expect(await screen.findByText('Sent')).toBeInTheDocument();
  });

  test('disables Invite Candidate button when assessment is Draft', async () => {
    getAssessmentById.mockResolvedValueOnce({
      assessment: { id: 'A-1001', assessmentCode: 'A-1001', title: 'Draft Test', status: 'Draft' },
    });
    fetchAssessmentSubmissions.mockResolvedValueOnce({ submissions: [] });
    fetchAssessmentInvitations.mockResolvedValueOnce({ invitations: [] });

    render(<AssessmentCandidatesPage />);

    expect(await screen.findByText(/Draft — Publish to Invite/i)).toBeInTheDocument();
    const inviteBtn = screen.getByRole('button', { name: /invite candidate/i });
    expect(inviteBtn).toBeDisabled();
  });

  test('submits inline quick invite form on Active assessment and refreshes list', async () => {
    getAssessmentById.mockResolvedValueOnce({
      assessment: { id: 'A-1001', assessmentCode: 'A-1001', title: 'React Test', status: 'Active' },
    });
    fetchAssessmentSubmissions.mockResolvedValueOnce({ submissions: [] });
    fetchAssessmentInvitations
      .mockResolvedValueOnce({ invitations: [] })
      .mockResolvedValueOnce({
        invitations: [
          {
            id: 'INV-1009',
            candidateEmail: 'new.hire@example.com',
            candidateName: 'New Hire',
            inviteMode: 'Mandatory',
            status: 'Sent',
            sentAt: '2026-12-13T10:00:00.000Z',
            expiresAt: '2026-12-16T10:00:00.000Z',
          },
        ],
      });

    sendAssessmentInvites.mockResolvedValueOnce({
      working: true,
      sentCount: 1,
      invitation: { id: 'INV-1009' },
    });

    render(<AssessmentCandidatesPage />);

    const openFormBtn = screen.getByRole('button', { name: /invite candidate/i });
    await waitFor(() => expect(openFormBtn).toBeEnabled());
    fireEvent.click(openFormBtn);

    fireEvent.change(screen.getByPlaceholderText('candidate@example.com'), {
      target: { value: 'new.hire@example.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('Alex Rivera'), {
      target: { value: 'New Hire' },
    });
    fireEvent.change(screen.getByLabelText(/mode/i), {
      target: { value: 'Mandatory' },
    });

    fireEvent.click(screen.getByRole('button', { name: /^send invite$/i }));

    await waitFor(() => {
      expect(sendAssessmentInvites).toHaveBeenCalledWith('A-1001', {
        email: 'new.hire@example.com',
        name: 'New Hire',
        mode: 'Mandatory',
      });
    });

    expect(await screen.findByText('new.hire@example.com')).toBeInTheDocument();
  });
});
