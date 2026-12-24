import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AssessmentsPage from './AssessmentsPage';
import { fetchQuestions, createQuestion } from '../../../api/questionApi';
import { fetchAssessments, fetchAssessmentSubmissions } from '../../../api/assessmentApi';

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

  test('opens Import CSV/Excel modal, previews parsed CSV rows, and creates questions in Question Bank', async () => {
    fetchQuestions.mockResolvedValue({
      questions: [
        {
          id: 'Q-1001',
          questionCode: 'Q-1001',
          title: 'Existing Question',
          prompt: 'Existing prompt',
          type: 'Short Answer',
          difficulty: 'Easy',
          points: 10,
          evalMode: 'Manual',
          section: 'Section 2: Technical Concepts',
          skills: [],
        },
      ],
    });
    createQuestion
      .mockResolvedValueOnce({
        question: {
          id: 'Q-1002',
          questionCode: 'Q-1002',
          title: 'What is JSX?',
          prompt: 'What is JSX?',
          type: 'Multiple Choice',
          difficulty: 'Easy',
          points: 10,
          evalMode: 'Automatic',
          section: 'Section 2: Technical Concepts',
          skills: ['React'],
          options: ['Syntax extension', 'Database'],
          correctIndex: 0,
        },
      })
      .mockResolvedValueOnce({
        question: {
          id: 'Q-1003',
          questionCode: 'Q-1003',
          title: 'Reverse Array',
          prompt: 'Write code to reverse an array in-place.',
          type: 'Coding',
          difficulty: 'Medium',
          points: 20,
          evalMode: 'Manual',
          section: 'Section 3: Coding & Problem Solving',
          skills: ['Algorithms'],
        },
      });

    render(<AssessmentsPage defaultTab="question-bank" />);
    await screen.findByText('Existing prompt');

    fireEvent.click(screen.getByRole('button', { name: /import csv\/excel/i }));
    expect(screen.getByRole('dialog', { name: /import questions from csv or excel/i })).toBeInTheDocument();

    const csvContent = [
      'Prompt,Type,Section,Job Role,Difficulty,Points,Skills,Option A,Option B,Correct Answer',
      'What is JSX?,MCQ,Section 2: Technical Concepts,Software Engineer,Easy,10,"React",Syntax extension,Database,A',
      'Write code to reverse an array in-place.,Coding,Section 3: Coding & Problem Solving,Software Engineer,Medium,20,"Algorithms",,,',
      ',Short Answer,,,,,,,,',
    ].join('\n');

    const mockFile = {
      name: 'bank.csv',
      size: csvContent.length,
      text: async () => csvContent,
    };

    const fileInput = screen.getByTestId('question-import-file-input');
    fireEvent.change(fileInput, { target: { files: [mockFile] } });

    expect(await screen.findByText(/2 Ready to import/i)).toBeInTheDocument();
    expect(screen.getByText(/1 Need fixes/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /import 2 questions/i }));

    await waitFor(() => {
      expect(createQuestion).toHaveBeenCalledTimes(2);
    });

    expect(await screen.findByText('Imported 2 questions into Question Bank.')).toBeInTheDocument();
    expect(screen.getByText('What is JSX?')).toBeInTheDocument();
    expect(screen.getByText('Write code to reverse an array in-place.')).toBeInTheDocument();
  });

  test('exports visible assessments CSV from Assessments tab and candidate results CSV from Candidate Results tab', async () => {
    URL.createObjectURL = jest.fn(() => 'blob:test-export');
    URL.revokeObjectURL = jest.fn();
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    fetchAssessments.mockResolvedValue({
      assessments: [
        {
          id: 'A-1001',
          assessmentCode: 'A-1001',
          name: 'Senior Software Engineer — React Assessment',
          vacancy: 'Senior Software Engineer — React',
          duration: 90,
          passing: 70,
          totalQ: 5,
          invited: 1,
          status: 'Active',
        },
      ],
    });
    fetchAssessmentSubmissions.mockResolvedValue({
      submissions: [
        {
          id: 'SUB-101',
          candidateName: 'Demo Candidate',
          jobRole: 'React Developer',
          submittedAt: '2026-12-23T10:00:00.000Z',
          autoScore: 100,
          status: 'Needs Grading',
          finalScore: null,
          recommendation: 'Pending',
        },
      ],
    });

    render(<AssessmentsPage defaultTab="assessments" />);
    await screen.findByText('Senior Software Engineer — React Assessment');

    fireEvent.click(screen.getByRole('button', { name: /^export$/i }));
    expect(await screen.findByText('Exported 1 assessment to CSV.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /candidate results/i }));
    await screen.findByText('Demo Candidate');

    fireEvent.click(screen.getByRole('button', { name: /export results/i }));
    expect(await screen.findByText('Exported 1 candidate result to CSV.')).toBeInTheDocument();
    expect(clickSpy).toHaveBeenCalledTimes(2);
    clickSpy.mockRestore();
  });

  test('allows selecting specific candidates in Candidate Results tab and exporting only selected rows', async () => {
    const createObjectURL = jest.fn(() => 'blob:selected-export');
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = jest.fn();
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    fetchAssessments.mockResolvedValue({ assessments: [] });
    fetchAssessmentSubmissions.mockResolvedValue({
      submissions: [
        {
          id: 'SUB-101',
          candidateName: 'Hansi Upekka',
          jobRole: 'React Developer',
          submittedAt: '2026-12-23T10:00:00.000Z',
          autoScore: 100,
          status: 'Needs Grading',
          finalScore: null,
          recommendation: 'Pending',
        },
        {
          id: 'SUB-102',
          candidateName: 'Demo Candidate',
          jobRole: 'React Developer',
          submittedAt: '2026-12-03T10:00:00.000Z',
          autoScore: 100,
          status: 'Graded',
          finalScore: 81,
          recommendation: 'Shortlist',
        },
      ],
    });

    render(<AssessmentsPage defaultTab="assessments" />);
    fireEvent.click(screen.getByRole('tab', { name: /candidate results/i }));
    await screen.findByText('Hansi Upekka');

    // Select only the first candidate
    fireEvent.click(screen.getByRole('checkbox', { name: /select hansi upekka/i }));
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /export selected \(1\)/i }));
    expect(await screen.findByText('Exported 1 selected candidate result to CSV.')).toBeInTheDocument();
    expect(clickSpy).toHaveBeenCalledTimes(1);

    // Inspect Blob content to verify only Hansi was exported
    const exportedBlob = createObjectURL.mock.calls[0][0];
    const blobText = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read blob'));
      reader.readAsText(exportedBlob);
    });
    expect(blobText).toContain('Hansi Upekka');
    expect(blobText).not.toContain('Demo Candidate');

    // Clear selection and use Select All header checkbox
    fireEvent.click(screen.getByRole('button', { name: /clear selected candidates/i }));
    expect(screen.getByRole('button', { name: /export results/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: /select all candidates/i }));
    expect(screen.getByRole('button', { name: /export selected \(2\)/i })).toBeInTheDocument();

    clickSpy.mockRestore();
  });
});
