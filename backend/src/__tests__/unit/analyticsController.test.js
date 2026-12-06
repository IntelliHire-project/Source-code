jest.mock('../../models/analyticsModel', () => ({
  getApplicantAnalytics: jest.fn(),
  getAssessmentAnalytics: jest.fn(),
  getShortlistingAnalytics: jest.fn(),
  getRecruitmentProgress: jest.fn(),
  getOverviewAnalytics: jest.fn(),
}));

jest.mock('../../utils/response', () => ({
  successResponse: jest.fn((res, message, data = {}, statusCode = 200) =>
    res.status(statusCode).json({ working: true, message, ...data })
  ),
  errorResponse: jest.fn((res, message, statusCode = 400) =>
    res.status(statusCode).json({ working: false, message })
  ),
}));

const {
  getApplicantAnalytics,
  getAssessmentAnalytics,
  getShortlistingAnalytics,
  getRecruitmentProgress,
  getOverviewAnalytics,
} = require('../../models/analyticsModel');
const { successResponse, errorResponse } = require('../../utils/response');
const {
  getApplicantAnalyticsHandler,
  getAssessmentAnalyticsHandler,
  getShortlistingAnalyticsHandler,
  getRecruitmentProgressHandler,
  getOverviewAnalyticsHandler,
} = require('../../controllers/analyticsController');

const createMockRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

describe('analyticsController Unit Tests', () => {
  let consoleErrorSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  // =========================================================================
  // 1. getApplicantAnalyticsHandler
  // =========================================================================
  describe('getApplicantAnalyticsHandler', () => {
    test('uses default filter values when query params are omitted and returns 200', async () => {
      const payload = { totals: { total: 167 }, tableData: [] };
      getApplicantAnalytics.mockResolvedValueOnce(payload);
      const req = { query: {} };
      const res = createMockRes();

      await getApplicantAnalyticsHandler(req, res);

      expect(getApplicantAnalytics).toHaveBeenCalledWith({
        position: 'all',
        department: 'all',
        search: '',
      });
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Applicant analytics retrieved successfully.',
        payload
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        working: true,
        message: 'Applicant analytics retrieved successfully.',
        ...payload,
      });
    });

    test('forwards explicit position, department, and search query filters to model', async () => {
      const payload = { totals: { total: 48 }, tableData: [{ id: '1' }] };
      getApplicantAnalytics.mockResolvedValueOnce(payload);
      const req = {
        query: { position: 'Senior Software Engineer', department: 'Engineering', search: 'Senior' },
      };
      const res = createMockRes();

      await getApplicantAnalyticsHandler(req, res);

      expect(getApplicantAnalytics).toHaveBeenCalledWith({
        position: 'Senior Software Engineer',
        department: 'Engineering',
        search: 'Senior',
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    test('returns 500 errorResponse when model throws an error', async () => {
      getApplicantAnalytics.mockRejectedValueOnce(new Error('Query timeout'));
      const req = { query: {} };
      const res = createMockRes();

      await getApplicantAnalyticsHandler(req, res);

      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'Failed to retrieve applicant analytics: Query timeout',
        500
      );
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        working: false,
        message: 'Failed to retrieve applicant analytics: Query timeout',
      });
    });
  });

  // =========================================================================
  // 2. getAssessmentAnalyticsHandler
  // =========================================================================
  describe('getAssessmentAnalyticsHandler', () => {
    test('returns assessment analytics with 200 successResponse', async () => {
      const payload = { stats: [], scoreDistribution: [], panelEvaluations: [] };
      getAssessmentAnalytics.mockResolvedValueOnce(payload);
      const req = {};
      const res = createMockRes();

      await getAssessmentAnalyticsHandler(req, res);

      expect(getAssessmentAnalytics).toHaveBeenCalledTimes(1);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Assessment analytics retrieved successfully.',
        payload
      );
      expect(res.status).toHaveBeenCalledWith(200);
    });

    test('returns 500 errorResponse when assessment analytics retrieval fails', async () => {
      getAssessmentAnalytics.mockRejectedValueOnce(new Error('DB unreachable'));
      const req = {};
      const res = createMockRes();

      await getAssessmentAnalyticsHandler(req, res);

      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'Failed to retrieve assessment analytics: DB unreachable',
        500
      );
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  // =========================================================================
  // 3. getShortlistingAnalyticsHandler
  // =========================================================================
  describe('getShortlistingAnalyticsHandler', () => {
    test('uses default role, status, and search filters when query params are omitted', async () => {
      const payload = { stats: [], candidates: [], criteriaMetrics: [] };
      getShortlistingAnalytics.mockResolvedValueOnce(payload);
      const req = { query: {} };
      const res = createMockRes();

      await getShortlistingAnalyticsHandler(req, res);

      expect(getShortlistingAnalytics).toHaveBeenCalledWith({
        role: 'all',
        status: 'all',
        search: '',
      });
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Shortlisting analytics retrieved successfully.',
        payload
      );
      expect(res.status).toHaveBeenCalledWith(200);
    });

    test('forwards explicit role, status, and search filters to model', async () => {
      const payload = { stats: [], candidates: [{ id: 'APP-001' }], criteriaMetrics: [] };
      getShortlistingAnalytics.mockResolvedValueOnce(payload);
      const req = {
        query: { role: 'Senior Software Engineer', status: 'ALLOCATED', search: 'Alice' },
      };
      const res = createMockRes();

      await getShortlistingAnalyticsHandler(req, res);

      expect(getShortlistingAnalytics).toHaveBeenCalledWith({
        role: 'Senior Software Engineer',
        status: 'ALLOCATED',
        search: 'Alice',
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    test('returns 500 errorResponse when shortlisting analytics retrieval fails', async () => {
      getShortlistingAnalytics.mockRejectedValueOnce(new Error('Pipeline failure'));
      const req = { query: {} };
      const res = createMockRes();

      await getShortlistingAnalyticsHandler(req, res);

      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'Failed to retrieve shortlisting analytics: Pipeline failure',
        500
      );
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  // =========================================================================
  // 4. getRecruitmentProgressHandler
  // =========================================================================
  describe('getRecruitmentProgressHandler', () => {
    test('returns recruitment progress and funnel analytics with 200 successResponse', async () => {
      const payload = { stats: [], funnelStages: [], stageRecords: [] };
      getRecruitmentProgress.mockResolvedValueOnce(payload);
      const req = {};
      const res = createMockRes();

      await getRecruitmentProgressHandler(req, res);

      expect(getRecruitmentProgress).toHaveBeenCalledTimes(1);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Recruitment progress analytics retrieved successfully.',
        payload
      );
      expect(res.status).toHaveBeenCalledWith(200);
    });

    test('returns 500 errorResponse when recruitment progress retrieval fails', async () => {
      getRecruitmentProgress.mockRejectedValueOnce(new Error('Unexpected SQL error'));
      const req = {};
      const res = createMockRes();

      await getRecruitmentProgressHandler(req, res);

      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'Failed to retrieve recruitment progress: Unexpected SQL error',
        500
      );
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  // =========================================================================
  // 5. getOverviewAnalyticsHandler
  // =========================================================================
  describe('getOverviewAnalyticsHandler', () => {
    test('returns combined overview analytics payload with 200 successResponse', async () => {
      const payload = {
        applicantSummary: { total: 167 },
        assessmentSummary: [],
        shortlistingSummary: [],
        progressSummary: [],
        funnel: [],
      };
      getOverviewAnalytics.mockResolvedValueOnce(payload);
      const req = {};
      const res = createMockRes();

      await getOverviewAnalyticsHandler(req, res);

      expect(getOverviewAnalytics).toHaveBeenCalledTimes(1);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Overview analytics retrieved successfully.',
        payload
      );
      expect(res.status).toHaveBeenCalledWith(200);
    });

    test('returns 500 errorResponse when overview analytics retrieval fails', async () => {
      getOverviewAnalytics.mockRejectedValueOnce(new Error('Aggregation error'));
      const req = {};
      const res = createMockRes();

      await getOverviewAnalyticsHandler(req, res);

      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'Failed to retrieve overview analytics: Aggregation error',
        500
      );
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });
});
