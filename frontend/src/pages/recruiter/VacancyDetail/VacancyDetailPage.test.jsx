import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import VacancyDetailPage from './VacancyDetailPage';
import {
  getVacancyById,
  fetchVacancyRankings,
  updateVacancyApplicationStatus,
} from '../../../api/vacancyApi';

const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
  useParams: () => ({ id: 'VAC-105' }),
}));

jest.mock('../../../components/common/RecruiterSidebar', () => function MockSidebar() {
  return <div data-testid="recruiter-sidebar" />;
});

jest.mock('../../../components/TopBar/TopBar', () => function MockTopBar() {
  return <div data-testid="topbar" />;
});

jest.mock('../../../components/common/DropdownMenu', () => function MockDropdown() {
  return <div data-testid="dropdown" />;
});

jest.mock('../InterviewAllocation/CandidateInterviewAllocation', () => function MockInterviewAlloc() {
  return <div data-testid="interview-alloc" />;
});

jest.mock('../../../api/vacancyApi', () => ({
  getVacancyById: jest.fn(),
  closeVacancy: jest.fn(),
  fetchVacancyRankings: jest.fn(),
  recalculateVacancyRankings: jest.fn(),
  updateVacancyApplicationStatus: jest.fn(),
}));

jest.mock('lucide-react', () => new Proxy({}, {
  get: (_, prop) => function MockIcon(props) {
    return <span data-testid={`icon-${String(prop)}`} {...props} />;
  },
}));

describe('VacancyDetailPage — Live Ranked Applicants', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('loads and displays real ranked applicants for an active vacancy and persists shortlist updates', async () => {
    getVacancyById.mockResolvedValueOnce({
      vacancy: {
        id: 'VAC-105',
        numericId: 105,
        title: 'Senior Full Stack Engineer',
        department: 'Engineering',
        location: 'Remote',
        status: 'published',
        dateCreated: '28 Dec 2026',
        description: 'Build scalable web apps.',
        requirements: ['React.js', 'Node.js'],
        min_experience_years: 3,
        required_education_level: 'Bachelor',
        required_education_field: 'Computer Science',
      },
    });

    const rankedPayload = {
      rankings: [
        {
          applicationId: 701,
          candidateId: 11,
          vacancyId: 105,
          dynamicRank: 1,
          candidateName: 'Nethmi Perera',
          candidateEmail: 'nethmi@example.com',
          headline: 'Full Stack Developer',
          cvUrl: 'https://cdn.example.com/nethmi.pdf',
          rawText: 'React.js Node.js BSc Computer Science 4 years experience',
          extractedData: {
            education: [{ title: 'BSc Computer Science', school: 'UCSC' }],
          },
          overallScore: 91.5,
          skillsScore: 95,
          educationScore: 100,
          experienceScore: 100,
          projectsScore: 50,
          matchedSkills: ['React.js', 'Node.js'],
          missingRequiredSkills: ['Docker'],
          missingPreferredSkills: [],
          scoreBreakdown: {
            experienceYears: { candidate: 4, required: 3 },
          },
          matchingExplanation: 'Skills: 95% | Education: 100%',
          status: 'applied',
          appliedAt: '2026-12-28T10:00:00.000Z',
        },
      ],
    };

    fetchVacancyRankings.mockResolvedValue(rankedPayload);
    updateVacancyApplicationStatus.mockResolvedValueOnce({
      application: { id: 701, status: 'shortlisted' },
    });

    render(<VacancyDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Senior Full Stack Engineer')).toBeInTheDocument();
    });

    const applicantsTab = screen.getByRole('tab', { name: /applicants/i });
    expect(applicantsTab).toHaveTextContent('1');
    fireEvent.click(applicantsTab);

    await waitFor(() => {
      expect(screen.getByText('Nethmi Perera')).toBeInTheDocument();
    });
    expect(screen.getByText('#1')).toBeInTheDocument();
    expect(screen.getByText('91.5%')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /view details/i }));

    expect(screen.getByRole('link', { name: /original cv/i })).toHaveAttribute(
      'href',
      'https://cdn.example.com/nethmi.pdf'
    );

    fireEvent.click(screen.getByRole('button', { name: /shortlist candidate/i }));

    await waitFor(() => {
      expect(updateVacancyApplicationStatus).toHaveBeenCalledWith('VAC-105', 701, 'shortlisted');
    });
  }, 15000);
});
