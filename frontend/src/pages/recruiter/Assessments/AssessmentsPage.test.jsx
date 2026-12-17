import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import AssessmentsPage from './AssessmentsPage';
import { fetchQuestions } from '../../../api/questionApi';
import { fetchAssessments } from '../../../api/assessmentApi';

const mockNavigate = jest.fn();
let mockLocationState = null;

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
  useLocation: () => ({ pathname: '/recruiter/assessments', state: mockLocationState }),
}));

jest.mock('../../../components/common/RecruiterSidebar', () => () => <div data-testid="recruiter-sidebar" />);
jest.mock('../../../components/TopBar/TopBar', () => () => <div data-testid="top-bar" />);

jest.mock('../../../api/questionApi', () => ({
  fetchQuestions: jest.fn(),
  deleteQuestion: jest.fn(),
  createQuestion: jest.fn(),
}));

jest.mock('../../../api/assessmentApi', () => ({
  fetchAssessments: jest.fn(),
  deleteAssessment: jest.fn(),
  createAssessment: jest.fn(),
  fetchAssessmentSubmissions: jest.fn(),
  evaluateSubmission: jest.fn(),
  sendAssessmentInvites: jest.fn(),
  updateAssessment: jest.fn(),
}));

describe('AssessmentsPage — Assessment Wizard Step 1 Validation & Notice', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLocationState = null;
    fetchQuestions.mockResolvedValue({ questions: [] });
    fetchAssessments.mockResolvedValue({ assessments: [] });
  });

  test('blocks moving to Step 2 when required Basic Information fields are empty or invalid', async () => {
    render(<AssessmentsPage defaultTab="assessments" />);
    await screen.findByText(/no assessments found/i);

    fireEvent.click(screen.getByRole('button', { name: /create new assessment/i }));

    expect(screen.getByText(/assessment wizard · step 1 of 3/i)).toBeInTheDocument();

    // Clear Time Limit and Passing Threshold as well
    const timeLimitInput = screen.getByLabelText(/time limit \(minutes\)/i);
    const passingInput = screen.getByLabelText(/passing threshold \(%\)/i);
    fireEvent.change(timeLimitInput, { target: { value: '' } });
    fireEvent.change(passingInput, { target: { value: '' } });

    fireEvent.click(screen.getByRole('button', { name: /next step/i }));

    // Still on Step 1
    expect(screen.getByText(/assessment wizard · step 1 of 3/i)).toBeInTheDocument();
    expect(screen.queryByText('Question Selection')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/please fill in all required fields before proceeding to step 2/i);
    expect(screen.getByText('Please select a target job vacancy.')).toBeInTheDocument();
    expect(screen.getByText('Please enter an assessment title.')).toBeInTheDocument();
    expect(screen.getByText('Time limit must be between 10 and 300 minutes.')).toBeInTheDocument();
    expect(screen.getByText('Passing threshold must be between 1% and 100%.')).toBeInTheDocument();
  });

  test('blocks Step 2 when Other vacancy is chosen without custom vacancy name, then proceeds once filled', async () => {
    render(<AssessmentsPage defaultTab="assessments" />);
    await screen.findByText(/no assessments found/i);

    fireEvent.click(screen.getByRole('button', { name: /create new assessment/i }));

    const vacancySelect = screen.getByLabelText(/target job vacancy/i);
    fireEvent.change(vacancySelect, { target: { value: 'Other' } });
    fireEvent.change(screen.getByLabelText(/assessment title/i), {
      target: { value: 'Lead Mobile Assessment' },
    });

    fireEvent.click(screen.getByRole('button', { name: /next step/i }));
    expect(screen.getByText(/assessment wizard · step 1 of 3/i)).toBeInTheDocument();
    expect(screen.getByText('Please enter a custom vacancy or role name.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/custom vacancy \/ role name/i), {
      target: { value: 'Lead Mobile Developer' },
    });

    fireEvent.click(screen.getByRole('button', { name: /next step/i }));
    expect(screen.getByText(/assessment wizard · step 2 of 3/i)).toBeInTheDocument();
    expect(screen.getByText('Question Selection')).toBeInTheDocument();
  });

  test('displays confirmation notice passed via navigation state on Question Bank tab', async () => {
    mockLocationState = {
      tab: 'question-bank',
      notice: 'Question added to Question Bank successfully.',
    };

    render(<AssessmentsPage defaultTab="question-bank" />);

    expect(await screen.findByText('Question added to Question Bank successfully.')).toBeInTheDocument();
  });
});
