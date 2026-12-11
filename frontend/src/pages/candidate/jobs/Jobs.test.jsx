import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fetchPublishedVacancies, getPublishedVacancyById } from '../../../api/vacancyApi';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import JobSearch from './JobSearch';
import JobDetail from './JobDetail';

jest.mock('../../../api/vacancyApi', () => ({
  fetchPublishedVacancies: jest.fn(),
  getPublishedVacancyById: jest.fn(),
}));
jest.mock('../CandidateDashboard/CandidateDashboard', () => ({
  CandidatePageContext: require('react').createContext(),
}));

const job = {
  id: 'VAC-123', title: 'Platform Engineer', company: 'Acme', location: 'Colombo',
  skills: ['React'], description: 'Build the platform', responsibilities: ['Write code'],
  requirements: ['Experience with React'], jobType: 'full-time', experienceLevel: 'junior',
};
const setPageLabel = jest.fn();

function renderJobs(path = '/candidate/jobs') {
  return render(
    <CandidatePageContext.Provider value={{ setPageLabel }}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/candidate/jobs" element={<JobSearch />} />
          {/* Match the app's parameter name so navigation exercises the real lookup. */}
          <Route path="/candidate/jobs/:jobId" element={<JobDetail />} />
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
  fireEvent.change(screen.getByLabelText('Job type'), { target: { value: 'full-time' } });
  await waitFor(() => expect(fetchPublishedVacancies).toHaveBeenLastCalledWith(
    expect.objectContaining({ jobType: 'full-time', page: 1 })
  ));
  fireEvent.click(await screen.findByRole('button', { name: /view details/i }));
  expect(await screen.findByText('Build the platform')).toBeInTheDocument();
  expect(getPublishedVacancyById).toHaveBeenCalledWith('VAC-123');
  expect(screen.getByText('Experience with React')).toBeInTheDocument();
  expect(screen.getByText('Online applications are not available yet.')).toBeInTheDocument();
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
