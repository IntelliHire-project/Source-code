import apiInstance from '../api/apiInstance';
import {
  fetchInterviewSlots,
  fetchInterviewSlotById,
  createInterviewSlot,
  bulkCreateInterviewSlots,
  updateInterviewSlot,
  deleteInterviewSlot,
  allocateCandidate,
  fetchAllocations,
  autoAllocateCandidates,
  deleteAllocation,
  resetAllocations,
  fetchRescheduleRequests,
  createRescheduleRequest,
  approveRescheduleRequestApi,
  rejectRescheduleRequestApi,
  customRescheduleSlotApi,
  submitEvaluationApi,
  fetchEvaluations,
  fetchPanelMembers,
  sendInterviewRemindersApi,
  directRescheduleInterviewApi,
  fetchShortlistedCandidates,
  fetchMyInterviews,
} from '../api/interviewApi';

jest.mock('../api/apiInstance', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

describe('interviewApi Unit Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // =========================================================================
  // 1. Interview Slots API
  // =========================================================================
  test('fetchInterviewSlots sends GET to /interviews/slots with params', async () => {
    const params = { status: 'AVAILABLE', vacancyId: 10 };
    apiInstance.get.mockResolvedValueOnce({ data: { working: true, slots: [] } });

    const res = await fetchInterviewSlots(params);

    expect(apiInstance.get).toHaveBeenCalledWith('/interviews/slots', { params });
    expect(res).toEqual({ working: true, slots: [] });
  });

  test('fetchInterviewSlotById sends GET to /interviews/slots/:id', async () => {
    apiInstance.get.mockResolvedValueOnce({ data: { working: true, slot: { id: 4 } } });

    const res = await fetchInterviewSlotById(4);

    expect(apiInstance.get).toHaveBeenCalledWith('/interviews/slots/4');
    expect(res).toEqual({ working: true, slot: { id: 4 } });
  });

  test('createInterviewSlot sends POST to /interviews/slots with slotData', async () => {
    const payload = { interviewDate: '2026-12-01', startTime: '10:00 AM' };
    apiInstance.post.mockResolvedValueOnce({ data: { working: true, slot: { id: 12 } } });

    const res = await createInterviewSlot(payload);

    expect(apiInstance.post).toHaveBeenCalledWith('/interviews/slots', payload);
    expect(res.slot.id).toBe(12);
  });

  test('bulkCreateInterviewSlots sends POST to /interviews/slots/bulk', async () => {
    const slots = [{ interviewDate: '2026-12-02', startTime: '09:00 AM' }];
    apiInstance.post.mockResolvedValueOnce({ data: { working: true, slots } });

    const res = await bulkCreateInterviewSlots(slots);

    expect(apiInstance.post).toHaveBeenCalledWith('/interviews/slots/bulk', { slots });
    expect(res.slots).toEqual(slots);
  });

  test('updateInterviewSlot sends PUT to /interviews/slots/:id', async () => {
    const updates = { capacity: 5 };
    apiInstance.put.mockResolvedValueOnce({ data: { working: true, slot: { id: 4, capacity: 5 } } });

    const res = await updateInterviewSlot(4, updates);

    expect(apiInstance.put).toHaveBeenCalledWith('/interviews/slots/4', updates);
    expect(res.slot.capacity).toBe(5);
  });

  test('deleteInterviewSlot sends DELETE to /interviews/slots/:id', async () => {
    apiInstance.delete.mockResolvedValueOnce({ data: { working: true } });

    const res = await deleteInterviewSlot(4);

    expect(apiInstance.delete).toHaveBeenCalledWith('/interviews/slots/4');
    expect(res.working).toBe(true);
  });

  // =========================================================================
  // 2. Allocations API
  // =========================================================================
  test('allocateCandidate sends POST to /interviews/slots/:slotId/allocate', async () => {
    const candidateData = { id: 'APP-001', name: 'Alice Fernando' };
    apiInstance.post.mockResolvedValueOnce({ data: { working: true } });

    await allocateCandidate(4, candidateData);

    expect(apiInstance.post).toHaveBeenCalledWith('/interviews/slots/4/allocate', candidateData);
  });

  test('fetchAllocations sends GET to /interviews/allocations', async () => {
    apiInstance.get.mockResolvedValueOnce({ data: { working: true, allocations: [] } });

    const res = await fetchAllocations();

    expect(apiInstance.get).toHaveBeenCalledWith('/interviews/allocations');
    expect(res.allocations).toEqual([]);
  });

  test('autoAllocateCandidates sends POST to /interviews/auto-allocate', async () => {
    const candidates = [{ id: 'APP-004', name: 'Dinesh' }];
    apiInstance.post.mockResolvedValueOnce({ data: { working: true, allocations: [] } });

    await autoAllocateCandidates(candidates);

    expect(apiInstance.post).toHaveBeenCalledWith('/interviews/auto-allocate', { candidates });
  });

  test('deleteAllocation sends DELETE to /interviews/allocations/:id', async () => {
    apiInstance.delete.mockResolvedValueOnce({ data: { working: true } });

    await deleteAllocation('APP-001');

    expect(apiInstance.delete).toHaveBeenCalledWith('/interviews/allocations/APP-001');
  });

  test('resetAllocations sends DELETE to /interviews/allocations-reset', async () => {
    apiInstance.delete.mockResolvedValueOnce({ data: { working: true } });

    await resetAllocations();

    expect(apiInstance.delete).toHaveBeenCalledWith('/interviews/allocations-reset');
  });

  // =========================================================================
  // 3. Reschedule & Direct Reschedule API
  // =========================================================================
  test('fetchRescheduleRequests sends GET to /interviews/reschedule-requests', async () => {
    apiInstance.get.mockResolvedValueOnce({ data: { working: true, requests: [] } });

    await fetchRescheduleRequests();

    expect(apiInstance.get).toHaveBeenCalledWith('/interviews/reschedule-requests');
  });

  test('createRescheduleRequest sends POST to /interviews/reschedule-requests', async () => {
    const reqData = { slotId: 2, reasonCategory: 'Conflict' };
    apiInstance.post.mockResolvedValueOnce({ data: { working: true } });

    await createRescheduleRequest(reqData);

    expect(apiInstance.post).toHaveBeenCalledWith('/interviews/reschedule-requests', reqData);
  });

  test('approveRescheduleRequestApi sends PUT to /interviews/reschedule-requests/:id/approve', async () => {
    const payload = { selectedProposedSlot: { date: '2026-12-10' }, recruiterNotes: 'OK' };
    apiInstance.put.mockResolvedValueOnce({ data: { working: true } });

    await approveRescheduleRequestApi(1, payload);

    expect(apiInstance.put).toHaveBeenCalledWith('/interviews/reschedule-requests/1/approve', payload);
  });

  test('rejectRescheduleRequestApi sends PUT to /interviews/reschedule-requests/:id/reject', async () => {
    const payload = { rejectionReason: 'Slot stays' };
    apiInstance.put.mockResolvedValueOnce({ data: { working: true } });

    await rejectRescheduleRequestApi(1, payload);

    expect(apiInstance.put).toHaveBeenCalledWith('/interviews/reschedule-requests/1/reject', payload);
  });

  test('customRescheduleSlotApi sends PUT to /interviews/reschedule-requests/:id/custom', async () => {
    const payload = { customSlotData: { date: '2026-12-12' }, notes: 'Updated' };
    apiInstance.put.mockResolvedValueOnce({ data: { working: true } });

    await customRescheduleSlotApi(1, payload);

    expect(apiInstance.put).toHaveBeenCalledWith('/interviews/reschedule-requests/1/custom', payload);
  });

  test('directRescheduleInterviewApi sends POST to /interviews/reschedule-direct', async () => {
    const payload = { candidateId: 'APP-001', newDate: '2026-12-08', newStartTime: '02:00 PM', newEndTime: '03:00 PM' };
    apiInstance.post.mockResolvedValueOnce({ data: { working: true, success: true } });

    const res = await directRescheduleInterviewApi(payload);

    expect(apiInstance.post).toHaveBeenCalledWith('/interviews/reschedule-direct', payload);
    expect(res.success).toBe(true);
  });

  // =========================================================================
  // 4. Evaluations, Panel Members & Automated Reminders API
  // =========================================================================
  test('submitEvaluationApi sends POST to /interviews/evaluations', async () => {
    const evalData = { slotId: 4, recommendation: 'HIRE' };
    apiInstance.post.mockResolvedValueOnce({ data: { working: true } });

    await submitEvaluationApi(evalData);

    expect(apiInstance.post).toHaveBeenCalledWith('/interviews/evaluations', evalData);
  });

  test('fetchEvaluations sends GET to /interviews/evaluations', async () => {
    apiInstance.get.mockResolvedValueOnce({ data: { working: true, evaluations: [] } });

    await fetchEvaluations();

    expect(apiInstance.get).toHaveBeenCalledWith('/interviews/evaluations');
  });

  test('fetchPanelMembers sends GET to /interviews/panel-members', async () => {
    apiInstance.get.mockResolvedValueOnce({ data: { working: true, panelMembers: [] } });

    await fetchPanelMembers();

    expect(apiInstance.get).toHaveBeenCalledWith('/interviews/panel-members');
  });

  test('sendInterviewRemindersApi sends POST to /interviews/reminders/send', async () => {
    const payload = { candidateEmail: 'alice@example.com', type: '24h' };
    apiInstance.post.mockResolvedValueOnce({ data: { working: true } });

    await sendInterviewRemindersApi(payload);

    expect(apiInstance.post).toHaveBeenCalledWith('/interviews/reminders/send', payload);
  });

  test('fetchShortlistedCandidates sends GET to /interviews/shortlisted-candidates with params', async () => {
    const params = { position: 'Senior Software Engineer' };
    apiInstance.get.mockResolvedValueOnce({ data: { working: true, candidates: [] } });

    const res = await fetchShortlistedCandidates(params);

    expect(apiInstance.get).toHaveBeenCalledWith('/interviews/shortlisted-candidates', { params });
    expect(res).toEqual({ working: true, candidates: [] });
  });

  test('fetchMyInterviews sends GET to /interviews/my-interviews with optional email param', async () => {
    const params = { email: 'alice@example.com' };
    apiInstance.get.mockResolvedValueOnce({ data: { working: true, interviews: [] } });

    const res = await fetchMyInterviews(params);

    expect(apiInstance.get).toHaveBeenCalledWith('/interviews/my-interviews', { params });
    expect(res).toEqual({ working: true, interviews: [] });
  });
});
