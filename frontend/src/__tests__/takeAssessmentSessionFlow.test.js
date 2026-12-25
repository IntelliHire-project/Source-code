import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import TakeAssessmentPage from '../pages/candidate/Assessments/TakeAssessmentPage';
import {
  getAssessmentById,
  resolveAssessmentInvite,
  startAssessmentInvite,
  submitAssessment,
} from '../api/assessmentApi';
import {
  buildAssessmentDraftKey,
  loadAssessmentDraft,
  saveAssessmentDraft,
} from '../utils/assessmentInviteUtils';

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

const SAMPLE_LIVE_ASSESSMENT = {
  id: 5,
  assessmentCode: 'A-1001',
  title: 'Full Stack Assessment',
  jobRole: 'Full Stack Engineer',
  company: 'TechNova',
  duration: 40,
  passingScore: 70,
  questions: [
    {
      id: 'Q1',
      title: 'HTTP Status',
      type: 'mcq',
      points: 50,
      prompt: 'Which HTTP status code means Gone?',
      options: ['404', '410', '403', '409'],
    },
    {
      id: 'Q2',
      title: 'Caching Strategy',
      type: 'text',
      points: 50,
      prompt: 'Describe cache invalidation approaches.',
    },
  ],
};

const renderPage = (entry) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/a/:assessmentId" element={<TakeAssessmentPage />} />
        <Route path="/signin" element={<div>Sign In Page</div>} />
        <Route path="/candidate/my-assessments" element={<div>My Assessments</div>} />
        <Route path="/candidate/dashboard" element={<div>Dashboard</div>} />
      </Routes>
    </MemoryRouter>
  );

describe('Step 4.3 — Start Tracking, Draft Persistence & Invite Submission', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    mockUseAuth.mockReturnValue({
      user: { id: 42, email: 'alice@example.com', role: 'candidate' },
      loading: false,
      logout: jest.fn(),
    });
    resolveAssessmentInvite.mockResolvedValue({
      working: true,
      requiresAuth: false,
      isCompleted: false,
      invitation: {
        id: 'INV-1002',
        assessmentId: 5,
        assessmentCode: 'A-1001',
        candidateEmail: 'alice@example.com',
        status: 'Opened',
      },
    });
    getAssessmentById.mockResolvedValue({ assessment: SAMPLE_LIVE_ASSESSMENT });
    startAssessmentInvite.mockResolvedValue({
      working: true,
      invitation: { id: 'INV-1002', status: 'Started' },
    });
    submitAssessment.mockResolvedValue({
      working: true,
      submission: { status: 'Submitted', id: 'SUB-101' },
      invitation: { id: 'INV-1002', status: 'Completed' },
    });
  });

  test('calls startAssessmentInvite, saves answers to localStorage, passes inviteToken on submit, and clears draft', async () => {
    renderPage('/a/A-1001?invite=tok-active');

    const startBtn = await screen.findByRole('button', { name: /Start Assessment Session/i });
    fireEvent.click(startBtn);

    await waitFor(() => {
      expect(startAssessmentInvite).toHaveBeenCalledWith('tok-active');
    });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Start Assessment Session/i })).not.toBeInTheDocument();
    });

    // Answer Question 1 (MCQ)
    fireEvent.click(screen.getByText('410'));

    const draftKey = buildAssessmentDraftKey({ userId: 42, assessmentId: 'A-1001' });
    const savedAfterQ1 = loadAssessmentDraft(draftKey);
    expect(savedAfterQ1).toMatchObject({
      answers: { Q1: 1 },
      started: true,
    });

    // Navigate to Question 2 and enter text answer
    fireEvent.click(screen.getByRole('button', { name: /Next Question/i }));
    fireEvent.change(screen.getByPlaceholderText('Type your explanation here...'), {
      target: { value: 'Use TTL and event-based invalidation.' },
    });

    const savedAfterQ2 = loadAssessmentDraft(draftKey);
    expect(savedAfterQ2.answers).toEqual({
      Q1: 1,
      Q2: 'Use TTL and event-based invalidation.',
    });

    // Open Submit Modal and confirm submission
    fireEvent.click(screen.getByRole('button', { name: /Review & Finish/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm Final Submission/i }));

    await waitFor(() => {
      expect(submitAssessment).toHaveBeenCalledWith(
        'A-1001',
        expect.objectContaining({
          answers: {
            Q1: 1,
            Q2: 'Use TTL and event-based invalidation.',
          },
          inviteToken: 'tok-active',
        })
      );
    });

    expect(await screen.findByText('Assessment Submitted Successfully!')).toBeInTheDocument();
    expect(loadAssessmentDraft(draftKey)).toBeNull();
  });

  test('restores saved localStorage draft after reload and resumes with prior answers', async () => {
    const draftKey = buildAssessmentDraftKey({ userId: 42, assessmentId: 'A-1001' });
    saveAssessmentDraft(draftKey, {
      answers: { Q1: 1 },
      flaggedQuestions: { Q1: true },
      currentQIndex: 0,
      timeLeftSeconds: 1500,
      started: true,
    });

    renderPage('/a/A-1001?invite=tok-active');

    expect(await screen.findByText(/Saved progress restored \(1 answered/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Start Assessment Session/i }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Start Assessment Session/i })).not.toBeInTheDocument();
    });

    expect(screen.getByText('25:00')).toBeInTheDocument();
    expect(screen.getByText('1 Answered')).toBeInTheDocument();
    expect(screen.getByText('1 Flagged')).toBeInTheDocument();
  });

  test('surfaces 409 Conflict gate when startAssessmentInvite reports already completed', async () => {
    startAssessmentInvite.mockRejectedValueOnce({
      response: {
        status: 409,
        data: { message: 'You have already completed this assessment.' },
      },
    });

    renderPage('/a/A-1001?invite=tok-active');

    const startBtn = await screen.findByRole('button', { name: /Start Assessment Session/i });
    fireEvent.click(startBtn);

    expect(await screen.findByText('Assessment Already Completed')).toBeInTheDocument();
    expect(screen.getByText('You have already completed this assessment.')).toBeInTheDocument();
  });

  test('direct uninvited /a/A-1001 session skips startAssessmentInvite and omits inviteToken on submit', async () => {
    renderPage('/a/A-1001');

    const startBtn = await screen.findByRole('button', { name: /Start Assessment Session/i });
    fireEvent.click(startBtn);

    expect(startAssessmentInvite).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('410'));
    fireEvent.click(screen.getByRole('button', { name: /Submit Assessment/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm Final Submission/i }));

    await waitFor(() => {
      expect(submitAssessment).toHaveBeenCalledTimes(1);
    });

    const [submittedId, submittedPayload] = submitAssessment.mock.calls[0];
    expect(submittedId).toBe('A-1001');
    expect(submittedPayload.answers).toEqual({ Q1: 1 });
    expect(submittedPayload).not.toHaveProperty('inviteToken');
  });
});
