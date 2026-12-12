import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { getApplication } from '../../../api/applicationApi';
import { CandidatePageContext } from '../CandidateDashboard/CandidateDashboard';
import ApplicationDetails from './ApplicationDetails';

jest.mock('../../../api/applicationApi', () => ({ getApplication: jest.fn() }));
jest.mock('../CandidateDashboard/CandidateDashboard', () => ({
  CandidatePageContext: require('react').createContext(),
}));

function renderPage() {
  return render(
    <CandidatePageContext.Provider value={{ setPageLabel: jest.fn() }}>
      <MemoryRouter initialEntries={['/candidate/applications/8']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes><Route path="/candidate/applications/:applicationId" element={<ApplicationDetails />} /></Routes>
      </MemoryRouter>
    </CandidatePageContext.Provider>
  );
}

test('loads the selected application instead of mock details', async () => {
  getApplication.mockResolvedValue({ application: {
    id: 8, title: 'Engineer', company: 'Acme', location: 'Colombo',
    status: 'applied', appliedAt: '2026-12-01T10:00:00Z',
  } });
  renderPage();
  expect(await screen.findByText('Engineer')).toBeInTheDocument();
  expect(screen.getByText('Acme')).toBeInTheDocument();
  expect(screen.getByText('Applied')).toBeInTheDocument();
  expect(getApplication).toHaveBeenCalledWith('8');
});

test('does not expose a mock application when the record is unavailable', async () => {
  getApplication.mockRejectedValue({ response: { status: 404 } });
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  renderPage();
  expect(await screen.findByRole('alert')).toHaveTextContent('Application not found');
  expect(screen.queryByText('Senior Frontend Engineer')).not.toBeInTheDocument();
  log.mockRestore();
});
