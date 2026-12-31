jest.mock('../../config/db', () => ({
  query: jest.fn(),
}));

const db = require('../../config/db');
const {
  DEFAULT_PANEL_MEMBERS,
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

describe('interviewModel Unit Tests', () => {
  beforeEach(() => {
    db.query.mockReset();
    jest.clearAllMocks();
  });

  // =========================================================================
  // 1. Panel Members & Availability Rules
  // =========================================================================
  describe('getPanelMemberList & DEFAULT_PANEL_MEMBERS', () => {
    test('returns default panel members with working hours and daily limits', async () => {
      const members = await getPanelMemberList();

      expect(Array.isArray(members)).toBe(true);
      expect(members).toHaveLength(4);
      expect(members).toEqual(DEFAULT_PANEL_MEMBERS);

      members.forEach((member) => {
        expect(member.availableHours).toBe('09:00 AM – 05:00 PM');
        expect(member.workingDays).toEqual([
          'Monday',
          'Tuesday',
          'Wednesday',
          'Thursday',
          'Friday',
        ]);
        expect(member.maxDailyInterviews).toBeGreaterThanOrEqual(4);
        expect(member.status).toBe('AVAILABLE');
      });
    });
  });

  // =========================================================================
  // 2. Interview Slots Retrieval & Filtering
  // =========================================================================
  describe('getAllInterviewSlots', () => {
    test('applies filters and formats rows with candidate and evaluation metadata', async () => {
      db.query
        // seedInitialSlotsIfEmpty check
        .mockResolvedValueOnce({ rows: [{ count: '5' }] })
        // actual slots query
        .mockResolvedValueOnce({
          rows: [
            {
              id: 1,
              vacancy_id: 10,
              job_position: 'Senior Software Engineer',
              round: 'Technical Interview',
              interview_date: '2026-12-01',
              start_time: '10:00 AM',
              end_time: '11:00 AM',
              interview_type: 'Online',
              status: 'SCHEDULED',
              meeting_location: 'https://meet.google.com/new',
              capacity: 1,
              booked_count: 1,
              panel_name: 'Panel A (Technical Leads)',
              additional_notes: 'Bring portfolio',
              candidate_app_id: 'APP-001',
              candidate_name: 'Alice Fernando',
              candidate_email: 'alice@example.com',
              candidate_avatar: 'avatar.jpg',
              match_score: '88.5',
              eval_id: 7,
              eval_score: 5,
              tech_skills: 5,
              comm_skills: 4,
              problem_solving: 5,
              teamwork: 5,
              overall_rating: '4.8',
              eval_recommendation: 'HIRE',
              eval_strengths: 'Strong React',
              eval_improvements: 'None',
              evaluated_by: 'Saman Tech',
              eval_submitted_at: '2026-12-01',
              created_at: '2026-11-20T00:00:00.000Z',
              updated_at: '2026-11-20T00:00:00.000Z',
            },
          ],
        });

      const slots = await getAllInterviewSlots({
        vacancyId: 10,
        status: 'SCHEDULED',
        round: 'Technical Interview',
        date: '2026-12-01',
      });

      expect(db.query).toHaveBeenCalledTimes(2);
      const [sql, params] = db.query.mock.calls[1];
      expect(sql).toContain('WHERE s.vacancy_id = $1 AND s.status = $2 AND s.round = $3 AND s.interview_date = $4');
      expect(params).toEqual([10, 'SCHEDULED', 'Technical Interview', '2026-12-01']);

      expect(slots).toHaveLength(1);
      expect(slots[0]).toMatchObject({
        id: 1,
        vacancyId: 10,
        jobPosition: 'Senior Software Engineer',
        interviewDate: '2026-12-01',
        displayDate: '01 Dec 2026',
        startTime: '10:00 AM',
        endTime: '11:00 AM',
        status: 'SCHEDULED',
        bookedCount: 1,
        panelName: 'Panel A (Technical Leads)',
        panelMember: expect.objectContaining({ name: 'Saman Tech' }),
        candidate: {
          id: 'APP-001',
          name: 'Alice Fernando',
          email: 'alice@example.com',
          avatar: 'avatar.jpg',
          matchScore: 88.5,
        },
        evaluation: expect.objectContaining({
          id: 7,
          recommendation: 'HIRE',
          overallRating: 4.8,
          evaluatedBy: 'Saman Tech',
        }),
      });
    });

    test('maps Panel B and Panel C evaluators correctly', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ count: '2' }] })
        .mockResolvedValueOnce({
          rows: [
            {
              id: 2,
              panel_name: 'Panel B (Product & Design)',
              interview_date: '2026-12-02',
            },
            {
              id: 3,
              panel_name: 'Panel C (Cloud)',
              interview_date: '2026-12-03',
            },
          ],
        });

      const slots = await getAllInterviewSlots();
      expect(slots[0].panelMember.name).toBe('Dilhani Wickramasinghe');
      expect(slots[1].panelMember.name).toBe('Ruwan Bandara');
    });
  });

  describe('getInterviewSlotById', () => {
    test('returns formatted slot when found', async () => {
      db.query.mockResolvedValueOnce({
        rows: [
          {
            id: 4,
            job_position: 'Backend Engineer',
            round: 'System Design',
            interview_date: '2026-12-04',
            start_time: '02:00 PM',
            end_time: '03:00 PM',
            interview_type: 'Physical',
            status: 'AVAILABLE',
          },
        ],
      });

      const slot = await getInterviewSlotById(4);
      expect(db.query).toHaveBeenCalledWith(expect.stringContaining('WHERE s.id = $1'), [4]);
      expect(slot).toMatchObject({
        id: 4,
        jobPosition: 'Backend Engineer',
        interviewDate: '2026-12-04',
        displayDate: '04 Dec 2026',
        status: 'AVAILABLE',
      });
    });

    test('returns null when slot does not exist', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });
      const slot = await getInterviewSlotById(999);
      expect(slot).toBeNull();
    });
  });

  // =========================================================================
  // 3. Slot Creation, Bulk Creation, Update & Delete
  // =========================================================================
  describe('createInterviewSlot & bulkCreateInterviewSlots', () => {
    test('creates an AVAILABLE slot when no candidate is provided', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ id: 12 }] })
        .mockResolvedValueOnce({
          rows: [
            {
              id: 12,
              job_position: 'Senior Software Engineer',
              interview_date: '2026-12-05',
              status: 'AVAILABLE',
              booked_count: 0,
            },
          ],
        });

      const created = await createInterviewSlot({
        interviewDate: '2026-12-05',
        startTime: '09:00 AM',
        endTime: '10:00 AM',
      });

      expect(db.query).toHaveBeenNthCalledWith(
        1,
        expect.stringContaining('INSERT INTO interview_slots'),
        expect.arrayContaining(['2026-12-05', '09:00 AM', '10:00 AM', 'AVAILABLE', 0])
      );
      expect(created.id).toBe(12);
      expect(created.status).toBe('AVAILABLE');
      expect(created.allowDirectReschedule).toBe(true);
      expect(created.rescheduleNoticeHours).toBe('24');
    });

    test('persists custom rescheduling policy settings on slot creation', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ id: 14 }] })
        .mockResolvedValueOnce({
          rows: [
            {
              id: 14,
              interview_date: '2026-12-08',
              status: 'AVAILABLE',
              allow_direct_reschedule: false,
              reschedule_notice_hours: '48',
              max_reschedules_allowed: '1',
              auto_notify_on_reschedule: false,
            },
          ],
        });

      const created = await createInterviewSlot({
        interviewDate: '2026-12-08',
        allowDirectReschedule: false,
        rescheduleNoticeHours: '48',
        maxReschedulesAllowed: '1',
        autoNotifyOnReschedule: false,
      });

      expect(db.query).toHaveBeenNthCalledWith(
        1,
        expect.stringContaining('allow_direct_reschedule'),
        expect.arrayContaining([false, '48', '1', false])
      );
      expect(created).toMatchObject({
        id: 14,
        allowDirectReschedule: false,
        rescheduleNoticeHours: '48',
        maxReschedulesAllowed: '1',
        autoNotifyOnReschedule: false,
      });
    });

    test('inserts candidate allocation and sets status SCHEDULED when candidate is assigned', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ id: 15 }] })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({
          rows: [
            {
              id: 15,
              interview_date: '2026-12-06',
              status: 'SCHEDULED',
              booked_count: 1,
              candidate_app_id: 'APP-004',
              candidate_name: 'Dinesh Mendis',
            },
          ],
        });

      const created = await createInterviewSlot({
        interviewDate: '2026-12-06',
        candidate: { id: 'APP-004', name: 'Dinesh Mendis', email: 'dinesh@example.com', score: 76 },
      });

      expect(db.query).toHaveBeenNthCalledWith(
        2,
        expect.stringContaining('DELETE FROM interview_allocations'),
        ['APP-004', 'Dinesh Mendis']
      );
      expect(db.query).toHaveBeenNthCalledWith(
        3,
        expect.stringContaining('INSERT INTO interview_allocations'),
        [15, 'APP-004', 'Dinesh Mendis', 'dinesh@example.com', '', 76]
      );
      expect(created.candidate.name).toBe('Dinesh Mendis');
    });

    test('bulkCreateInterviewSlots creates all provided slots sequentially', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ id: 21 }] })
        .mockResolvedValueOnce({ rows: [{ id: 21, interview_date: '2026-12-07' }] })
        .mockResolvedValueOnce({ rows: [{ id: 22 }] })
        .mockResolvedValueOnce({ rows: [{ id: 22, interview_date: '2026-12-07' }] });

      const result = await bulkCreateInterviewSlots([
        { interviewDate: '2026-12-07', startTime: '09:00 AM', endTime: '09:45 AM' },
        { interviewDate: '2026-12-07', startTime: '10:00 AM', endTime: '10:45 AM' },
      ]);

      expect(result).toHaveLength(2);
      expect(result.map((s) => s.id)).toEqual([21, 22]);
    });
  });

  describe('updateInterviewSlot & deleteInterviewSlot', () => {
    test('returns null when updating a non-existent slot', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });
      const res = await updateInterviewSlot(999, { startTime: '11:00 AM' });
      expect(res).toBeNull();
    });

    test('updates slot fields and clears candidate allocation when candidate is set to null', async () => {
      db.query
        // getInterviewSlotById existing
        .mockResolvedValueOnce({
          rows: [
            {
              id: 5,
              job_position: 'Backend Engineer',
              round: 'Technical',
              interview_date: '2026-12-08',
              start_time: '09:00 AM',
              end_time: '10:00 AM',
              interview_type: 'Online',
              status: 'SCHEDULED',
              meeting_location: 'https://meet.google.com/new',
              capacity: 2,
              panel_name: 'Panel A',
              additional_notes: '',
            },
          ],
        })
        .mockResolvedValueOnce({ rowCount: 1 }) // UPDATE interview_slots
        .mockResolvedValueOnce({ rowCount: 1 }) // DELETE allocation
        .mockResolvedValueOnce({ rowCount: 1 }) // reset AVAILABLE
        .mockResolvedValueOnce({
          rows: [
            {
              id: 5,
              job_position: 'Backend Engineer',
              interview_date: '2026-12-08',
              status: 'AVAILABLE',
              capacity: 4,
            },
          ],
        });

      const updated = await updateInterviewSlot(5, { capacity: 4, candidate: null });

      expect(db.query).toHaveBeenNthCalledWith(
        3,
        'DELETE FROM interview_allocations WHERE slot_id = $1',
        [5]
      );
      expect(updated.capacity).toBe(4);
      expect(updated.status).toBe('AVAILABLE');
    });

    test('deleteInterviewSlot returns boolean based on deleted rowCount', async () => {
      db.query.mockResolvedValueOnce({ rowCount: 1 });
      await expect(deleteInterviewSlot(5)).resolves.toBe(true);

      db.query.mockResolvedValueOnce({ rowCount: 0 });
      await expect(deleteInterviewSlot(999)).resolves.toBe(false);
    });
  });

  // =========================================================================
  // 4. Candidate Allocations (Manual, Auto, Delete, Reset)
  // =========================================================================
  describe('Candidate Allocation operations', () => {
    test('allocateCandidateToSlot allocates candidate to existing slot and updates slot status', async () => {
      db.query
        .mockResolvedValueOnce({
          rows: [{ id: 8, interview_date: '2026-12-09', status: 'AVAILABLE', capacity: 2 }],
        })
        .mockResolvedValueOnce({ rowCount: 1 }) // DELETE prior alloc
        .mockResolvedValueOnce({ rows: [{ id: 50, slot_id: 8, candidate_name: 'Kamal Perera' }] }) // INSERT alloc
        .mockResolvedValueOnce({ rowCount: 1 }) // UPDATE interview_slots
        .mockResolvedValueOnce({
          rows: [{ id: 8, interview_date: '2026-12-09', status: 'SCHEDULED', booked_count: 1 }],
        });

      const res = await allocateCandidateToSlot('SLOT-8', {
        id: 'APP-002',
        name: 'Kamal Perera',
        email: 'kamal@example.com',
        score: 82,
      });

      expect(res.allocation.candidate_name).toBe('Kamal Perera');
      expect(res.slot.status).toBe('SCHEDULED');
    });

    test('getAllAllocations returns non-completed allocations with formatted dates', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ count: '1' }] })
        .mockResolvedValueOnce({
          rows: [
            {
              id: 1,
              slot_id: 4,
              candidate_app_id: 'APP-001',
              candidate_name: 'Alice Fernando',
              candidate_email: 'alice@example.com',
              match_score: '88.00',
              job_position: 'Senior Software Engineer',
              round: 'Technical Interview',
              interview_date: '2026-12-10',
              start_time: '10:00 AM',
              end_time: '11:00 AM',
              interview_type: 'Online',
              panel_name: 'Panel A (Technical Leads)',
              meeting_location: 'https://meet.google.com/new',
              status: 'ALLOCATED',
            },
          ],
        });

      const allocations = await getAllAllocations();
      expect(allocations).toHaveLength(1);
      expect(allocations[0]).toMatchObject({
        id: 1,
        slotId: 4,
        candidateId: 'APP-001',
        candidateName: 'Alice Fernando',
        interviewDate: '10 Dec 2026',
        assignedTime: '10:00 AM – 11:00 AM',
        status: 'ALLOCATED',
      });
    });

    test('deleteAllocation removes allocation and reverts slot to AVAILABLE when empty', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ slot_id: 4 }] })
        .mockResolvedValueOnce({ rows: [{ count: '0' }] })
        .mockResolvedValueOnce({ rowCount: 1 });

      const removed = await deleteAllocation('APP-001');
      expect(removed).toEqual({ slot_id: 4 });
      expect(db.query).toHaveBeenNthCalledWith(
        3,
        expect.stringContaining("SET booked_count = 0, status = 'AVAILABLE'"),
        [4]
      );
    });

    test('resetAllAllocations clears allocations table and frees non-completed slots', async () => {
      db.query
        .mockResolvedValueOnce({ rowCount: 3 })
        .mockResolvedValueOnce({ rowCount: 0 })
        .mockResolvedValueOnce({ rowCount: 3 });

      const res = await resetAllAllocations();
      expect(res).toEqual({ success: true });
      expect(db.query).toHaveBeenCalledTimes(3);
    });

    test('autoAllocateCandidates pairs candidates up to available slot count', async () => {
      db.query
        // getAllInterviewSlots({ status: 'AVAILABLE' })
        .mockResolvedValueOnce({ rows: [{ count: '1' }] })
        .mockResolvedValueOnce({
          rows: [{ id: 9, interview_date: '2026-12-11', status: 'AVAILABLE', capacity: 1 }],
        })
        // allocateCandidateToSlot(9, cand1)
        .mockResolvedValueOnce({ rows: [{ id: 9, interview_date: '2026-12-11', status: 'AVAILABLE' }] })
        .mockResolvedValueOnce({ rowCount: 0 })
        .mockResolvedValueOnce({ rows: [{ id: 60, slot_id: 9, candidate_name: 'Sanduni' }] })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ id: 9, interview_date: '2026-12-11', status: 'SCHEDULED' }] });

      const allocated = await autoAllocateCandidates([
        { id: 'APP-005', name: 'Sanduni', score: 74 },
        { id: 'APP-006', name: 'Ishara', score: 72 },
      ]);

      expect(allocated).toHaveLength(1);
      expect(allocated[0].allocation.candidate_name).toBe('Sanduni');
    });
  });

  // =========================================================================
  // 5. Reschedule Requests & Direct System Rescheduling
  // =========================================================================
  describe('Reschedule Requests & Direct Rescheduling', () => {
    test('getAllRescheduleRequests maps request records with current display dates', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ count: '1' }] })
        .mockResolvedValueOnce({
          rows: [
            {
              id: 1,
              slot_id: 2,
              requested_by: 'PANEL_MEMBER',
              reason_category: 'Schedule Conflict',
              detailed_reason: 'Urgent sync',
              proposed_slots: [{ date: '2026-12-15', startTime: '02:00 PM', endTime: '03:00 PM' }],
              status: 'PENDING',
              resolution_notes: '',
              current_interview_date: '2026-12-10',
              current_interview_time: '02:00 PM - 03:00 PM',
              panel_name: 'Nirosha HR',
              candidate_name: 'Kamal Perera',
              candidate_email: 'kamal@example.com',
            },
          ],
        });

      const reqs = await getAllRescheduleRequests();
      expect(reqs).toHaveLength(1);
      expect(reqs[0]).toMatchObject({
        id: 1,
        slotId: 2,
        currentDate: '2026-12-10',
        currentDisplayDate: '10 Dec 2026',
        status: 'PENDING',
        panelMember: expect.objectContaining({ name: 'Nirosha HR' }),
      });
    });

    test('createRescheduleRequest saves PENDING request and marks slot RESCHEDULE_REQUESTED', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ id: 10, slot_id: 3, status: 'PENDING' }] })
        .mockResolvedValueOnce({ rowCount: 1 });

      const created = await createRescheduleRequest({
        slotId: 3,
        reasonCategory: 'Urgent Meeting',
        detailedReason: 'Conflict',
        proposedSlots: [{ date: '2026-12-14', startTime: '10:00 AM', endTime: '11:00 AM' }],
      });

      expect(created.status).toBe('PENDING');
      expect(db.query).toHaveBeenNthCalledWith(
        2,
        "UPDATE interview_slots SET status = 'RESCHEDULE_REQUESTED', updated_at = NOW() WHERE id = $1",
        [3]
      );
    });

    test('approveRescheduleRequest approves request and updates target slot timing', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ id: 1, slot_id: 2, status: 'PENDING' }] })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rowCount: 1 });

      const res = await approveRescheduleRequest(
        1,
        { date: '2026-12-15', startTime: '02:00 PM', endTime: '03:00 PM' },
        'Approved by recruiter'
      );

      expect(res).toEqual({ success: true, message: 'Reschedule request approved.' });
      expect(db.query).toHaveBeenNthCalledWith(
        3,
        expect.stringContaining('UPDATE interview_slots SET'),
        ['2026-12-15', '02:00 PM', '03:00 PM', 2]
      );
    });

    test('approveRescheduleRequest throws error when no request exists', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] });

      await expect(approveRescheduleRequest(999, null)).rejects.toThrow('Reschedule request not found.');
    });

    test('rejectRescheduleRequest marks request REJECTED and restores SCHEDULED slot status', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ id: 1, slot_id: 2 }] })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rowCount: 1 });

      const res = await rejectRescheduleRequest(1, 'Panel confirmed available');
      expect(res).toEqual({ success: true, message: 'Reschedule request rejected.' });
      expect(db.query).toHaveBeenNthCalledWith(
        3,
        "UPDATE interview_slots SET status = 'SCHEDULED', updated_at = NOW() WHERE id = $1",
        [2]
      );
    });

    test('customRescheduleSlot approves request and applies custom date and timing', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ id: 1, slot_id: 2 }] })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rowCount: 1 });

      const res = await customRescheduleSlot(
        1,
        { date: '2026-12-16', startTime: '03:00 PM', endTime: '04:00 PM' },
        'Custom reschedule'
      );

      expect(res.success).toBe(true);
      expect(db.query).toHaveBeenNthCalledWith(
        3,
        expect.stringContaining('UPDATE interview_slots SET'),
        ['2026-12-16', '03:00 PM', '04:00 PM', 2]
      );
    });

    test('directRescheduleInterview moves allocation to existing DB slot and updates counts', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ id: 11, slot_id: 4 }] }) // existing alloc
        .mockResolvedValueOnce({ rows: [{ id: 9 }] }) // target slot exists
        .mockResolvedValueOnce({ rowCount: 1 }) // UPDATE interview_allocations
        .mockResolvedValueOnce({ rowCount: 1 }) // decrement old slot
        .mockResolvedValueOnce({ rowCount: 1 }); // set target slot SCHEDULED

      const res = await directRescheduleInterview({
        slotId: 'SLOT-4',
        targetSlotId: 'SLOT-9',
        candidateId: 'APP-001',
        candidateName: 'Alice Fernando',
      });

      expect(res.success).toBe(true);
      expect(db.query).toHaveBeenNthCalledWith(
        3,
        expect.stringContaining('UPDATE interview_allocations'),
        [9, 11]
      );
      expect(db.query).toHaveBeenNthCalledWith(
        4,
        expect.stringContaining('booked_count = GREATEST(0, booked_count - 1)'),
        [4]
      );
    });

    test('directRescheduleInterview updates dedicated slot cleanly in custom date/time mode', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ id: 11, slot_id: 4 }] }) // existing alloc
        .mockResolvedValueOnce({ rows: [{ id: 4 }] }) // slot exists
        .mockResolvedValueOnce({ rows: [{ cnt: '1' }] }) // exclusive slot (1 occupant)
        .mockResolvedValueOnce({ rowCount: 1 }); // UPDATE interview_slots

      const res = await directRescheduleInterview({
        slotId: 'SLOT-101',
        candidateId: 'APP-001',
        candidateName: 'Alice Fernando',
        newDate: '2026-12-02',
        newStartTime: '02:00 PM',
        newEndTime: '03:00 PM',
        reason: 'Direct custom reschedule',
      });

      expect(res.success).toBe(true);
      expect(db.query).toHaveBeenNthCalledWith(
        4,
        expect.stringContaining('UPDATE interview_slots SET'),
        ['2026-12-02', '02:00 PM', '03:00 PM', '\n[Rescheduled]: Direct custom reschedule', 4]
      );
    });

    test('directRescheduleInterview blocks locked sessions and notice-window violations', async () => {
      await expect(
        directRescheduleInterview({
          slotId: 'SLOT-4',
          allowDirectReschedule: false,
        })
      ).rejects.toMatchObject({
        statusCode: 400,
        message: 'Direct rescheduling is locked by the initial scheduling policy for this session.',
      });

      const refDate = new Date(2026, 11, 23, 10, 0, 0);
      await expect(
        directRescheduleInterview({
          slotId: 'SLOT-4',
          rescheduleNoticeHours: '48',
          currentDate: '2026-12-24',
          currentTime: '10:00 AM',
          referenceDate: refDate,
        })
      ).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining('Minimum 48h notice window required'),
      });
    });
  });

  // =========================================================================
  // 6. Evaluations & Data Cleanup
  // =========================================================================
  describe('Evaluations & clearAllInterviewData', () => {
    test('submitInterviewEvaluation stores feedback and marks slot COMPLETED', async () => {
      db.query
        .mockResolvedValueOnce({
          rows: [{ id: 1, slot_id: 4, recommendation: 'HIRE', overall_rating: 4.5 }],
        })
        .mockResolvedValueOnce({ rowCount: 1 });

      const ev = await submitInterviewEvaluation({
        slotId: 4,
        score: 5,
        overallRating: 4.5,
        recommendation: 'HIRE',
        evaluatedBy: 'Saman Tech',
      });

      expect(ev.recommendation).toBe('HIRE');
      expect(db.query).toHaveBeenNthCalledWith(
        2,
        "UPDATE interview_slots SET status = 'COMPLETED', updated_at = NOW() WHERE id = $1",
        [4]
      );
    });

    test('getAllEvaluations returns formatted evaluations joined with candidate details', async () => {
      db.query.mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            slot_id: 1,
            candidate_app_id: 'APP-000',
            candidate_name: 'Danushka Silva',
            candidate_email: 'danushka@example.com',
            score: 4,
            tech_skills: 5,
            comm_skills: 4,
            problem_solving: 4,
            teamwork: 5,
            overall_rating: '4.5',
            recommendation: 'HIRE',
            evaluated_by: 'Saman Tech',
            submitted_at: '2026-10-22',
            round: 'Technical Interview',
            job_position: 'Senior Software Engineer',
            interview_date: '2026-10-22',
          },
        ],
      });

      const list = await getAllEvaluations();
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({
        candidateName: 'Danushka Silva',
        overallRating: 4.5,
        recommendation: 'HIRE',
        submittedAt: '22 Oct 2026',
        interviewDate: '22 Oct 2026',
      });
    });

    test('clearAllInterviewData truncates interview tables', async () => {
      db.query.mockResolvedValueOnce({ rowCount: 0 });
      const res = await clearAllInterviewData();
      expect(res.success).toBe(true);
      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('TRUNCATE TABLE interview_slots, interview_allocations')
      );
    });

    test('getShortlistedCandidates queries live applications with optional position filter', async () => {
      db.query.mockResolvedValueOnce({
        rows: [
          {
            application_id: 15,
            candidate_id: 3,
            vacancy_id: 7,
            application_status: 'shortlisted',
            overall_score: '87.6',
            candidate_name: 'Nethmi Perera',
            candidate_email: 'nethmi@example.com',
            job_position: 'Senior Software Engineer',
          },
        ],
      });

      const candidates = await getShortlistedCandidates({ position: 'Software' });

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('FROM applications a'),
        ['%Software%']
      );
      expect(candidates).toEqual([
        {
          id: 'APP-015',
          applicationId: 15,
          candidateId: 3,
          vacancyId: 7,
          name: 'Nethmi Perera',
          email: 'nethmi@example.com',
          jobPosition: 'Senior Software Engineer',
          score: 88,
          status: 'SHORTLISTED',
        },
      ]);
    });

    test('getCandidateInterviews returns scheduled interviews matched by candidate email', async () => {
      expect(await getCandidateInterviews('   ')).toEqual([]);
      expect(db.query).not.toHaveBeenCalled();

      db.query.mockResolvedValueOnce({
        rows: [
          {
            allocation_id: 9,
            slot_id: 4,
            candidate_app_id: 'APP-001',
            candidate_name: 'Alice Fernando',
            candidate_email: 'alice@example.com',
            allocation_status: 'ALLOCATED',
            job_position: 'Senior Software Engineer',
            round: 'Technical Interview',
            interview_date: '2026-12-28',
            start_time: '09:30 AM',
            end_time: '10:30 AM',
            interview_type: 'Online',
            slot_status: 'SCHEDULED',
            meeting_location: 'https://meet.google.com/abc-defg-hij',
            panel_name: 'Panel A (Technical Leads)',
            additional_notes: 'Join 5 minutes early',
            allow_direct_reschedule: true,
            reschedule_notice_hours: '24',
            max_reschedules_allowed: '2',
          },
        ],
      });

      const interviews = await getCandidateInterviews('  Alice@Example.com ');
      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('LOWER(TRIM(a.candidate_email)) = $1'),
        ['alice@example.com']
      );
      expect(interviews).toEqual([
        {
          allocationId: 9,
          slotId: 4,
          candidateId: 'APP-001',
          candidateName: 'Alice Fernando',
          candidateEmail: 'alice@example.com',
          jobPosition: 'Senior Software Engineer',
          round: 'Technical Interview',
          interviewDate: '2026-12-28',
          displayDate: '28 Dec 2026',
          startTime: '09:30 AM',
          endTime: '10:30 AM',
          interviewType: 'Online',
          meetingLocation: 'https://meet.google.com/abc-defg-hij',
          panelName: 'Panel A (Technical Leads)',
          additionalNotes: 'Join 5 minutes early',
          status: 'SCHEDULED',
          allowDirectReschedule: true,
          rescheduleNoticeHours: '24',
          maxReschedulesAllowed: '2',
        },
      ]);
    });
  });
});
