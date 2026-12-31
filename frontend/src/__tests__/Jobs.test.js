import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fetchPublishedVacancies, getPublishedVacancyById } from '../api/vacancyApi';
import { submitApplication } from '../api/applicationApi';
import { getActiveCVSkills, getCandidateCVs, uploadCandidateCV } from '../api/authApi';
import { CandidatePageContext } from '../pages/candidate/CandidateDashboard/CandidateDashboard';
import JobSearch from '../pages/candidate/jobs/JobSearch';
import JobDetail from '../pages/candidate/jobs/JobDetail';
import TargetSkills from '../pages/candidate/jobs/TargetSkills';
import ApplicationConfirmation from '../pages/candidate/jobs/ApplicationConfirmation';

jest.mock('../api/vacancyApi', () => ({
  fetchPublishedVacancies: jest.fn(),
  getPublishedVacancyById: jest.fn(),
}));
jest.mock('../api/applicationApi', () => ({ submitApplication: jest.fn() }));
jest.mock('../api/authApi', () => ({ getActiveCVSkills: jest.fn(), getCandidateCVs: jest.fn(), uploadCandidateCV: jest.fn() }));
jest.mock('../pages/candidate/CandidateDashboard/CandidateDashboard', () => ({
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
  // Supply an active and an alternative CV so tests exercise the real selection defaults.
  getCandidateCVs.mockResolvedValue({ cvs: [
    { id: 7, cv_name: 'Active.pdf', is_active: true },
    { id: 8, cv_name: 'Other.pdf', is_active: false },
  ] });
  getActiveCVSkills.mockResolvedValue({ activeCV: { id: 7, name: 'Active.pdf' }, skills: ['React'] });
});

test('loads published jobs, requests filters, and opens the selected job details', async () => {
  fetchPublishedVacancies.mockResolvedValue({ vacancies: [job], totalPages: 1 });
  getPublishedVacancyById.mockResolvedValue({ vacancy: job });
  renderJobs();

  expect(await screen.findByText('Platform Engineer')).toBeInTheDocument();
  expect(screen.getByText('Acme')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Compare with my CV' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy job description' })).not.toBeInTheDocument();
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

test('shows original target skill tags followed by a separate active CV comparison', async () => {
  // React matches case-insensitively, but C and C++ are not equivalent.
  getPublishedVacancyById.mockResolvedValue({ vacancy: { ...job, skills: [' React ', { name: 'C++' }, 'AWS'] } });
  getActiveCVSkills.mockResolvedValue({ activeCV: { id: 7, name: 'Active.pdf' }, skills: ['react', 'C'] });
  renderJobs('/candidate/jobs/VAC-123');
  const targets = await screen.findByRole('region', { name: 'TARGET SKILLS' });
  const panel = screen.getByRole('region', { name: 'CV SKILL COMPARISON' });
  expect(targets.nextElementSibling).toBe(panel);
  expect(within(targets).getByText('React')).toHaveClass('job-detail__skill-tag');
  expect(within(targets).getByText('C++')).toHaveClass('job-detail__skill-tag');
  expect(within(targets).queryByText('Found in CV')).not.toBeInTheDocument();
  expect(await within(panel).findByText(/Active.pdf/)).toBeInTheDocument();
  const rows = within(panel).getAllByRole('listitem');
  expect(rows[0]).toHaveTextContent('Found in CV');
  expect(rows[1]).toHaveTextContent('Not found in CV');
  expect(rows[2]).toHaveTextContent('Not found in CV');
  expect(within(panel).getByText(/does not mean you lack/)).toBeInTheDocument();
  expect(within(panel).getByRole('link', { name: 'Manage CVs' })).toHaveAttribute('href', '/candidate/cv-management');
  expect(screen.queryByRole('region', { name: 'Compare with your CV' })).not.toBeInTheDocument();
});

// Missing CVs and extraction errors must not be presented as missing skills.
test('shows no active CV without marking skills as missing', async () => {
  getPublishedVacancyById.mockResolvedValue({ vacancy: job });
  getActiveCVSkills.mockResolvedValue({ activeCV: null, skills: [] });
  renderJobs('/candidate/jobs/VAC-123');
  const panel = await screen.findByRole('region', { name: 'CV SKILL COMPARISON' });
  expect(await within(panel).findByText(/No active CV/)).toBeInTheDocument();
  expect(within(panel).getByRole('link', { name: 'CV Management' })).toHaveAttribute('href', '/candidate/cv-management');
  expect(within(panel).queryByText('Not found in CV')).not.toBeInTheDocument();
});

test('reports extraction errors without marking skills missing and allows retry', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    getPublishedVacancyById.mockResolvedValue({ vacancy: job });
    getActiveCVSkills.mockRejectedValueOnce({ response: { data: { message: 'Extraction unavailable.' } } })
      .mockResolvedValueOnce({ activeCV: { id: 7, name: 'Active.pdf' }, skills: ['React'] });
    renderJobs('/candidate/jobs/VAC-123');
    const panel = await screen.findByRole('region', { name: 'CV SKILL COMPARISON' });
    expect(await within(panel).findByRole('alert')).toHaveTextContent('Extraction unavailable.');
    expect(within(panel).queryByText('Not found in CV')).not.toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: 'Retry' }));
    expect(await within(panel).findByText('Found in CV')).toBeInTheDocument();
  } finally {
    log.mockRestore();
  }
});

test('does not extract CV skills when no target skills are provided', async () => {
  getPublishedVacancyById.mockResolvedValue({ vacancy: { ...job, skills: [] } });
  renderJobs('/candidate/jobs/VAC-123');
  expect(await screen.findByText('No target skills were provided for this job.')).toBeInTheDocument();
  expect(getActiveCVSkills).not.toHaveBeenCalled();
});

test.each([
  ['no skills list', { activeCV: { id: 7, name: 'Active.pdf' } }],
  ['non-text skills', { activeCV: { id: 7, name: 'Active.pdf' }, skills: [5] }],
  ['an incomplete active CV', { activeCV: { name: 'Active.pdf' }, skills: [] }],
])('shows an error for a skills response with %s', async (_, response) => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    getPublishedVacancyById.mockResolvedValue({ vacancy: job });
    getActiveCVSkills.mockResolvedValue(response);
    renderJobs('/candidate/jobs/VAC-123');
    const panel = await screen.findByRole('region', { name: 'CV SKILL COMPARISON' });
    expect(await within(panel).findByRole('alert')).toHaveTextContent('Could not check your CV skills.');
    expect(within(panel).queryByText(/Found in CV/i)).not.toBeInTheDocument();
  } finally {
    log.mockRestore();
  }
});

test('ignores a stale skills response after navigating to another job', async () => {
  // Complete the first request after the second job has already loaded.
  let finish;
  getActiveCVSkills.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce({ activeCV: { id: 8, name: 'New.pdf' }, skills: ['AWS'] });
  const { rerender } = render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><TargetSkills job={{ id: 'first', skills: ['React'] }} /></MemoryRouter>);
  rerender(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><TargetSkills job={{ id: 'second', skills: ['AWS'] }} /></MemoryRouter>);
  expect(await screen.findByText(/New.pdf/)).toBeInTheDocument();
  await act(async () => finish({ activeCV: { id: 7, name: 'Old.pdf' }, skills: ['React'] }));
  expect(screen.queryByText(/Old.pdf/)).not.toBeInTheDocument();
  expect(screen.getByText('Found in CV')).toBeInTheDocument();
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
  expect(submitApplication).not.toHaveBeenCalled();
  expect(await screen.findByRole('radio', { name: /Active.pdf/i })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Submit application' }));

  expect(await screen.findByText('Application Received!')).toBeInTheDocument();
  expect(screen.getByText('Platform Engineer')).toBeInTheDocument();
  expect(screen.getByText('Acme')).toBeInTheDocument();
  expect(screen.getByText('8')).toBeInTheDocument();
  expect(submitApplication).toHaveBeenCalledWith('VAC-123', 7);
});

// Choosing an alternative CV sends its ID with the application.
test('allows another CV to be selected for this application', async () => {
  getPublishedVacancyById.mockResolvedValue({ vacancy: job });
  submitApplication.mockResolvedValue({ application });
  renderJobs('/candidate/jobs/VAC-123');
  fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));
  fireEvent.click(await screen.findByRole('radio', { name: 'Other.pdf' }));
  fireEvent.click(screen.getByRole('button', { name: 'Submit application' }));
  await waitFor(() => expect(submitApplication).toHaveBeenCalledWith('VAC-123', 8));
});

// Without a CV, the candidate can upload one but cannot submit yet.
test('requires a CV before applying', async () => {
  getPublishedVacancyById.mockResolvedValue({ vacancy: job });
  getCandidateCVs.mockResolvedValue({ cvs: [] });
  renderJobs('/candidate/jobs/VAC-123');
  fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));
  expect(await screen.findByText('Upload a CV to continue.')).toBeInTheDocument();
  expect(screen.getByLabelText('Upload a new CV')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Submit application' })).toBeDisabled();
});

test('uploads a new CV without changing the active CV and selects it for this application', async () => {
  getPublishedVacancyById.mockResolvedValue({ vacancy: job });
  uploadCandidateCV.mockResolvedValue({ cv: { id: 9, cv_name: 'New.pdf', is_active: false } });
  submitApplication.mockResolvedValue({ application });
  renderJobs('/candidate/jobs/VAC-123');
  fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));
  const file = new File(['PDF'], 'New.pdf', { type: 'application/pdf' });
  fireEvent.change(await screen.findByLabelText('Upload a new CV'), { target: { files: [file] } });
  expect(await screen.findByRole('radio', { name: 'New.pdf' })).toBeChecked();
  expect(uploadCandidateCV).toHaveBeenCalledWith(file, false);
  fireEvent.click(screen.getByRole('button', { name: 'Submit application' }));
  await waitFor(() => expect(submitApplication).toHaveBeenCalledWith('VAC-123', 9));
});

test('rejects invalid CV uploads without submitting', async () => {
  getPublishedVacancyById.mockResolvedValue({ vacancy: job });
  renderJobs('/candidate/jobs/VAC-123');
  fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));
  const file = new File(['invalid'], 'resume.txt', { type: 'text/plain' });
  fireEvent.change(await screen.findByLabelText('Upload a new CV'), { target: { files: [file] } });
  expect(screen.getByRole('alert')).toHaveTextContent('Only PDF files are allowed.');
  expect(uploadCandidateCV).not.toHaveBeenCalled();
  expect(submitApplication).not.toHaveBeenCalled();
});

test('reports CV upload failures without submitting an application', async () => {
  getPublishedVacancyById.mockResolvedValue({ vacancy: job });
  uploadCandidateCV.mockRejectedValue({ response: { data: { message: 'Upload failed.' } } });
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  renderJobs('/candidate/jobs/VAC-123');
  fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));
  const file = new File(['PDF'], 'New.pdf', { type: 'application/pdf' });
  fireEvent.change(await screen.findByLabelText('Upload a new CV'), { target: { files: [file] } });
  expect(await screen.findByRole('alert')).toHaveTextContent('Upload failed.');
  expect(submitApplication).not.toHaveBeenCalled();
  expect(screen.getByRole('radio', { name: /Active.pdf/i })).toBeChecked();
  log.mockRestore();
});

test('prevents submission and closing while a CV upload is in progress', async () => {
  getPublishedVacancyById.mockResolvedValue({ vacancy: job });
  uploadCandidateCV.mockReturnValue(new Promise(() => {}));
  renderJobs('/candidate/jobs/VAC-123');
  fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));
  const file = new File(['PDF'], 'New.pdf', { type: 'application/pdf' });
  fireEvent.change(await screen.findByLabelText('Upload a new CV'), { target: { files: [file] } });
  expect(screen.getByText('Uploading CV...')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Submit application' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(submitApplication).not.toHaveBeenCalled();
});

test('can close the CV dialog without submitting', async () => {
  getPublishedVacancyById.mockResolvedValue({ vacancy: job });
  renderJobs('/candidate/jobs/VAC-123');
  const apply = await screen.findByRole('button', { name: 'Apply' });
  fireEvent.click(apply);
  expect(await screen.findByRole('dialog', { name: 'Choose your CV' })).toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(apply).toHaveFocus();
  expect(submitApplication).not.toHaveBeenCalled();
});

test('shows submission errors without confirming an application', async () => {
  getPublishedVacancyById.mockResolvedValue({ vacancy: job });
  submitApplication.mockRejectedValue({ response: { status: 409, data: { message: 'You have already applied for this job.' } } });
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  renderJobs('/candidate/jobs/VAC-123');

  fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));
  await screen.findByRole('radio', { name: /Active.pdf/i });
  fireEvent.click(screen.getByRole('button', { name: 'Submit application' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('already applied');
  expect(screen.queryByText('Application Received!')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Submit application' })).toBeEnabled();
  log.mockRestore();
});

test('prevents repeated clicks while submission is pending', async () => {
  getPublishedVacancyById.mockResolvedValue({ vacancy: job });
  submitApplication.mockReturnValue(new Promise(() => {}));
  renderJobs('/candidate/jobs/VAC-123');
  fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));
  await screen.findByRole('radio', { name: /Active.pdf/i });
  fireEvent.click(screen.getByRole('button', { name: 'Submit application' }));
  expect(screen.getByRole('button', { name: 'Applying...' })).toBeDisabled();
  expect(screen.getByRole('radio', { name: /Active.pdf/i })).toBeChecked();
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
