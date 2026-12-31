jest.mock('../../models/interviewModel', () => ({
  getAllInterviewSlots: jest.fn(),
  getInterviewSlotById: jest.fn(),
  createInterviewSlot: jest.fn(),
  bulkCreateInterviewSlots: jest.fn(),
  updateInterviewSlot: jest.fn(),
  deleteInterviewSlot: jest.fn(),
  allocateCandidateToSlot: jest.fn(),
  getAllAllocations: jest.fn(),
  deleteAllocation: jest.fn(),
  resetAllAllocations: jest.fn(),
  autoAllocateCandidates: jest.fn(),
  getAllRescheduleRequests: jest.fn(),
  createRescheduleRequest: jest.fn(),
  approveRescheduleRequest: jest.fn(),
  rejectRescheduleRequest: jest.fn(),
  customRescheduleSlot: jest.fn(),
  directRescheduleInterview: jest.fn(),
  submitInterviewEvaluation: jest.fn(),
  getAllEvaluations: jest.fn(),
  getPanelMemberList: jest.fn(),
  getShortlistedCandidates: jest.fn(),
  getCandidateInterviews: jest.fn(),
  clearAllInterviewData: jest.fn(),
}));

jest.mock('../../services/mailService', () => ({
  sendInterviewReminderEmail: jest.fn(),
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
  getAllInterviewSlots,
  getInterviewSlotById,
  createInterviewSlot,
  bulkCreateInterviewSlots,
  updateInterviewSlot,
  deleteInterviewSlot,
  allocateCandidateToSlot,
  getAllAllocations,
  deleteAllocation,
  resetAllAllocations,
  autoAllocateCandidates,
  getAllRescheduleRequests,
  createRescheduleRequest,
  approveRescheduleRequest,
  rejectRescheduleRequest,
  customRescheduleSlot,
  directRescheduleInterview,
  submitInterviewEvaluation,
  getAllEvaluations,
  getPanelMemberList,
  getShortlistedCandidates,
  getCandidateInterviews,
  clearAllInterviewData,
} = require('../../models/interviewModel');
const {
  sendInterviewReminderEmail,
} = require('../../services/mailService');
const { successResponse, errorResponse } = require('../../utils/response');
const {
  getSlotsHandler,
  getSlotByIdHandler,
  createSlotHandler,
  bulkCreateSlotsHandler,
  updateSlotHandler,
  deleteSlotHandler,
  allocateCandidateHandler,
  getAllocationsHandler,
  deleteAllocationHandler,
  resetAllocationsHandler,
  autoAllocateHandler,
  getRescheduleRequestsHandler,
  createRescheduleRequestHandler,
  approveRescheduleRequestHandler,
  rejectRescheduleRequestHandler,
  customRescheduleHandler,
  directRescheduleHandler,
  submitEvaluationHandler,
  getEvaluationsHandler,
  getPanelMembersHandler,
  getShortlistedCandidatesHandler,
  getMyInterviewsHandler,
  clearAllSlotsHandler,
  sendRemindersHandler,
} = require('../../controllers/interviewController');

describe('interviewController Unit Tests', () => {
  let req;
  let res;

  beforeEach(() => {
    req = {
      body: {},
      params: {},
      query: {},
      user: null,
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // =========================================================================
  // 1. Interview Slots Handlers
  // =========================================================================
  describe('Slots handlers', () => {
    test('getSlotsHandler retrieves slots with query filters', async () => {
      req.query = { vacancyId: '5', status: 'AVAILABLE', round: 'Technical', date: '2026-12-01' };
      getAllInterviewSlots.mockResolvedValueOnce([{ id: 1, status: 'AVAILABLE' }]);

      await getSlotsHandler(req, res);

      expect(getAllInterviewSlots).toHaveBeenCalledWith({
        vacancyId: '5',
        status: 'AVAILABLE',
        round: 'Technical',
        date: '2026-12-01',
      });
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Interview slots retrieved successfully.',
        { slots: [{ id: 1, status: 'AVAILABLE' }] }
      );
    });

    test('getSlotsHandler returns 500 when model throws', async () => {
      getAllInterviewSlots.mockRejectedValueOnce(new Error('DB failure'));
      await getSlotsHandler(req, res);
      expect(errorResponse).toHaveBeenCalledWith(res, 'Failed to fetch interview slots.', 500);
    });

    test('getSlotByIdHandler returns 404 when slot is not found', async () => {
      req.params = { id: '99' };
      getInterviewSlotById.mockResolvedValueOnce(null);

      await getSlotByIdHandler(req, res);

      expect(errorResponse).toHaveBeenCalledWith(res, 'Interview slot not found.', 404);
    });

    test('getSlotByIdHandler returns 200 when slot is found', async () => {
      req.params = { id: '4' };
      getInterviewSlotById.mockResolvedValueOnce({ id: 4, round: 'Technical Interview' });

      await getSlotByIdHandler(req, res);

      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Interview slot retrieved successfully.',
        { slot: { id: 4, round: 'Technical Interview' } }
      );
    });

    test('createSlotHandler returns 400 when interviewDate is missing', async () => {
      req.body = { round: 'Technical Interview' };
      await createSlotHandler(req, res);
      expect(errorResponse).toHaveBeenCalledWith(res, 'Interview date is required.', 400);
      expect(createInterviewSlot).not.toHaveBeenCalled();
    });

    test('createSlotHandler creates slot and returns 201', async () => {
      req.body = { interviewDate: '2026-12-02', round: 'Technical Interview' };
      createInterviewSlot.mockResolvedValueOnce({ id: 10, interviewDate: '2026-12-02' });

      await createSlotHandler(req, res);

      expect(createInterviewSlot).toHaveBeenCalledWith(req.body);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Interview slot created successfully.',
        { slot: { id: 10, interviewDate: '2026-12-02' } },
        201
      );
    });

    test('bulkCreateSlotsHandler returns 400 when slots array is empty or missing', async () => {
      req.body = { slots: [] };
      await bulkCreateSlotsHandler(req, res);
      expect(errorResponse).toHaveBeenCalledWith(res, 'An array of slots is required.', 400);
      expect(bulkCreateInterviewSlots).not.toHaveBeenCalled();
    });

    test('bulkCreateSlotsHandler creates multiple slots and returns 201', async () => {
      const payload = [
        { interviewDate: '2026-12-03', startTime: '09:00 AM' },
        { interviewDate: '2026-12-03', startTime: '10:00 AM' },
      ];
      req.body = { slots: payload };
      bulkCreateInterviewSlots.mockResolvedValueOnce([{ id: 1 }, { id: 2 }]);

      await bulkCreateSlotsHandler(req, res);

      expect(bulkCreateInterviewSlots).toHaveBeenCalledWith(payload);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Interview slots created successfully.',
        { slots: [{ id: 1 }, { id: 2 }] },
        201
      );
    });

    test('updateSlotHandler returns 404 when slot does not exist', async () => {
      req.params = { id: '55' };
      req.body = { capacity: 3 };
      updateInterviewSlot.mockResolvedValueOnce(null);

      await updateSlotHandler(req, res);

      expect(errorResponse).toHaveBeenCalledWith(res, 'Interview slot not found.', 404);
    });

    test('updateSlotHandler updates slot and returns 200', async () => {
      req.params = { id: '5' };
      req.body = { capacity: 3 };
      updateInterviewSlot.mockResolvedValueOnce({ id: 5, capacity: 3 });

      await updateSlotHandler(req, res);

      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Interview slot updated successfully.',
        { slot: { id: 5, capacity: 3 } }
      );
    });

    test('deleteSlotHandler returns 404 when not found and 200 when deleted', async () => {
      req.params = { id: '999' };
      deleteInterviewSlot.mockResolvedValueOnce(false);
      await deleteSlotHandler(req, res);
      expect(errorResponse).toHaveBeenCalledWith(res, 'Interview slot not found.', 404);

      req.params = { id: '5' };
      deleteInterviewSlot.mockResolvedValueOnce(true);
      await deleteSlotHandler(req, res);
      expect(successResponse).toHaveBeenCalledWith(res, 'Interview slot deleted successfully.');
    });

    test('clearAllSlotsHandler clears tables and returns 200', async () => {
      clearAllInterviewData.mockResolvedValueOnce({ success: true, message: 'All interview data cleared successfully.' });
      await clearAllSlotsHandler(req, res);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'All interview data cleared successfully.',
        { success: true, message: 'All interview data cleared successfully.' }
      );
    });
  });

  // =========================================================================
  // 2. Candidate Allocation Handlers
  // =========================================================================
  describe('Allocation handlers', () => {
    test('allocateCandidateHandler returns 400 when slotId is missing', async () => {
      req.body = { name: 'Alice Fernando' };
      await allocateCandidateHandler(req, res);
      expect(errorResponse).toHaveBeenCalledWith(res, 'Slot ID is required.', 400);
    });

    test('allocateCandidateHandler allocates using params.slotId or body.slotId', async () => {
      req.params = { slotId: '4' };
      req.body = { name: 'Alice Fernando' };
      allocateCandidateToSlot.mockResolvedValueOnce({ allocation: { id: 1 }, slot: { id: 4 } });

      await allocateCandidateHandler(req, res);

      expect(allocateCandidateToSlot).toHaveBeenCalledWith('4', req.body);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Candidate allocated successfully.',
        { allocation: { id: 1 }, slot: { id: 4 } }
      );
    });

    test('getAllocationsHandler returns allocations list', async () => {
      getAllAllocations.mockResolvedValueOnce([{ id: 1, candidateName: 'Alice Fernando' }]);
      await getAllocationsHandler(req, res);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Allocations retrieved successfully.',
        { allocations: [{ id: 1, candidateName: 'Alice Fernando' }] }
      );
    });

    test('deleteAllocationHandler removes candidate allocation', async () => {
      req.params = { id: 'APP-001' };
      deleteAllocation.mockResolvedValueOnce({ slot_id: 4 });
      await deleteAllocationHandler(req, res);
      expect(deleteAllocation).toHaveBeenCalledWith('APP-001');
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Allocation removed successfully.',
        { slot_id: 4 }
      );
    });

    test('resetAllocationsHandler resets all allocations', async () => {
      resetAllAllocations.mockResolvedValueOnce({ success: true });
      await resetAllocationsHandler(req, res);
      expect(successResponse).toHaveBeenCalledWith(res, 'All allocations reset successfully.');
    });

    test('autoAllocateHandler returns 400 when candidates list is empty', async () => {
      req.body = { candidates: [] };
      await autoAllocateHandler(req, res);
      expect(errorResponse).toHaveBeenCalledWith(res, 'Candidates list is required for auto-allocation.', 400);
    });

    test('autoAllocateHandler runs auto-allocation for valid candidates', async () => {
      const cands = [{ id: 'APP-004', name: 'Dinesh' }];
      req.body = { candidates: cands };
      autoAllocateCandidates.mockResolvedValueOnce([{ allocation: { candidate_name: 'Dinesh' } }]);

      await autoAllocateHandler(req, res);

      expect(autoAllocateCandidates).toHaveBeenCalledWith(cands);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Candidates auto-allocated successfully.',
        { allocations: [{ allocation: { candidate_name: 'Dinesh' } }] }
      );
    });
  });

  // =========================================================================
  // 3. Reschedule & Direct Reschedule Handlers
  // =========================================================================
  describe('Reschedule handlers', () => {
    test('getRescheduleRequestsHandler retrieves requests list', async () => {
      getAllRescheduleRequests.mockResolvedValueOnce([{ id: 1, status: 'PENDING' }]);
      await getRescheduleRequestsHandler(req, res);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Reschedule requests retrieved successfully.',
        { requests: [{ id: 1, status: 'PENDING' }] }
      );
    });

    test('createRescheduleRequestHandler validates reasonCategory and returns 201', async () => {
      req.body = { slotId: 2 };
      await createRescheduleRequestHandler(req, res);
      expect(errorResponse).toHaveBeenCalledWith(res, 'Reason category is required.', 400);

      req.body = { slotId: 2, reasonCategory: 'Schedule Conflict' };
      createRescheduleRequest.mockResolvedValueOnce({ id: 3, status: 'PENDING' });
      await createRescheduleRequestHandler(req, res);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Reschedule request submitted successfully.',
        { request: { id: 3, status: 'PENDING' } },
        201
      );
    });

    test('approveRescheduleRequestHandler approves request and forwards notes', async () => {
      req.params = { id: '1' };
      req.body = { selectedProposedSlot: { date: '2026-12-10' }, recruiterNotes: 'Approved' };
      approveRescheduleRequest.mockResolvedValueOnce({ success: true, message: 'Reschedule request approved.' });

      await approveRescheduleRequestHandler(req, res);

      expect(approveRescheduleRequest).toHaveBeenCalledWith('1', { date: '2026-12-10' }, 'Approved');
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Reschedule request approved.',
        { success: true, message: 'Reschedule request approved.' }
      );
    });

    test('rejectRescheduleRequestHandler rejects request and forwards reason', async () => {
      req.params = { id: '1' };
      req.body = { rejectionReason: 'Conflict resolved' };
      rejectRescheduleRequest.mockResolvedValueOnce({ success: true, message: 'Reschedule request rejected.' });

      await rejectRescheduleRequestHandler(req, res);

      expect(rejectRescheduleRequest).toHaveBeenCalledWith('1', 'Conflict resolved');
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Reschedule request rejected.',
        { success: true, message: 'Reschedule request rejected.' }
      );
    });

    test('customRescheduleHandler applies custom reschedule slot', async () => {
      req.params = { id: '1' };
      req.body = { customSlotData: { date: '2026-12-12' }, notes: 'Updated timing' };
      customRescheduleSlot.mockResolvedValueOnce({ success: true, message: 'Slot rescheduled successfully with custom timing.' });

      await customRescheduleHandler(req, res);

      expect(customRescheduleSlot).toHaveBeenCalledWith('1', { date: '2026-12-12' }, 'Updated timing');
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Slot rescheduled successfully with custom timing.',
        { success: true, message: 'Slot rescheduled successfully with custom timing.' }
      );
    });

    test('directRescheduleHandler processes direct system reschedule and handles errors', async () => {
      req.body = {
        slotId: 'SLOT-101',
        candidateId: 'APP-001',
        newDate: '2026-12-05',
        newStartTime: '02:00 PM',
        newEndTime: '03:00 PM',
      };
      directRescheduleInterview.mockResolvedValueOnce({
        success: true,
        message: 'Interview rescheduled directly through system successfully.',
      });

      await directRescheduleHandler(req, res);

      expect(directRescheduleInterview).toHaveBeenCalledWith(req.body);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Interview rescheduled directly through system successfully.',
        { success: true, message: 'Interview rescheduled directly through system successfully.' }
      );

      directRescheduleInterview.mockRejectedValueOnce(new Error('Invalid target slot'));
      await directRescheduleHandler(req, res);
      expect(errorResponse).toHaveBeenCalledWith(res, 'Invalid target slot', 500);
    });
  });

  // =========================================================================
  // 4. Evaluations, Panel Members & Automated Reminders Handlers
  // =========================================================================
  describe('Evaluations, Panel Members & Reminders handlers', () => {
    test('submitEvaluationHandler validates slotId and submits evaluation', async () => {
      req.body = { recommendation: 'HIRE' };
      await submitEvaluationHandler(req, res);
      expect(errorResponse).toHaveBeenCalledWith(res, 'Slot ID is required.', 400);

      req.body = { slotId: 4, recommendation: 'HIRE', score: 5 };
      submitInterviewEvaluation.mockResolvedValueOnce({ id: 9, slot_id: 4, recommendation: 'HIRE' });

      await submitEvaluationHandler(req, res);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Evaluation submitted successfully.',
        { evaluation: { id: 9, slot_id: 4, recommendation: 'HIRE' } },
        201
      );
    });

    test('getEvaluationsHandler returns all evaluations', async () => {
      getAllEvaluations.mockResolvedValueOnce([{ id: 1, recommendation: 'HIRE' }]);
      await getEvaluationsHandler(req, res);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Evaluations retrieved successfully.',
        { evaluations: [{ id: 1, recommendation: 'HIRE' }] }
      );
    });

    test('getPanelMembersHandler returns panel member list', async () => {
      getPanelMemberList.mockResolvedValueOnce([{ id: 'pm-1', name: 'Saman Tech' }]);
      await getPanelMembersHandler(req, res);
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Panel members retrieved successfully.',
        { panelMembers: [{ id: 'pm-1', name: 'Saman Tech' }] }
      );
    });

    test('sendRemindersHandler dispatches automated reminder email and log for candidate and panel', async () => {
      sendInterviewReminderEmail.mockResolvedValueOnce({
        delivered: true,
        mode: 'smtp',
        recipients: ['alice@example.com', 'saman.tech@company.com', 'nirosha.hr@company.com'],
      });

      req.body = {
        slotId: 4,
        candidateId: 'APP-001',
        candidateName: 'Alice Fernando',
        candidateEmail: 'alice@example.com',
        panelEmails: ['saman.tech@company.com', 'nirosha.hr@company.com'],
        type: '24h',
        reminderMethod: 'both',
        jobPosition: 'Senior Software Engineer',
        interviewDate: '2026-12-15',
        startTime: '09:00 AM',
        endTime: '10:00 AM',
      };

      await sendRemindersHandler(req, res);

      expect(sendInterviewReminderEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          candidateEmail: 'alice@example.com',
          candidateName: 'Alice Fernando',
          panelEmails: ['saman.tech@company.com', 'nirosha.hr@company.com'],
          type: '24h',
          jobPosition: 'Senior Software Engineer',
        })
      );
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Automated 24h interview reminder successfully dispatched to candidate (alice@example.com) and panel members (saman.tech@company.com, nirosha.hr@company.com)!',
        expect.objectContaining({
          reminder: expect.objectContaining({
            slotId: 4,
            candidateEmail: 'alice@example.com',
            type: '24h',
            reminderMethod: 'both',
            deliveryMode: 'smtp',
            emailDelivered: true,
            status: 'SENT',
          }),
        })
      );
    });

    test('sendRemindersHandler skips SMTP email when reminderMethod is google_calendar only', async () => {
      req.body = {
        slotId: 4,
        candidateEmail: 'alice@example.com',
        panelEmails: 'saman.tech@company.com',
        type: '1h',
        reminderMethod: 'google_calendar',
      };

      await sendRemindersHandler(req, res);

      expect(sendInterviewReminderEmail).not.toHaveBeenCalled();
      expect(successResponse).toHaveBeenCalledWith(
        res,
        expect.any(String),
        expect.objectContaining({
          reminder: expect.objectContaining({
            reminderMethod: 'google_calendar',
            deliveryMode: 'calendar-only',
            emailDelivered: false,
            status: 'SENT',
          }),
        })
      );
    });

    test('sendRemindersHandler returns 500 when email dispatch fails unexpectedly', async () => {
      sendInterviewReminderEmail.mockRejectedValueOnce(new Error('SMTP connection timeout'));
      req.body = {
        candidateEmail: 'alice@example.com',
        panelEmails: 'saman.tech@company.com',
        reminderMethod: 'email',
      };

      await sendRemindersHandler(req, res);

      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'Failed to dispatch interview reminder.',
        500
      );
    });

    test('getShortlistedCandidatesHandler forwards position filter and returns candidates', async () => {
      const mockCandidates = [{ id: 'APP-015', name: 'Nethmi Perera', score: 88 }];
      getShortlistedCandidates.mockResolvedValueOnce(mockCandidates);
      req.query = { position: 'Senior Software Engineer' };

      await getShortlistedCandidatesHandler(req, res);

      expect(getShortlistedCandidates).toHaveBeenCalledWith({
        position: 'Senior Software Engineer',
      });
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Shortlisted candidates retrieved successfully.',
        { candidates: mockCandidates }
      );
    });

    test('getMyInterviewsHandler validates email and returns candidate interviews from auth user', async () => {
      req.user = null;
      req.query = {};
      await getMyInterviewsHandler(req, res);
      expect(errorResponse).toHaveBeenCalledWith(
        res,
        'Candidate email is required to retrieve scheduled interviews.',
        400
      );

      jest.clearAllMocks();
      const mockInterviews = [{ slotId: 4, candidateEmail: 'alice@example.com' }];
      getCandidateInterviews.mockResolvedValueOnce(mockInterviews);
      req.user = { email: 'alice@example.com' };

      await getMyInterviewsHandler(req, res);
      expect(getCandidateInterviews).toHaveBeenCalledWith('alice@example.com');
      expect(successResponse).toHaveBeenCalledWith(
        res,
        'Candidate interviews retrieved successfully.',
        { interviews: mockInterviews }
      );
    });
  });
});
