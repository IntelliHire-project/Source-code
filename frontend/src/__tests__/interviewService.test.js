import * as interviewApi from '../api/interviewApi';
import {
  DEFAULT_PANEL_MEMBERS,
  toIsoDateString,
  toDisplayDateString,
  getEndTime,
  splitTimeRange,
  generateGoogleCalendarLink,
  generateIcsCalendarFile,
  checkPanelMemberAvailability,
  checkRescheduleNoticeWindow,
  getPanelAvailabilitySummary,
  submitRescheduleRequest,
  approveRescheduleRequest,
  rejectRescheduleRequest,
  customRescheduleSlot,
  checkUpcomingInterviewReminders,
  sendInterviewReminder,
  sendBulkInterviewReminders,
  getInterviewRemindersLog,
  getRescheduleRequests,
  getInterviewSlots,
} from '../services/interviewService';

jest.mock('../api/interviewApi', () => ({
  createRescheduleRequest: jest.fn(() => Promise.resolve({ working: true })),
  approveRescheduleRequestApi: jest.fn(() => Promise.resolve({ working: true })),
  rejectRescheduleRequestApi: jest.fn(() => Promise.resolve({ working: true })),
  customRescheduleSlotApi: jest.fn(() => Promise.resolve({ working: true })),
  sendInterviewRemindersApi: jest.fn(() => Promise.resolve({ working: true })),
}));

describe('interviewService Unit Tests', () => {
  beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
  });

  // =========================================================================
  // 1. Date & Time Helpers
  // =========================================================================
  describe('Date and Time helpers', () => {
    test('toIsoDateString converts display and ISO dates cleanly', () => {
      expect(toIsoDateString('23 Nov 2026')).toBe('2026-11-23');
      expect(toIsoDateString('2026-12-01')).toBe('2026-12-01');
    });

    test('toDisplayDateString formats ISO dates into DD Mon YYYY', () => {
      expect(toDisplayDateString('2026-12-01')).toBe('01 Dec 2026');
      expect(toDisplayDateString('20 Nov 2026')).toBe('20 Nov 2026');
    });

    test('getEndTime and splitTimeRange parse and advance interview windows', () => {
      expect(getEndTime('09:30 AM')).toBe('10:30 AM');
      expect(getEndTime('11:30 AM')).toBe('12:30 PM');

      expect(splitTimeRange('02:00 PM – 03:00 PM')).toEqual({
        startTime: '02:00 PM',
        endTime: '03:00 PM',
      });
      expect(splitTimeRange('10:00 AM')).toEqual({
        startTime: '10:00 AM',
        endTime: '11:00 AM',
      });
    });
  });

  // =========================================================================
  // 2. Mandatory Panel Member Availability Validation
  // =========================================================================
  describe('checkPanelMemberAvailability & getPanelAvailabilitySummary', () => {
    test('flags weekend dates (Saturday/Sunday) as OFF_DUTY', () => {
      // 2026-11-28 is a Saturday
      const res = checkPanelMemberAvailability('saman.tech@company.com', '2026-11-28', '10:00 AM', []);

      expect(res.available).toBe(false);
      expect(res.status).toBe('OFF_DUTY');
      expect(res.badgeText).toBe('🔴 Non-working Day (Weekend)');
      expect(res.message).toContain('off-duty on weekends');
    });

    test('detects schedule CONFLICT when evaluator already has a slot at same date and time', () => {
      const existingSlots = [
        {
          id: 99,
          interviewDate: '2026-12-02', // Wednesday
          startTime: '10:00 AM',
          endTime: '11:00 AM',
          panelMember: DEFAULT_PANEL_MEMBERS[0],
          candidate: { name: 'Alice Fernando' },
        },
      ];

      const res = checkPanelMemberAvailability('saman.tech@company.com', '2026-12-02', '10:00 AM', existingSlots);

      expect(res.available).toBe(false);
      expect(res.status).toBe('CONFLICT');
      expect(res.hasConflict).toBe(true);
      expect(res.badgeText).toBe('🔴 Schedule Conflict');
      expect(res.message).toContain('Alice Fernando');
    });

    test('flags times before 09:00 AM or at/after 05:00 PM as OUTSIDE_HOURS', () => {
      const early = checkPanelMemberAvailability('saman.tech@company.com', '2026-12-02', '08:00 AM', []);
      const late = checkPanelMemberAvailability('saman.tech@company.com', '2026-12-02', '05:30 PM', []);

      expect(early.available).toBe(false);
      expect(early.status).toBe('OUTSIDE_HOURS');
      expect(late.available).toBe(false);
      expect(late.status).toBe('OUTSIDE_HOURS');
    });

    test('tracks daily capacity and flags FULLY_BOOKED when maxDailyInterviews is reached', () => {
      const fullSlots = ['09:00 AM', '10:30 AM', '01:00 PM', '02:30 PM'].map((t, i) => ({
        id: i + 1,
        interviewDate: '2026-12-03', // Thursday
        startTime: t,
        panelMember: DEFAULT_PANEL_MEMBERS[0], // maxDailyInterviews: 4
        candidate: { name: `Cand ${i + 1}` },
      }));

      const fullRes = checkPanelMemberAvailability('saman.tech@company.com', '2026-12-03', '04:00 PM', fullSlots);
      expect(fullRes.available).toBe(false);
      expect(fullRes.status).toBe('FULLY_BOOKED');
      expect(fullRes.remainingCount).toBe(0);

      const partialRes = checkPanelMemberAvailability('saman.tech@company.com', '2026-12-03', '04:00 PM', fullSlots.slice(0, 2));
      expect(partialRes.available).toBe(true);
      expect(partialRes.status).toBe('PARTIALLY_BOOKED');
      expect(partialRes.remainingCount).toBe(2);
    });

    test('returns AVAILABLE for free weekday slot within working hours', () => {
      const res = checkPanelMemberAvailability('saman.tech@company.com', '2026-12-04', '10:00 AM', []);
      expect(res.available).toBe(true);
      expect(res.status).toBe('AVAILABLE');
    });

    test('getPanelAvailabilitySummary aggregates multi-member panels correctly', () => {
      const summary = getPanelAvailabilitySummary(
        'saman.tech@company.com, nirosha.hr@company.com',
        '2026-12-04',
        '10:00 AM',
        []
      );

      expect(summary.overallStatus).toBe('AVAILABLE');
      expect(summary.membersAvailability).toHaveLength(2);
    });
  });

  // =========================================================================
  // 3. Google Calendar Links & Native .ics Pop-up Alarms
  // =========================================================================
  describe('Calendar Links & .ics VALARM Pop-ups', () => {
    test('generateGoogleCalendarLink builds template URL with attendees and pop-up notice', () => {
      const url = generateGoogleCalendarLink({
        title: 'Technical Interview - Alice',
        description: 'React & Architecture round',
        date: '2026-12-04',
        startTime: '10:00 AM',
        endTime: '11:00 AM',
        location: 'https://meet.google.com/new',
        candidateEmail: 'alice@example.com',
        panelEmails: 'saman.tech@company.com, nirosha.hr@company.com',
      });

      expect(url).toContain('https://calendar.google.com/calendar/render');
      expect(url).toContain('action=TEMPLATE');
      expect(url).toContain('alice%40example.com');
      expect(url).toContain('saman.tech%40company.com');
      expect(url).toContain('Automated+Pop-up+Reminder');
    });

    test('generateIcsCalendarFile emits valid VCALENDAR with 15m and 24h VALARM pop-ups', () => {
      const ics = generateIcsCalendarFile({
        title: 'Senior Dev Interview',
        description: 'Round 1',
        date: '2026-12-04',
        startTime: '02:00 PM',
        endTime: '03:00 PM',
        location: 'https://meet.google.com/new',
        candidateEmail: 'alice@example.com',
        panelEmails: 'saman.tech@company.com',
        reminderMinutes: 15,
      });

      expect(ics).toContain('BEGIN:VCALENDAR');
      expect(ics).toContain('BEGIN:VEVENT');
      expect(ics).toContain('TRIGGER:-PT15M');
      expect(ics).toContain('TRIGGER:-P1D');
      expect(ics).toContain('ACTION:DISPLAY');
      expect(ics).toContain('mailto:alice@example.com');
      expect(ics).toContain('mailto:saman.tech@company.com');
      expect(ics).toContain('END:VCALENDAR');
    });
  });

  // =========================================================================
  // 4. Automated Interview Reminders Service
  // =========================================================================
  describe('Interview Reminders Service', () => {
    test('checkUpcomingInterviewReminders flags sessions due within 24h and 1h', () => {
      const in40Mins = new Date(Date.now() + 40 * 60 * 1000);
      const isoToday = `${in40Mins.getFullYear()}-${String(in40Mins.getMonth() + 1).padStart(2, '0')}-${String(in40Mins.getDate()).padStart(2, '0')}`;
      const hrs12 = in40Mins.getHours() % 12 || 12;
      const mins = String(in40Mins.getMinutes()).padStart(2, '0');
      const period = in40Mins.getHours() >= 12 ? 'PM' : 'AM';

      const summary = checkUpcomingInterviewReminders([
        {
          id: 'alloc-1',
          candidateId: 'APP-001',
          candidateName: 'Alice Fernando',
          assignedDate: isoToday,
          assignedTime: `${String(hrs12).padStart(2, '0')}:${mins} ${period}`,
        },
      ]);

      expect(summary.hasUpcomingAlerts).toBe(true);
      expect(summary.upcomingWithin24h).toHaveLength(1);
      expect(summary.upcomingWithin1h).toHaveLength(1);
      expect(summary.allWithStatus[0].countdownText).toContain('Starts in');
    });

    test('sendInterviewReminder and sendBulkInterviewReminders log status and notify backend API', async () => {
      const allocation = {
        id: 'alloc-1',
        slotId: 4,
        candidateId: 'APP-001',
        candidateName: 'Alice Fernando',
        candidateEmail: 'alice@example.com',
        panelEmails: 'saman.tech@company.com',
      };

      const single = await sendInterviewReminder({ allocation, type: '24h' });
      expect(single.success).toBe(true);
      expect(interviewApi.sendInterviewRemindersApi).toHaveBeenCalledWith(
        expect.objectContaining({
          slotId: 4,
          candidateEmail: 'alice@example.com',
          type: '24h',
        })
      );

      const log = getInterviewRemindersLog();
      expect(log).toHaveLength(1);
      expect(log[0].reminder24hSent).toBe(true);

      const bulk = await sendBulkInterviewReminders([allocation], '1h');
      expect(bulk.success).toBe(true);
      expect(bulk.count).toBe(1);
      expect(getInterviewRemindersLog()[0].reminder1hSent).toBe(true);
    });
  });

  // =========================================================================
  // 5. Reschedule Workflow & Allocation Sync
  // =========================================================================
  describe('Reschedule Workflow Sync', () => {
    test('submit, approve, and reject reschedule requests update localStorage and notify API', () => {
      const submitted = submitRescheduleRequest({
        slotId: 3,
        panelMember: DEFAULT_PANEL_MEMBERS[0],
        candidateName: 'Nimal Silva',
        candidateEmail: 'nimal@example.com',
        jobPosition: 'Senior Software Engineer',
        round: 'System Architecture',
        currentDate: '2026-12-01',
        currentDisplayDate: '01 Dec 2026',
        currentTime: '11:00 AM - 12:00 PM',
        reasonCategory: 'Conflict',
        detailedReason: 'Overlap with release meeting',
        proposedSlots: [
          { date: '2026-12-04', displayDate: '04 Dec 2026', startTime: '02:00 PM', endTime: '03:00 PM' },
        ],
      });

      expect(submitted.success).toBe(true);
      expect(getRescheduleRequests()[0].status).toBe('PENDING');
      expect(getInterviewSlots().find((s) => s.id === 3).status).toBe('RESCHEDULE_REQUESTED');

      const approved = approveRescheduleRequest(
        submitted.request.id,
        { date: '2026-12-04', displayDate: '04 Dec 2026', startTime: '02:00 PM', endTime: '03:00 PM' },
        'Approved by recruiter'
      );

      expect(approved.success).toBe(true);
      expect(approved.updatedRequest.status).toBe('APPROVED');
      expect(getInterviewSlots().find((s) => s.id === 3).status).toBe('RESCHEDULED');

      const rejected = rejectRescheduleRequest('non-existent', 'Declined');
      expect(rejected.success).toBe(false);

      const custom = customRescheduleSlot(
        submitted.request.id,
        { date: '2026-12-05', displayDate: '05 Dec 2026', startTime: '03:00 PM', endTime: '04:00 PM' },
        'Custom slot assigned'
      );
      expect(custom.success).toBe(true);
      expect(getInterviewSlots().find((s) => s.id === 3).startTime).toBe('03:00 PM');
    });

    test('checkRescheduleNoticeWindow enforces 12h/24h/48h minimum notice while allowing past baseline slots', () => {
      const now = new Date(2026, 11, 23, 10, 0, 0);

      // 10 hours away under 24h notice -> blocked
      const tooLate = checkRescheduleNoticeWindow({
        scheduledDate: '2026-12-23',
        scheduledTime: '08:00 PM – 09:00 PM',
        noticeHours: '24',
        referenceDate: now,
      });
      expect(tooLate.allowed).toBe(false);
      expect(tooLate.reason).toBe('NOTICE_WINDOW_VIOLATION');
      expect(tooLate.message).toContain('Minimum 24h notice window required');

      // 72 hours away under 48h notice -> allowed
      const withinPolicy = checkRescheduleNoticeWindow({
        scheduledDate: '26 Dec 2026',
        scheduledTime: '10:00 AM',
        noticeHours: '48',
        referenceDate: now,
      });
      expect(withinPolicy.allowed).toBe(true);
      expect(withinPolicy.reason).toBe('WITHIN_POLICY');

      // Past baseline mock date -> allowed forward
      const pastBaseline = checkRescheduleNoticeWindow({
        scheduledDate: '20 Nov 2026',
        scheduledTime: '09:30 AM',
        noticeHours: '48',
        referenceDate: now,
      });
      expect(pastBaseline.allowed).toBe(true);
      expect(pastBaseline.reason).toBe('PAST_OR_BASELINE');
    });
  });
});
