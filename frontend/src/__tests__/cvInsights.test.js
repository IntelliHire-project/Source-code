import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CVInsights, { InsightList } from '../pages/candidate/CVInsights/CVInsights';
import { CandidatePageContext } from '../pages/candidate/CandidateDashboard/CandidateDashboard';
import { chatWithCVApi, getCandidateCVs, getCVInsightsApi, uploadCandidateCV } from '../api/authApi';

// Render the page with sample API responses instead of real candidate data.
jest.mock('../pages/candidate/CandidateDashboard/CandidateDashboard', () => ({
  CandidatePageContext: require('react').createContext(),
}));
jest.mock('../api/authApi', () => ({
  getCandidateCVs: jest.fn(),
  getCVInsightsApi: jest.fn(),
  uploadCandidateCV: jest.fn(),
  setActiveCandidateCV: jest.fn(),
  chatWithCVApi: jest.fn(),
}));

describe('CV insights', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = jest.fn();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const renderPage = () => render(
    <CandidatePageContext.Provider value={{ setPageLabel: jest.fn() }}>
      <CVInsights />
    </CandidatePageContext.Provider>
  );

  // Check the two analysis tabs and their displayed content.
  test('shows suggestions and weaknesses without strengths or a separate comparison section', async () => {
    getCandidateCVs.mockResolvedValue({ cvs: [{ id: 5, cv_name: 'Resume.pdf', is_active: true }] });
    getCVInsightsApi.mockResolvedValue({ insights: { suggestions: [{ text: 'Add a summary' }], weaknesses: ['No summary'] } });
    renderPage();
    expect(await screen.findByText('Resume.pdf')).toBeTruthy();
    expect(await screen.findByText('Add a summary')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Suggestions' })).toHaveClass('cv-insights__tab--active');
    expect(screen.getByRole('button', { name: 'Weaknesses' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Strengths' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Weaknesses' }));
    expect(screen.getByText('No summary')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Keyword Gaps' })).toBeNull();
    expect(screen.queryByLabelText('Job description')).toBeNull();
  });

  test('shows suggestion text without links from older insights', () => {
    render(<InsightList type="suggestions" items={[{ text: 'Add project outcomes', link: 'Learn More' }]} />);
    expect(screen.getByText('Add project outcomes')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Learn More' })).toBeNull();
  });

  test('shows an empty state instead of sample CVs when none exist', async () => {
    getCandidateCVs.mockResolvedValue({ cvs: [] });
    renderPage();
    expect(await screen.findByText('No CV selected')).toBeTruthy();
    expect(screen.getByText('Select or upload a CV to generate insights.')).toBeTruthy();
    expect(screen.getByText(/Google Gemini/)).toBeTruthy();
    expect(screen.getByText(/personal details may remain/)).toBeTruthy();
    expect(getCVInsightsApi).not.toHaveBeenCalled();
  });

  // Failures and malformed responses must not be displayed as valid analysis.
  test('shows an error instead of fabricated insights when analysis fails', async () => {
    getCandidateCVs.mockResolvedValue({ cvs: [{ id: 5, cv_name: 'Resume.pdf', is_active: true }] });
    getCVInsightsApi.mockRejectedValue(new Error('Unavailable'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    renderPage();
    expect(await screen.findByText('Could not generate CV insights. Please try again.')).toBeTruthy();
    expect(screen.getByText('Select or upload a CV to generate insights.')).toBeTruthy();
    log.mockRestore();
  });

  test('rejects malformed suggestions instead of rendering an invalid analysis', async () => {
    getCandidateCVs.mockResolvedValue({ cvs: [{ id: 5, cv_name: 'Resume.pdf', is_active: true }] });
    getCVInsightsApi.mockResolvedValue({ insights: { weaknesses: [], suggestions: [null] } });
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      renderPage();
      expect(await screen.findByText('Could not generate CV insights. Please try again.')).toBeTruthy();
    } finally {
      log.mockRestore();
    }
  });

  test('requires a CV before chatting instead of returning a mock reply', async () => {
    getCandidateCVs.mockResolvedValue({ cvs: [] });
    renderPage();
    await screen.findByText('No CV selected');
    fireEvent.change(screen.getByPlaceholderText('Ask about your CV...'), { target: { value: 'Improve my summary' } });
    fireEvent.click(screen.getByLabelText('Send message'));
    expect(screen.getByText('Select or upload a CV before using the assistant.')).toBeTruthy();
    expect(chatWithCVApi).not.toHaveBeenCalled();
  });

  test('shows a chat error rather than a mock response', async () => {
    getCandidateCVs.mockResolvedValue({ cvs: [{ id: 5, cv_name: 'Resume.pdf', is_active: true }] });
    getCVInsightsApi.mockResolvedValue({ insights: { weaknesses: [], suggestions: [] } });
    chatWithCVApi.mockRejectedValue(new Error('Unavailable'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    renderPage();
    await screen.findByText('Resume.pdf');
    fireEvent.change(screen.getByPlaceholderText('Ask about your CV...'), { target: { value: 'Improve my summary' } });
    fireEvent.click(screen.getByLabelText('Send message'));
    expect(await screen.findByText('The CV assistant is unavailable. Please try again.')).toBeTruthy();
    expect(screen.queryByText(/Focus on 2-3 sentences/)).toBeNull();
    log.mockRestore();
  });

  test('shows a clear message when the assistant request times out', async () => {
    getCandidateCVs.mockResolvedValue({ cvs: [{ id: 5, cv_name: 'Resume.pdf', is_active: true }] });
    getCVInsightsApi.mockResolvedValue({ insights: { weaknesses: [], suggestions: [] } });
    chatWithCVApi.mockRejectedValue({ response: { status: 504, data: 'Gateway Timeout' } });
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    renderPage();
    await screen.findByText('Resume.pdf');
    fireEvent.change(screen.getByPlaceholderText('Ask about your CV...'), { target: { value: 'Improve my summary' } });
    fireEvent.click(screen.getByLabelText('Send message'));
    expect(await screen.findByText('The CV assistant took too long to respond. Please try again.')).toBeTruthy();
    log.mockRestore();
  });

  test('keeps long replies visible while limiting the history sent with the next question', async () => {
    // The full reply stays visible even though the next API request truncates history.
    getCandidateCVs.mockResolvedValue({ cvs: [{ id: 5, cv_name: 'Resume.pdf', is_active: true }] });
    getCVInsightsApi.mockResolvedValue({ insights: { weaknesses: [], suggestions: [] } });
    const longReply = 'a'.repeat(2001);
    chatWithCVApi.mockResolvedValueOnce({ reply: longReply }).mockResolvedValueOnce({ reply: 'Follow-up response' });
    renderPage();
    await screen.findByText('Resume.pdf');
    const input = screen.getByPlaceholderText('Ask about your CV...');
    fireEvent.change(input, { target: { value: 'Review my CV' } });
    fireEvent.click(screen.getByLabelText('Send message'));
    await screen.findByText(longReply);

    fireEvent.change(input, { target: { value: 'What should I improve first?' } });
    fireEvent.click(screen.getByLabelText('Send message'));
    await screen.findByText('Follow-up response');

    const history = chatWithCVApi.mock.calls[1][2];
    expect(history[history.length - 1]).toEqual({
      role: 'ai',
      text: `${'a'.repeat(1988)}\n[truncated]`,
    });
    expect(history.every(({ text }) => text.length <= 2000)).toBe(true);
    expect(screen.getByText(longReply)).toBeTruthy();
  });

  test('keeps each CV analysis when switching back instead of requesting it again', async () => {
    getCandidateCVs.mockResolvedValue({ cvs: [
      { id: 5, cv_name: 'First.pdf', is_active: true },
      { id: 6, cv_name: 'Second.pdf', is_active: false },
    ] });
    getCVInsightsApi.mockImplementation(async (id) => ({
      insights: { weaknesses: [], suggestions: [{ text: `Advice for CV ${id}` }] },
    }));
    renderPage();
    await screen.findByText('Advice for CV 5');
    fireEvent.click(screen.getByText('First.pdf'));
    fireEvent.click(screen.getByText('Second.pdf'));
    await screen.findByText('Advice for CV 6');
    fireEvent.click(screen.getByText('Second.pdf'));
    fireEvent.click(screen.getByText('First.pdf'));
    expect(screen.getByText('Advice for CV 5')).toBeTruthy();
    expect(getCVInsightsApi).toHaveBeenCalledTimes(2);
  });

  test('selects and analyzes a newly uploaded CV', async () => {
    getCandidateCVs.mockResolvedValue({ cvs: [] });
    uploadCandidateCV.mockResolvedValue({ cv: { id: 9, cv_name: 'New.pdf', is_active: true } });
    getCVInsightsApi.mockResolvedValue({ insights: { weaknesses: [], suggestions: [{ text: 'New advice' }] } });
    const { container } = renderPage();
    await screen.findByText('No CV selected');
    const file = new File(['PDF'], 'New.pdf', { type: 'application/pdf' });
    fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [file] } });
    expect(await screen.findByText('New advice')).toBeTruthy();
    expect(uploadCandidateCV).toHaveBeenCalledWith(file, true);
    expect(screen.getByText('Chatting about: New.pdf')).toBeTruthy();
  });

  test.each([
    ['a non-PDF file', new File(['x'], 'cv.txt', { type: 'text/plain' }), /Only PDF files/],
    ['a file over 5MB', new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.pdf', { type: 'application/pdf' }), /exceeds 5MB/],
  ])('does not upload %s', async (_, file, message) => {
    getCandidateCVs.mockResolvedValue({ cvs: [] });
    const { container } = renderPage();
    await screen.findByText('No CV selected');
    fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [file] } });
    expect(screen.getByText(message)).toBeTruthy();
    expect(uploadCandidateCV).not.toHaveBeenCalled();
  });

  test.each([
    ['rejects the upload', () => uploadCandidateCV.mockRejectedValue({ response: { data: { message: 'Upload failed.' } } }), 'Upload failed.'],
    ['returns no CV', () => uploadCandidateCV.mockResolvedValue({}), 'The server did not return the uploaded CV.'],
  ])('reports an error when the server %s', async (_, arrange, message) => {
    getCandidateCVs.mockResolvedValue({ cvs: [] });
    arrange();
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { container } = renderPage();
      await screen.findByText('No CV selected');
      const file = new File(['PDF'], 'New.pdf', { type: 'application/pdf' });
      fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [file] } });
      expect(await screen.findByText(message)).toBeTruthy();
      expect(getCVInsightsApi).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  test('reports an empty assistant reply instead of adding a blank message', async () => {
    getCandidateCVs.mockResolvedValue({ cvs: [{ id: 5, cv_name: 'Resume.pdf', is_active: true }] });
    getCVInsightsApi.mockResolvedValue({ insights: { weaknesses: [], suggestions: [] } });
    chatWithCVApi.mockResolvedValue({ reply: '   ' });
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { container } = renderPage();
      await screen.findByText('Resume.pdf');
      fireEvent.change(screen.getByPlaceholderText('Ask about your CV...'), { target: { value: 'Hello' } });
      fireEvent.click(screen.getByLabelText('Send message'));
      expect(await screen.findByText('The CV assistant is unavailable. Please try again.')).toBeTruthy();
      expect(container.querySelectorAll('.chat-message--ai')).toHaveLength(1);
    } finally {
      log.mockRestore();
    }
  });

  test('clears chat and ignores late replies when switching CVs', async () => {
    // Resolve the first CV's pending reply after switching to the second CV.
    getCandidateCVs.mockResolvedValue({ cvs: [
      { id: 5, cv_name: 'First.pdf', is_active: true },
      { id: 6, cv_name: 'Second.pdf', is_active: false },
    ] });
    getCVInsightsApi.mockResolvedValue({ insights: { weaknesses: [], suggestions: [] } });
    let resolveChat;
    chatWithCVApi.mockReturnValue(new Promise((resolve) => { resolveChat = resolve; }));
    renderPage();
    await screen.findByText('First.pdf');
    expect(screen.getByText('Chatting about: First.pdf')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Ask about your CV...'), { target: { value: 'First CV question' } });
    fireEvent.click(screen.getByLabelText('Send message'));
    fireEvent.click(screen.getByText('First.pdf'));
    fireEvent.click(screen.getByText('Second.pdf'));
    expect(screen.getByText('Chatting about: Second.pdf')).toBeTruthy();
    expect(screen.queryByText('First CV question')).toBeNull();
    await act(async () => { resolveChat({ reply: 'Old CV reply' }); });
    await waitFor(() => expect(screen.queryByText('Old CV reply')).toBeNull());
    chatWithCVApi.mockResolvedValueOnce({ reply: 'Second CV reply' });
    fireEvent.change(screen.getByPlaceholderText('Ask about your CV...'), { target: { value: 'Second CV question' } });
    fireEvent.click(screen.getByLabelText('Send message'));
    await screen.findByText('Second CV reply');
    const history = chatWithCVApi.mock.calls[1][2];
    expect(JSON.stringify(history)).not.toContain('First CV question');
    expect(chatWithCVApi.mock.calls[1][0]).toBe(6);
  });
});
