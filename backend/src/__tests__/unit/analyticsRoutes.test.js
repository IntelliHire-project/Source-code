jest.mock('../../controllers/analyticsController', () => ({
  getApplicantAnalyticsHandler: jest.fn(),
  getAssessmentAnalyticsHandler: jest.fn(),
  getShortlistingAnalyticsHandler: jest.fn(),
  getRecruitmentProgressHandler: jest.fn(),
  getOverviewAnalyticsHandler: jest.fn(),
}));

const router = require('../../routes/analyticsRoutes');
const controller = require('../../controllers/analyticsController');

describe('analyticsRoutes Unit Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('registers all six recruiter analytics GET routes on the router', () => {
    const routes = router.stack
      .filter((layer) => layer.route)
      .map((layer) => ({
        path: layer.route.path,
        methods: Object.keys(layer.route.methods),
      }));

    expect(routes).toHaveLength(6);
    expect(routes).toContainEqual({ path: '/applicants', methods: ['get'] });
    expect(routes).toContainEqual({ path: '/assessments', methods: ['get'] });
    expect(routes).toContainEqual({ path: '/shortlisting', methods: ['get'] });
    expect(routes).toContainEqual({ path: '/progress', methods: ['get'] });
    expect(routes).toContainEqual({ path: '/overview', methods: ['get'] });
    expect(routes).toContainEqual({ path: '/', methods: ['get'] });
  });

  test('wires every analytics endpoint to its corresponding controller handler', () => {
    const findHandler = (path, method) => {
      const layer = router.stack.find(
        (l) => l.route && l.route.path === path && l.route.methods[method]
      );
      return layer.route.stack[layer.route.stack.length - 1].handle;
    };

    expect(findHandler('/applicants', 'get')).toBe(controller.getApplicantAnalyticsHandler);
    expect(findHandler('/assessments', 'get')).toBe(controller.getAssessmentAnalyticsHandler);
    expect(findHandler('/shortlisting', 'get')).toBe(controller.getShortlistingAnalyticsHandler);
    expect(findHandler('/progress', 'get')).toBe(controller.getRecruitmentProgressHandler);
    expect(findHandler('/overview', 'get')).toBe(controller.getOverviewAnalyticsHandler);
    expect(findHandler('/', 'get')).toBe(controller.getOverviewAnalyticsHandler);
  });

  test('exposes read-only analytics GET endpoints without mutation handlers', () => {
    const routeLayers = router.stack.filter((layer) => layer.route);

    routeLayers.forEach((layer) => {
      expect(layer.route.methods.post).toBeUndefined();
      expect(layer.route.methods.put).toBeUndefined();
      expect(layer.route.methods.delete).toBeUndefined();
    });
  });

  test('attaches direct single-handler middleware stack to each route', () => {
    const routeLayers = router.stack.filter((layer) => layer.route);

    routeLayers.forEach((layer) => {
      expect(layer.route.stack).toHaveLength(1);
    });
  });
});
