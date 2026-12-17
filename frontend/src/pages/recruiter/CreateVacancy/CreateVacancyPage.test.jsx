import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import CreateVacancyPage from './CreateVacancyPage';
import { createVacancy } from '../../../api/vacancyApi';

const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
  useLocation: () => ({ state: null, search: '' }),
  useParams: () => ({}),
  useSearchParams: () => [new URLSearchParams()],
}));

jest.mock('../../../components/common/RecruiterSidebar', () => function MockSidebar() {
  return <div data-testid="recruiter-sidebar" />;
});

jest.mock('../../../components/TopBar/TopBar', () => function MockTopBar() {
  return <div data-testid="topbar" />;
});

jest.mock('../../../api/vacancyApi', () => ({
  createVacancy: jest.fn(),
  updateVacancy: jest.fn(),
  getVacancyById: jest.fn(),
}));

jest.mock('lucide-react', () => new Proxy({}, {
  get: (_, prop) => function MockIcon(props) {
    return <span data-testid={`icon-${String(prop)}`} {...props} />;
  },
}));

describe('CreateVacancyPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('populates skill input from quick-add chips, prevents case-insensitive duplicates, and removes skills', () => {
    render(<CreateVacancyPage />);

    const reactChip = screen.getByRole('button', { name: 'React.js' });
    fireEvent.click(reactChip);

    const skillInput = screen.getByLabelText(/add skill requirement/i);
    expect(skillInput).toHaveValue('React.js');

    const typeSelect = screen.getByLabelText(/skill type/i);
    fireEvent.change(typeSelect, { target: { value: 'required' } });

    const weightSelect = screen.getByLabelText(/importance weight/i);
    fireEvent.change(weightSelect, { target: { value: '5' } });

    fireEvent.click(screen.getByRole('button', { name: /add skill/i }));

    expect(screen.getByText('Configured Skills (1)')).toBeInTheDocument();
    expect(screen.getByText('Weight: 5 / 5')).toBeInTheDocument();

    // Case-insensitive duplicate check
    fireEvent.change(skillInput, { target: { value: 'react.js' } });
    fireEvent.click(screen.getByRole('button', { name: /add skill/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/already in the skills list/i);
    expect(screen.getByText('Configured Skills (1)')).toBeInTheDocument();

    // Add a preferred skill
    fireEvent.change(skillInput, { target: { value: 'Docker' } });
    fireEvent.change(typeSelect, { target: { value: 'preferred' } });
    fireEvent.change(weightSelect, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: /add skill/i }));

    expect(screen.getByText('Configured Skills (2)')).toBeInTheDocument();
    const skillsTable = screen.getByRole('table');
    expect(within(skillsTable).getByText('Preferred')).toBeInTheDocument();
    expect(within(skillsTable).getByText('Weight: 2 / 5')).toBeInTheDocument();

    // Remove React.js
    fireEvent.click(screen.getByRole('button', { name: /remove react\.js/i }));
    expect(screen.getByText('Configured Skills (1)')).toBeInTheDocument();
  });

  it('validates criterion weights sum to 100% and disables submit when invalid', () => {
    render(<CreateVacancyPage />);

    const statusBadge = screen.getByRole('status');
    expect(statusBadge).toHaveTextContent('Total: 100%');
    expect(statusBadge).toHaveTextContent('✓ Valid');

    const submitBtn = screen.getByRole('button', { name: /create vacancy/i });
    expect(submitBtn).toBeEnabled();

    const skillWeightInput = screen.getByLabelText(/skill weight/i);
    fireEvent.change(skillWeightInput, { target: { value: '40' } });

    expect(statusBadge).toHaveTextContent('Total: 90%');
    expect(statusBadge).toHaveTextContent('✗ Must Equal 100%');
    expect(submitBtn).toBeDisabled();
  });

  it('shows inline validation errors when required fields are missing', () => {
    render(<CreateVacancyPage />);

    const submitBtn = screen.getByRole('button', { name: /create vacancy/i });
    fireEvent.click(submitBtn);
    expect(screen.getByRole('alert')).toHaveTextContent(/job title is required/i);

    fireEvent.change(screen.getByLabelText(/job title/i), {
      target: { value: 'Senior Backend Engineer' },
    });
    fireEvent.click(submitBtn);
    expect(screen.getByRole('alert')).toHaveTextContent(/job description is required/i);

    fireEvent.change(screen.getByLabelText(/job description/i), {
      target: { value: 'Build scalable APIs.' },
    });
    fireEvent.click(submitBtn);
    expect(screen.getByRole('alert')).toHaveTextContent(/at least one skill/i);
  });

  it('submits the structured payload to createVacancy and redirects on success', async () => {
    createVacancy.mockResolvedValueOnce({
      vacancy: { id: 'VAC-105', vacancyCode: 'VAC-105' },
    });

    render(<CreateVacancyPage />);

    fireEvent.change(screen.getByLabelText(/job title/i), {
      target: { value: 'Senior Full Stack Engineer' },
    });
    fireEvent.change(screen.getByLabelText(/job description/i), {
      target: { value: 'Build and maintain core services.' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'React.js' }));
    fireEvent.change(screen.getByLabelText(/importance weight/i), {
      target: { value: '5' },
    });
    fireEvent.click(screen.getByRole('button', { name: /add skill/i }));

    fireEvent.change(screen.getByLabelText(/minimum experience/i), {
      target: { value: '3' },
    });
    fireEvent.change(screen.getByLabelText(/required education level/i), {
      target: { value: 'Bachelor' },
    });
    fireEvent.change(screen.getByLabelText(/required education field/i), {
      target: { value: 'Computer Science' },
    });
    fireEvent.change(screen.getByLabelText(/project requirements/i), {
      target: { value: 'Microservices, REST APIs, Payment Gateway' },
    });
    fireEvent.change(screen.getByLabelText(/certification requirements/i), {
      target: { value: 'AWS Certified, CKA' },
    });

    fireEvent.click(screen.getByRole('button', { name: /create vacancy/i }));

    await waitFor(() => {
      expect(createVacancy).toHaveBeenCalledTimes(1);
    });

    const submittedPayload = createVacancy.mock.calls[0][0];
    expect(submittedPayload).toEqual(
      expect.objectContaining({
        title: 'Senior Full Stack Engineer',
        description: 'Build and maintain core services.',
        min_experience_years: 3,
        required_education_level: 'Bachelor',
        required_education_field: 'Computer Science',
        project_requirements: 'Microservices, REST APIs, Payment Gateway',
        certification_requirements: 'AWS Certified, CKA',
        skill_weight: 50,
        education_weight: 20,
        experience_weight: 20,
        project_weight: 10,
        skills: [
          { name: 'React.js', importance_weight: 5, is_required: true },
        ],
      })
    );

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/recruiter/vacancies/VAC-105');
    });
  }, 15000);

  it('displays backend error message via inline AlertCircle alert', async () => {
    createVacancy.mockRejectedValueOnce({
      response: { data: { message: 'Validation failed on server' } },
    });

    render(<CreateVacancyPage />);

    fireEvent.change(screen.getByLabelText(/job title/i), {
      target: { value: 'DevOps Engineer' },
    });
    fireEvent.change(screen.getByLabelText(/job description/i), {
      target: { value: 'Manage cloud infrastructure.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Docker' }));
    fireEvent.click(screen.getByRole('button', { name: /add skill/i }));

    fireEvent.click(screen.getByRole('button', { name: /create vacancy/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Validation failed on server');
    });
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
