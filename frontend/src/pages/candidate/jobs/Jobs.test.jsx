import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fetchPublishedVacancies, getPublishedVacancyById } from '../../../api/vacancyApi';
import { submitApplication } from '../../../api/applicationApi';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import JobSearch from './JobSearch';
import JobDetail from './JobDetail';
import ApplicationConfirmation from './ApplicationConfirmation';

jest.mock('../../../api/vacancyApi', () => ({
  fetchPublishedVacancies: jest.fn(),
  getPublishedVacancyById: jest.fn(),
}));
jest.mock('../../../api/applicationApi', () => ({ submitApplication: jest.fn() }));
jest.mock('../CandidateDashboard/CandidateDashboard', () => ({
  CandidatePageContext: require('react').createContext(),
}));

const job = {
  id: 'VAC-123', title: 'Platform Engineer', company: 'Acme', location: 'Colombo',
  skills: ['React'], description: 'Build the platform', responsibilities: ['Write code'],
  requirements: ['Experience with React'], jobType: 'full-time', experienceLevel: 'junior',
};
const setPageLabel = jest.fn();
const application = {
  id: 8, vacancyId: job.id, title: job.title, company: job.company,
  location: job.location, status: 'applied', appliedAt: '2026-12-01T10:00:00Z',
};

function renderJobs(path = '/candidate/jobs') {
  return render(
    <CandidatePageContext.Provider value={{ setPageLabel }}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/candidate/jobs" element={<JobSearch />} />
          {/* Match the app's parameter name so navigation exercises the real lookup. */}
          <Route path="/candidate/jobs/:jobId" element={<JobDetail />} />
          <Route path="/candidate/application-confirmation" element={<ApplicationConfirmation />} />
        </Routes>
      </MemoryRouter>
    </CandidatePageContext.Provider>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
});

test('loads published jobs, requests filters, and opens the selected job details', async () => {
  fetchPublishedVacancies.mockResolvedValue({ vacancies: [job], totalPages: 1 });
  getPublishedVacancyById.mockResolvedValue({ vacancy: job });
  renderJobs();

  expect(await screen.findByText('Platform Engineer')).toBeInTheDocument();
  expect(screen.getByText('Acme')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Job type'), { target: { value: 'full-time' } });
  await waitFor(() => expect(fetchPublishedVacancies).toHaveBeenLastCalledWith(
    expect.objectContaining({ jobType: 'full-time', page: 1 })
  ));
  fireEvent.click(await screen.findByRole('button', { name: /view details/i }));
  expect(await screen.findByText('Build the platform')).toBeInTheDocument();
  expect(getPublishedVacancyById).toHaveBeenCalledWith('VAC-123');
  expect(screen.getByText('Experience with React')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Apply' })).toBeInTheDocument();
});

test('shows ten clearly labeled sample recommendations separately from live jobs', async () => {
  fetchPublishedVacancies.mockResolvedValue({ vacancies: [job], totalPages: 1 });
  renderJobs();

  expect(await screen.findByText('Platform Engineer')).toBeInTheDocument();
  const recommendations = screen.getByRole('complementary', { name: 'Top Jobs For You' });
  expect(within(recommendations).getByText(/sample recommendations and scores only/i)).toBeInTheDocument();
  expect(within(recommendations).getAllByRole('listitem')).toHaveLength(10);
  expect(within(recommendations).queryByRole('link')).not.toBeInTheDocument();
});

test('applies from the job detail page and shows the selected job in confirmation', async () => {
  fetchPublishedVacancies.mockResolvedValue({ vacancies: [job], totalPages: 1 });
  getPublishedVacancyById.mockResolvedValue({ vacancy: job });
  submitApplication.mockResolvedValue({ application });
  renderJobs('/candidate/jobs/VAC-123');

  fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));

  expect(await screen.findByText('Application Received!')).toBeInTheDocument();
  expect(screen.getByText('Platform Engineer')).toBeInTheDocument();
  expect(screen.getByText('Acme')).toBeInTheDocument();
  expect(screen.getByText('8')).toBeInTheDocument();
  expect(submitApplication).toHaveBeenCalledWith('VAC-123');
});

test('shows submission errors without confirming an application', async () => {
  getPublishedVacancyById.mockResolvedValue({ vacancy: job });
  submitApplication.mockRejectedValue({ response: { status: 409, data: { message: 'You have already applied for this job.' } } });
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  renderJobs('/candidate/jobs/VAC-123');

  fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('already applied');
  expect(screen.queryByText('Application Received!')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
  log.mockRestore();
});

test('prevents repeated clicks while submission is pending', async () => {
  getPublishedVacancyById.mockResolvedValue({ vacancy: job });
  submitApplication.mockReturnValue(new Promise(() => {}));
  renderJobs('/candidate/jobs/VAC-123');
  fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));
  expect(screen.getByRole('button', { name: 'Applying...' })).toBeDisabled();
  expect(screen.getByText('Applying records your interest. A CV is not attached.')).toBeInTheDocument();
  expect(submitApplication).toHaveBeenCalledTimes(1);
});

test('does not show a success confirmation without a submitted application', () => {
  renderJobs('/candidate/application-confirmation');
  expect(screen.getByText('Application confirmation is unavailable.')).toBeInTheDocument();
  expect(screen.queryByText('Application Received!')).not.toBeInTheDocument();
});

test('loads more pages and handles failures without showing mock jobs', async () => {
  // A failed later page must leave already-loaded results available for retry.
  fetchPublishedVacancies
    .mockResolvedValueOnce({ vacancies: [job], totalPages: 2 })
    .mockRejectedValueOnce(new Error('Network error'))
    .mockResolvedValueOnce({ vacancies: [{ ...job, id: 'VAC-124', title: 'Designer' }], totalPages: 2 });
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  renderJobs();

  fireEvent.click(await screen.findByRole('button', { name: /load more/i }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load jobs');
  expect(screen.getByText('Platform Engineer')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Designer')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /load more/i })).not.toBeInTheDocument();
  log.mockRestore();
});

test('shows unavailable for a closed or missing job', async () => {
  getPublishedVacancyById.mockRejectedValue({ response: { status: 404 } });
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  renderJobs('/candidate/jobs/VAC-123');
  expect(await screen.findByRole('alert')).toHaveTextContent('This job is no longer available.');
  expect(screen.queryByText('Senior AI Product Designer')).not.toBeInTheDocument();
  log.mockRestore();
});
