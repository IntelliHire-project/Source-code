jest.mock('../../services/tokenService', () => ({
  verifyToken: jest.fn(),
  generateToken: jest.fn(),
}));

jest.mock('../../controllers/interviewController', () => ({
  getSlotsHandler: jest.fn(),
  getSlotByIdHandler: jest.fn(),
  createSlotHandler: jest.fn(),
  bulkCreateSlotsHandler: jest.fn(),
  updateSlotHandler: jest.fn(),
  deleteSlotHandler: jest.fn(),
  allocateCandidateHandler: jest.fn(),
  getAllocationsHandler: jest.fn(),
  deleteAllocationHandler: jest.fn(),
  resetAllocationsHandler: jest.fn(),
  autoAllocateHandler: jest.fn(),
  getRescheduleRequestsHandler: jest.fn(),
  createRescheduleRequestHandler: jest.fn(),
  approveRescheduleRequestHandler: jest.fn(),
  rejectRescheduleRequestHandler: jest.fn(),
  customRescheduleHandler: jest.fn(),
  directRescheduleHandler: jest.fn(),
  submitEvaluationHandler: jest.fn(),
  getEvaluationsHandler: jest.fn(),
  getPanelMembersHandler: jest.fn(),
  getShortlistedCandidatesHandler: jest.fn(),
  getMyInterviewsHandler: jest.fn(),
  clearAllSlotsHandler: jest.fn(),
  sendRemindersHandler: jest.fn(),
}));

const router = require('../../routes/interviewRoutes');
const { verifyToken } = require('../../services/tokenService');
const controller = require('../../controllers/interviewController');

describe('interviewRoutes Unit Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('registers all interview slot, allocation, reschedule, evaluation, and reminder routes', () => {
    const routes = router.stack
      .filter((layer) => layer.route)
      .map((layer) => ({
        path: layer.route.path,
        methods: Object.keys(layer.route.methods),
      }));

    expect(routes).toContainEqual({ path: '/panel-members', methods: ['get'] });
    expect(routes).toContainEqual({ path: '/shortlisted-candidates', methods: ['get'] });
    expect(routes).toContainEqual({ path: '/my-interviews', methods: ['get'] });
    expect(routes).toContainEqual({ path: '/slots-clear-all', methods: ['delete'] });
    expect(routes).toContainEqual({ path: '/slots', methods: ['get'] });
    expect(routes).toContainEqual({ path: '/slots/:id', methods: ['get'] });
    expect(routes).toContainEqual({ path: '/slots', methods: ['post'] });
    expect(routes).toContainEqual({ path: '/slots/bulk', methods: ['post'] });
    expect(routes).toContainEqual({ path: '/slots/:id', methods: ['put'] });
    expect(routes).toContainEqual({ path: '/slots/:id', methods: ['delete'] });

    expect(routes).toContainEqual({ path: '/allocations', methods: ['get'] });
    expect(routes).toContainEqual({ path: '/allocate', methods: ['post'] });
    expect(routes).toContainEqual({ path: '/slots/:slotId/allocate', methods: ['post'] });
    expect(routes).toContainEqual({ path: '/auto-allocate', methods: ['post'] });
    expect(routes).toContainEqual({ path: '/allocations-reset', methods: ['delete'] });
    expect(routes).toContainEqual({ path: '/allocations/:id', methods: ['delete'] });

    expect(routes).toContainEqual({ path: '/reschedule-requests', methods: ['get'] });
    expect(routes).toContainEqual({ path: '/reschedule-requests', methods: ['post'] });
    expect(routes).toContainEqual({ path: '/reschedule-requests/:id/approve', methods: ['put'] });
    expect(routes).toContainEqual({ path: '/reschedule-requests/:id/reject', methods: ['put'] });
    expect(routes).toContainEqual({ path: '/reschedule-requests/:id/custom', methods: ['put'] });
    expect(routes).toContainEqual({ path: '/reschedule-direct', methods: ['post'] });

    expect(routes).toContainEqual({ path: '/evaluations', methods: ['get'] });
    expect(routes).toContainEqual({ path: '/evaluations', methods: ['post'] });
    expect(routes).toContainEqual({ path: '/reminders/send', methods: ['post'] });
  });

  test('places static reset route /allocations-reset before parameterized /allocations/:id', () => {
    const paths = router.stack
      .filter((layer) => layer.route)
      .map((layer) => layer.route.path);

    const resetIndex = paths.indexOf('/allocations-reset');
    const paramAllocIndex = paths.indexOf('/allocations/:id');

    expect(resetIndex).toBeGreaterThanOrEqual(0);
    expect(paramAllocIndex).toBeGreaterThanOrEqual(0);
    expect(resetIndex).toBeLessThan(paramAllocIndex);
  });

  test('wires key routes to their matching controller handlers', () => {
    const findHandler = (path, method) => {
      const layer = router.stack.find(
        (l) => l.route && l.route.path === path && l.route.methods[method]
      );
      return layer.route.stack[layer.route.stack.length - 1].handle;
    };

    expect(findHandler('/panel-members', 'get')).toBe(controller.getPanelMembersHandler);
    expect(findHandler('/shortlisted-candidates', 'get')).toBe(controller.getShortlistedCandidatesHandler);
    expect(findHandler('/my-interviews', 'get')).toBe(controller.getMyInterviewsHandler);
    expect(findHandler('/slots/bulk', 'post')).toBe(controller.bulkCreateSlotsHandler);
    expect(findHandler('/reschedule-direct', 'post')).toBe(controller.directRescheduleHandler);
    expect(findHandler('/reminders/send', 'post')).toBe(controller.sendRemindersHandler);
    expect(findHandler('/evaluations', 'post')).toBe(controller.submitEvaluationHandler);
  });

  test('optionalAuth middleware attaches decoded user when valid Bearer token is provided', () => {
    const slotsLayer = router.stack.find(
      (l) => l.route && l.route.path === '/slots' && l.route.methods.get
    );
    const optionalAuth = slotsLayer.route.stack[0].handle;

    const req = { headers: { authorization: 'Bearer valid.jwt.token' } };
    const res = {};
    const next = jest.fn();

    verifyToken.mockReturnValueOnce({
      id: 2,
      email: 'recruiter@intellihire.com',
      fullName: 'Demo Recruiter',
      role: 'recruiter',
    });

    optionalAuth(req, res, next);

    expect(verifyToken).toHaveBeenCalledWith('valid.jwt.token');
    expect(req.user).toEqual({
      id: 2,
      email: 'recruiter@intellihire.com',
      fullName: 'Demo Recruiter',
      role: 'recruiter',
    });
    expect(next).toHaveBeenCalledTimes(1);
  });

  test('optionalAuth middleware proceeds cleanly without authorization header', () => {
    const slotsLayer = router.stack.find(
      (l) => l.route && l.route.path === '/slots' && l.route.methods.get
    );
    const optionalAuth = slotsLayer.route.stack[0].handle;

    const req = { headers: {} };
    const res = {};
    const next = jest.fn();

    optionalAuth(req, res, next);

    expect(verifyToken).not.toHaveBeenCalled();
    expect(req.user).toBeUndefined();
    expect(next).toHaveBeenCalledTimes(1);
  });

  test('optionalAuth middleware ignores invalid or expired token without throwing', () => {
    const slotsLayer = router.stack.find(
      (l) => l.route && l.route.path === '/slots' && l.route.methods.get
    );
    const optionalAuth = slotsLayer.route.stack[0].handle;

    const req = { headers: { authorization: 'Bearer invalid.token' } };
    const res = {};
    const next = jest.fn();

    verifyToken.mockImplementationOnce(() => {
      throw new Error('Token expired');
    });

    optionalAuth(req, res, next);

    expect(req.user).toBeUndefined();
    expect(next).toHaveBeenCalledTimes(1);
  });
});
