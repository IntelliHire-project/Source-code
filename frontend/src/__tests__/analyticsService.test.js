import * as analyticsApi from '../api/analyticsApi';
import {
  getApplicantAnalytics,
  getAssessmentAnalytics,
  getShortlistingAnalytics,
  getRecruitmentProgress,
  getOverviewAnalytics,
} from '../services/analyticsService';

jest.mock('../api/analyticsApi', () => ({
  fetchApplicantAnalytics: jest.fn(),
  fetchAssessmentAnalytics: jest.fn(),
  fetchShortlistingAnalytics: jest.fn(),
  fetchRecruitmentProgress: jest.fn(),
  fetchOverviewAnalytics: jest.fn(),
}));

describe('analyticsService Unit Tests', () => {
  let consoleWarnSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleWarnSpy.mockRestore();
  });

  // =========================================================================
  // 1. getApplicantAnalytics
  // =========================================================================
  describe('getApplicantAnalytics', () => {
    test('forwards default and explicit filters to analyticsApi and returns response data', async () => {
      const payload = { working: true, totals: { total: 167 }, tableData: [] };
      analyticsApi.fetchApplicantAnalytics.mockResolvedValueOnce(payload);

      const defaultResult = await getApplicantAnalytics();
      expect(analyticsApi.fetchApplicantAnalytics).toHaveBeenCalledWith({});
      expect(defaultResult).toEqual(payload);

      const filters = { position: 'Backend Engineer', department: 'Engineering', search: 'Backend' };
      analyticsApi.fetchApplicantAnalytics.mockResolvedValueOnce(payload);

      const filteredResult = await getApplicantAnalytics(filters);
      expect(analyticsApi.fetchApplicantAnalytics).toHaveBeenCalledWith(filters);
      expect(filteredResult).toEqual(payload);
    });

    test('logs warning and returns null when fetchApplicantAnalytics fails', async () => {
      analyticsApi.fetchApplicantAnalytics.mockRejectedValueOnce(new Error('Request failed'));

      const result = await getApplicantAnalytics({ department: 'Design' });

      expect(result).toBeNull();
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        '[AnalyticsService] Falling back on applicant analytics:',
        'Request failed'
      );
    });
  });

  // =========================================================================
  // 2. getAssessmentAnalytics
  // =========================================================================
  describe('getAssessmentAnalytics', () => {
    test('returns assessment analytics payload on success', async () => {
      const payload = { working: true, stats: [], panelEvaluations: [] };
      analyticsApi.fetchAssessmentAnalytics.mockResolvedValueOnce(payload);

      const result = await getAssessmentAnalytics();

      expect(analyticsApi.fetchAssessmentAnalytics).toHaveBeenCalledTimes(1);
      expect(result).toEqual(payload);
    });

    test('logs warning and returns null on API error', async () => {
      analyticsApi.fetchAssessmentAnalytics.mockRejectedValueOnce(new Error('500 Server Error'));

      const result = await getAssessmentAnalytics();

      expect(result).toBeNull();
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        '[AnalyticsService] Falling back on assessment analytics:',
        '500 Server Error'
      );
    });
  });

  // =========================================================================
  // 3. getShortlistingAnalytics
  // =========================================================================
  describe('getShortlistingAnalytics', () => {
    test('forwards default and explicit filters to analyticsApi and returns response data', async () => {
      const payload = { working: true, candidates: [{ id: 'APP-001' }] };
      analyticsApi.fetchShortlistingAnalytics.mockResolvedValueOnce(payload);

      const defaultRes = await getShortlistingAnalytics();
      expect(analyticsApi.fetchShortlistingAnalytics).toHaveBeenCalledWith({});
      expect(defaultRes).toEqual(payload);

      const filters = { role: 'UI/UX Designer', status: 'SHORTLISTED', search: 'Malith' };
      analyticsApi.fetchShortlistingAnalytics.mockResolvedValueOnce(payload);

      const filteredRes = await getShortlistingAnalytics(filters);
      expect(analyticsApi.fetchShortlistingAnalytics).toHaveBeenCalledWith(filters);
      expect(filteredRes).toEqual(payload);
    });

    test('logs warning and returns null when fetchShortlistingAnalytics rejects', async () => {
      analyticsApi.fetchShortlistingAnalytics.mockRejectedValueOnce(new Error('Timeout'));

      const result = await getShortlistingAnalytics();

      expect(result).toBeNull();
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        '[AnalyticsService] Falling back on shortlisting analytics:',
        'Timeout'
      );
    });
  });

  // =========================================================================
  // 4. getRecruitmentProgress
  // =========================================================================
  describe('getRecruitmentProgress', () => {
    test('returns recruitment progress payload on success', async () => {
      const payload = { working: true, stats: [], funnelStages: [], stageRecords: [] };
      analyticsApi.fetchRecruitmentProgress.mockResolvedValueOnce(payload);

      const result = await getRecruitmentProgress();

      expect(analyticsApi.fetchRecruitmentProgress).toHaveBeenCalledTimes(1);
      expect(result).toEqual(payload);
    });

    test('logs warning and returns null when fetchRecruitmentProgress fails', async () => {
      analyticsApi.fetchRecruitmentProgress.mockRejectedValueOnce(new Error('Gateway down'));

      const result = await getRecruitmentProgress();

      expect(result).toBeNull();
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        '[AnalyticsService] Falling back on recruitment progress:',
        'Gateway down'
      );
    });
  });

  // =========================================================================
  // 5. getOverviewAnalytics
  // =========================================================================
  describe('getOverviewAnalytics', () => {
    test('returns overview dashboard payload on success', async () => {
      const payload = { working: true, applicantSummary: { total: 167 }, funnel: [] };
      analyticsApi.fetchOverviewAnalytics.mockResolvedValueOnce(payload);

      const result = await getOverviewAnalytics();

      expect(analyticsApi.fetchOverviewAnalytics).toHaveBeenCalledTimes(1);
      expect(result).toEqual(payload);
    });

    test('logs warning and returns null when fetchOverviewAnalytics rejects', async () => {
      analyticsApi.fetchOverviewAnalytics.mockRejectedValueOnce(new Error('Offline'));

      const result = await getOverviewAnalytics();

      expect(result).toBeNull();
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        '[AnalyticsService] Falling back on overview analytics:',
        'Offline'
      );
    });
  });
});
