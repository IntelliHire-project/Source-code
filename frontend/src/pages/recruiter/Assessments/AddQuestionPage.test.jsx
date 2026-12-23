import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AddQuestionPage from './AddQuestionPage';
import {
  createQuestion,
  updateQuestion,
  getQuestionById,
  fetchQuestions,
} from '../../../api/questionApi';

const mockNavigate = jest.fn();
let mockLocationState = null;
let mockParams = {};

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
  useLocation: () => ({ state: mockLocationState }),
  useParams: () => mockParams,
}));

jest.mock('../../../components/common/RecruiterSidebar', () => () => <div data-testid="recruiter-sidebar" />);
jest.mock('../../../components/TopBar/TopBar', () => () => <div data-testid="top-bar" />);

jest.mock('../../../api/questionApi', () => ({
  createQuestion: jest.fn(),
  updateQuestion: jest.fn(),
  getQuestionById: jest.fn(),
  fetchQuestions: jest.fn(),
}));

const fillRequiredQuestionFields = () => {
  const [roleSelect] = screen.getAllByRole('combobox');
  fireEvent.change(roleSelect, { target: { value: 'Software Engineer' } });

  const skillInput = screen.getByPlaceholderText(/type a skill and press enter/i);
  fireEvent.change(skillInput, { target: { value: 'Kubernetes' } });
  fireEvent.keyDown(skillInput, { key: 'Enter' });

  const body = screen.getByPlaceholderText(/which of the following is not a javascript primitive type/i);
  fireEvent.change(body, { target: { value: 'Explain Kubernetes pod scheduling.' } });

  fireEvent.change(screen.getByPlaceholderText(/enter option a/i), { target: { value: 'kube-scheduler' } });
  fireEvent.change(screen.getByPlaceholderText(/enter option b/i), { target: { value: 'kube-proxy' } });
};

describe('AddQuestionPage — Question Category (Choose or Type)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLocationState = null;
    mockParams = {};
    fetchQuestions.mockResolvedValue({ questions: [] });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('renders preset categories, existing custom categories from question bank, and Other option', async () => {
    fetchQuestions.mockResolvedValueOnce({
      questions: [
        { id: 'Q-101', category: 'Cloud & DevOps' },
        { id: 'Q-102', category: 'Frontend Core' },
        { id: 'Q-103', category: 'Cybersecurity' },
      ],
    });

    render(<AddQuestionPage />);

    const categorySelect = screen.getByLabelText(/question category/i);
    expect(await screen.findByRole('option', { name: 'Cloud & DevOps' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Cybersecurity' })).toBeInTheDocument();

    expect(screen.getByRole('option', { name: 'Frontend Core' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Other (Custom category...)' })).toBeInTheDocument();
    expect(categorySelect.value).toBe('Frontend Core');
  });

  test('validates empty custom category and saves typed custom category when Other is chosen', async () => {
    jest.useFakeTimers();
    createQuestion.mockResolvedValueOnce({ question: { id: 'Q-200', category: 'Cloud & DevOps' } });

    render(<AddQuestionPage />);

    const categorySelect = screen.getByLabelText(/question category/i);
    fireEvent.change(categorySelect, { target: { value: 'Other' } });

    const customInput = screen.getByLabelText('Custom Question Category');
    expect(customInput).toBeInTheDocument();

    fillRequiredQuestionFields();

    // Submit with empty custom category -> validation error blocks API call
    fireEvent.click(screen.getByRole('button', { name: /save question/i }));
    expect(screen.getByText('Please enter a custom category.')).toBeInTheDocument();
    expect(createQuestion).not.toHaveBeenCalled();

    // Type custom category and save
    fireEvent.change(customInput, { target: { value: '  Cloud & DevOps  ' } });
    fireEvent.click(screen.getByRole('button', { name: /save question/i }));

    expect(await screen.findByText('Question Added Successfully')).toBeInTheDocument();
    expect(screen.getByText(/question added to question bank successfully\. redirecting to question bank/i)).toBeInTheDocument();
    expect(createQuestion).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'Cloud & DevOps',
        section: 'Section 2: Technical Concepts',
      })
    );

    act(() => {
      jest.advanceTimersByTime(1400);
    });
    expect(mockNavigate).toHaveBeenCalledWith('/recruiter/assessments', {
      state: {
        tab: 'question-bank',
        notice: 'Question added to Question Bank successfully.',
      },
    });
  });

  test('promotes newly typed custom category into dropdown choices on Save & Add Another', async () => {
    jest.useFakeTimers();
    createQuestion.mockResolvedValueOnce({ question: { id: 'Q-201', category: 'Data Engineering' } });

    render(<AddQuestionPage />);

    fireEvent.change(screen.getByLabelText(/question category/i), { target: { value: 'Other' } });
    fireEvent.change(screen.getByLabelText('Custom Question Category'), {
      target: { value: 'Data Engineering' },
    });
    fillRequiredQuestionFields();

    fireEvent.click(screen.getByRole('button', { name: /save & add another/i }));

    expect(await screen.findByText('Question Added Successfully')).toBeInTheDocument();
    expect(screen.getByText(/you can add another question below/i)).toBeInTheDocument();
    expect(createQuestion).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'Data Engineering' })
    );

    const categorySelect = screen.getByLabelText(/question category/i);
    expect(screen.getByRole('option', { name: 'Data Engineering' })).toBeInTheDocument();
    expect(categorySelect.value).toBe('Data Engineering');
    expect(screen.queryByLabelText('Custom Question Category')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /dismiss confirmation message/i }));
    expect(screen.queryByText('Question Added Successfully')).not.toBeInTheDocument();
  });

  test('preserves and updates a custom category in Edit mode', async () => {
    mockParams = { questionId: 'Q-305' };
    getQuestionById.mockResolvedValueOnce({
      question: {
        id: 'Q-305',
        role: 'Software Engineer',
        category: 'Blockchain & Web3',
        skills: ['Solidity'],
        difficulty: 'Hard',
        points: 15,
        type: 'Multiple Choice',
        prompt: 'What is a smart contract?',
        options: ['On-chain code', 'SQL table'],
        correctIndex: 0,
      },
    });
    updateQuestion.mockResolvedValueOnce({ question: { id: 'Q-305', category: 'Smart Contracts' } });

    render(<AddQuestionPage />);

    const categorySelect = screen.getByLabelText(/question category/i);
    await waitFor(() => {
      expect(categorySelect.value).toBe('Blockchain & Web3');
    });

    fireEvent.change(categorySelect, { target: { value: 'Other' } });
    fireEvent.change(screen.getByLabelText('Custom Question Category'), {
      target: { value: 'Smart Contracts' },
    });

    fireEvent.click(screen.getByRole('button', { name: /update question/i }));

    expect(await screen.findByText('Question Updated')).toBeInTheDocument();
    expect(screen.getByText(/question updated successfully\. redirecting to question bank/i)).toBeInTheDocument();
    expect(updateQuestion).toHaveBeenCalledWith(
      'Q-305',
      expect.objectContaining({ category: 'Smart Contracts' })
    );
  });
});
