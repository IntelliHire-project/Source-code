import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { fetchApplications } from '../../../api/applicationApi';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import MyApplications from './MyApplications';

jest.mock('../../../api/applicationApi', () => ({ fetchApplications: jest.fn() }));
jest.mock('../CandidateDashboard/CandidateDashboard', () => ({
  CandidatePageContext: require('react').createContext(),
}));

function renderPage() {
  return render(
    <CandidatePageContext.Provider value={{ setPageLabel: jest.fn() }}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <MyApplications />
      </MemoryRouter>
    </CandidatePageContext.Provider>
  );
}

beforeEach(() => jest.clearAllMocks());

test('loads applications and filters the real results', async () => {
  fetchApplications.mockResolvedValue({ applications: [
    { id: 8, title: 'Engineer', company: 'Acme', location: 'Colombo', status: 'applied', appliedAt: '2026-12-01T10:00:00Z' },
    { id: 9, title: 'Designer', company: 'Other', location: 'Remote', status: 'under_review', appliedAt: '2026-11-01T10:00:00Z' },
  ] });
  renderPage();
  expect(await screen.findByText('Engineer')).toBeInTheDocument();
  expect(screen.getByText('Designer')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /^applied/i }));
  expect(screen.getByText('Engineer')).toBeInTheDocument();
  expect(screen.queryByText('Designer')).not.toBeInTheDocument();
});

test('shows a loading error rather than an empty success state and supports retry', async () => {
  fetchApplications.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ applications: [] });
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  renderPage();
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load applications');
  expect(screen.queryByText('No applications found')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('No applications found')).toBeInTheDocument();
  log.mockRestore();
});
