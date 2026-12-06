import apiInstance from '../api/apiInstance';
import {
  fetchApplicantAnalytics,
  fetchAssessmentAnalytics,
  fetchShortlistingAnalytics,
  fetchRecruitmentProgress,
  fetchOverviewAnalytics,
} from '../api/analyticsApi';

jest.mock('../api/apiInstance', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
  },
}));

describe('analyticsApi Unit Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('fetchApplicantAnalytics sends GET to /analytics/applicants with default empty params', async () => {
    const mockData = { working: true, totals: { total: 167 }, tableData: [] };
    apiInstance.get.mockResolvedValueOnce({ data: mockData });

    const result = await fetchApplicantAnalytics();

    expect(apiInstance.get).toHaveBeenCalledWith('/analytics/applicants', { params: {} });
    expect(result).toEqual(mockData);
  });

  test('fetchApplicantAnalytics forwards position, department, and search params', async () => {
    const params = { position: 'Senior Software Engineer', department: 'Engineering', search: 'Senior' };
    const mockData = { working: true, tableData: [{ id: '1' }] };
    apiInstance.get.mockResolvedValueOnce({ data: mockData });

    const result = await fetchApplicantAnalytics(params);

    expect(apiInstance.get).toHaveBeenCalledWith('/analytics/applicants', { params });
    expect(result).toEqual(mockData);
  });

  test('fetchAssessmentAnalytics sends GET to /analytics/assessments and returns payload', async () => {
    const mockData = { working: true, stats: [], scoreDistribution: [], panelEvaluations: [] };
    apiInstance.get.mockResolvedValueOnce({ data: mockData });

    const result = await fetchAssessmentAnalytics();

    expect(apiInstance.get).toHaveBeenCalledWith('/analytics/assessments');
    expect(result).toEqual(mockData);
  });

  test('fetchShortlistingAnalytics sends GET to /analytics/shortlisting with default and explicit params', async () => {
    const defaultPayload = { working: true, candidates: [] };
    apiInstance.get.mockResolvedValueOnce({ data: defaultPayload });

    const defaultRes = await fetchShortlistingAnalytics();
    expect(apiInstance.get).toHaveBeenCalledWith('/analytics/shortlisting', { params: {} });
    expect(defaultRes).toEqual(defaultPayload);

    const params = { role: 'Backend Engineer', status: 'ALLOCATED', search: 'Kamal' };
    const filteredPayload = { working: true, candidates: [{ id: 'APP-002' }] };
    apiInstance.get.mockResolvedValueOnce({ data: filteredPayload });

    const filteredRes = await fetchShortlistingAnalytics(params);
    expect(apiInstance.get).toHaveBeenCalledWith('/analytics/shortlisting', { params });
    expect(filteredRes).toEqual(filteredPayload);
  });

  test('fetchRecruitmentProgress sends GET to /analytics/progress and returns payload', async () => {
    const mockData = { working: true, stats: [], funnelStages: [], stageRecords: [] };
    apiInstance.get.mockResolvedValueOnce({ data: mockData });

    const result = await fetchRecruitmentProgress();

    expect(apiInstance.get).toHaveBeenCalledWith('/analytics/progress');
    expect(result).toEqual(mockData);
  });

  test('fetchOverviewAnalytics sends GET to /analytics/overview and returns payload', async () => {
    const mockData = { working: true, applicantSummary: { total: 167 }, funnel: [] };
    apiInstance.get.mockResolvedValueOnce({ data: mockData });

    const result = await fetchOverviewAnalytics();

    expect(apiInstance.get).toHaveBeenCalledWith('/analytics/overview');
    expect(result).toEqual(mockData);
  });

  test('propagates network errors from apiInstance without swallowing rejections', async () => {
    apiInstance.get.mockRejectedValueOnce(new Error('Network Error'));

    await expect(fetchOverviewAnalytics()).rejects.toThrow('Network Error');
  });
});
