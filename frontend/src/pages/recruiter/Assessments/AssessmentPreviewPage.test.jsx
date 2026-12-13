import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AssessmentPreviewPage from './AssessmentPreviewPage';
import {
  getAssessmentById,
  sendAssessmentInvites,
  updateAssessment,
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
  sendAssessmentInvites: jest.fn(),
  updateAssessment: jest.fn(),
}));

describe('AssessmentPreviewPage — Email Invitations', () => {
  beforeEach(() => {
    mockAssessmentId = 'A-1001';
    jest.clearAllMocks();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: jest.fn().mockResolvedValue(undefined) },
    });
  });

  test('renders real portal link (no intellihire.test) and sends single invite with devInviteUrl', async () => {
    getAssessmentById
      .mockResolvedValueOnce({
        assessment: {
          id: 'A-1001',
          assessmentCode: 'A-1001',
          title: 'React Senior Assessment',
          status: 'Active',
          duration: 60,
          passingScore: 70,
          invited: 0,
          questions: [],
        },
      })
      .mockResolvedValueOnce({
        assessment: {
          id: 'A-1001',
          assessmentCode: 'A-1001',
          title: 'React Senior Assessment',
          status: 'Active',
          duration: 60,
          passingScore: 70,
          invited: 1,
          questions: [],
        },
      });

    sendAssessmentInvites.mockResolvedValueOnce({
      working: true,
      sentCount: 1,
      failedCount: 0,
      invitation: {
        id: 'INV-1001',
        devInviteUrl: 'http://localhost:8080/a/A-1001?invite=tok-xyz',
      },
    });

    render(<AssessmentPreviewPage />);

    await waitFor(() => {
      expect(screen.getByText('React Senior Assessment')).toBeInTheDocument();
    });

    expect(screen.queryByText(/intellihire\.test/i)).not.toBeInTheDocument();
    expect(screen.getByText(/\/a\/A-1001$/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Mandatory' }));
    fireEvent.change(screen.getByLabelText(/candidate email\(s\)/i), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/candidate name/i), {
      target: { value: 'Alex Rivera' },
    });
    fireEvent.change(screen.getByLabelText(/link expiration/i), {
      target: { value: '48' },
    });

    fireEvent.click(screen.getByRole('button', { name: /send mandatory invite/i }));

    await waitFor(() => {
      expect(sendAssessmentInvites).toHaveBeenCalledWith('A-1001', {
        email: 'alex@example.com',
        name: 'Alex Rivera',
        mode: 'Mandatory',
        expiresInHours: 48,
      });
    });

    expect(await screen.findByText(/tokenized link copied/i)).toBeInTheDocument();
    expect(screen.getByText(/\/a\/A-1001\?invite=tok-xyz/)).toBeInTheDocument();
    expect(screen.getByText('1 assigned')).toBeInTheDocument();
  });

  test('blocks inviting on Draft assessments and allows inline Publish', async () => {
    getAssessmentById.mockResolvedValueOnce({
      assessment: {
        id: 'A-1002',
        assessmentCode: 'A-1002',
        title: 'Backend Draft Assessment',
        status: 'Draft',
        questions: [],
      },
    });
    updateAssessment.mockResolvedValueOnce({
      assessment: {
        id: 'A-1002',
        assessmentCode: 'A-1002',
        title: 'Backend Draft Assessment',
        status: 'Active',
        questions: [],
      },
    });

    render(<AssessmentPreviewPage />);

    await waitFor(() => {
      expect(screen.getByText(/in Draft status/i)).toBeInTheDocument();
    });

    const sendBtn = screen.getByRole('button', { name: /send optional invite/i });
    expect(sendBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /publish assessment/i }));

    await waitFor(() => {
      expect(updateAssessment).toHaveBeenCalledWith('A-1001', { status: 'Active' });
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /send optional invite/i })).toBeEnabled();
    });
  });

  test('displays 409 conflict error when candidate already completed assessment', async () => {
    getAssessmentById.mockResolvedValueOnce({
      assessment: {
        id: 'A-1001',
        assessmentCode: 'A-1001',
        title: 'React Senior Assessment',
        status: 'Active',
        questions: [],
      },
    });

    sendAssessmentInvites.mockRejectedValueOnce({
      response: {
        status: 409,
        data: {
          message: 'Cannot resend invitation because the candidate has already completed this assessment.',
        },
      },
    });

    render(<AssessmentPreviewPage />);

    await waitFor(() => {
      expect(screen.getByLabelText(/candidate email\(s\)/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/candidate email\(s\)/i), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send optional invite/i }));

    expect(
      await screen.findByText(/already completed this assessment/i)
    ).toBeInTheDocument();
  });
});
