process.env.JWT_SECRET = 'integration-test-secret-interviews';

jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(),
}));
jest.mock('../../services/geminiService', () => ({
  getAIClient: jest.fn(),
}));
jest.mock('../../config/db', () => ({
  connect: jest.fn(),
  query: jest.fn(),
}));
jest.mock('../../services/mailService', () => ({
  sendInterviewReminderEmail: jest.fn().mockResolvedValue({
    delivered: false,
    mode: 'dev-fallback',
    recipients: ['alice@example.com', 'saman.tech@company.com'],
  }),
  sendVerificationEmail: jest.fn(),
  sendPasswordResetEmail: jest.fn(),
  sendAssessmentInviteEmail: jest.fn(),
}));

const request = require('supertest');
const app = require('../../app');
const db = require('../../config/db');
const { sendInterviewReminderEmail } = require('../../services/mailService');
const { signToken } = require('../../services/tokenService');

describe('Interview Management API & Database Integration Tests', () => {
  let recruiterToken;

  beforeAll(() => {
    recruiterToken = signToken({
      id: 2,
      email: 'recruiter@intellihire.com',
      fullName: 'Demo Recruiter',
      role: 'recruiter',
    });
  });

  beforeEach(() => {
    db.query.mockReset();
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // =========================================================================
  // 1. Panel Members & Slot Management Integration
  // =========================================================================
  describe('GET /api/interviews/panel-members', () => {
    test('returns default panel members with availability rules over HTTP', async () => {
      const res = await request(app)
        .get('/api/interviews/panel-members')
        .set('Authorization', `Bearer ${recruiterToken}`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        working: true,
        message: 'Panel members retrieved successfully.',
      });
      expect(res.body.panelMembers).toHaveLength(4);
      expect(res.body.panelMembers[0]).toMatchObject({
        name: 'Saman Tech',
        availableHours: '09:00 AM – 05:00 PM',
        workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      });
    });
  });

  describe('Interview Slots HTTP Lifecycle', () => {
    test('GET /api/interviews/slots retrieves filtered and formatted slots', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ count: '3' }] })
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
              status: 'AVAILABLE',
              capacity: 2,
              booked_count: 0,
              panel_name: 'Panel A (Technical Leads)',
            },
          ],
        });

      const res = await request(app)
        .get('/api/interviews/slots?status=AVAILABLE&vacancyId=10')
        .set('Authorization', `Bearer ${recruiterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.working).toBe(true);
      expect(res.body.slots).toHaveLength(1);
      expect(res.body.slots[0]).toMatchObject({
        id: 1,
        interviewDate: '2026-12-01',
        displayDate: '01 Dec 2026',
        status: 'AVAILABLE',
      });
    });

    test('GET /interviews/slots/:id supports direct mount path and returns 404 when missing', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      const res = await request(app).get('/interviews/slots/999');

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        working: false,
        message: 'Interview slot not found.',
      });
    });

    test('POST /api/interviews/slots validates required interviewDate and creates slot', async () => {
      const badRes = await request(app)
        .post('/api/interviews/slots')
        .set('Authorization', `Bearer ${recruiterToken}`)
        .send({ round: 'Technical Interview' });

      expect(badRes.status).toBe(400);
      expect(badRes.body).toEqual({
        working: false,
        message: 'Interview date is required.',
      });

      db.query
        .mockResolvedValueOnce({ rows: [{ id: 12 }] })
        .mockResolvedValueOnce({
          rows: [
            {
              id: 12,
              job_position: 'Senior Software Engineer',
              round: 'Technical Interview',
              interview_date: '2026-12-03',
              start_time: '09:00 AM',
              end_time: '10:00 AM',
              status: 'AVAILABLE',
            },
          ],
        });

      const okRes = await request(app)
        .post('/api/interviews/slots')
        .set('Authorization', `Bearer ${recruiterToken}`)
        .send({
          interviewDate: '2026-12-03',
          startTime: '09:00 AM',
          endTime: '10:00 AM',
          round: 'Technical Interview',
        });

      expect(okRes.status).toBe(201);
      expect(okRes.body.working).toBe(true);
      expect(okRes.body.slot.id).toBe(12);
    });

    test('POST /api/interviews/slots/bulk validates payload and creates batch slots', async () => {
      const invalidRes = await request(app)
        .post('/api/interviews/slots/bulk')
        .send({ slots: [] });
      expect(invalidRes.status).toBe(400);

      db.query
        .mockResolvedValueOnce({ rows: [{ id: 21 }] })
        .mockResolvedValueOnce({ rows: [{ id: 21, interview_date: '2026-12-04', start_time: '09:00 AM' }] })
        .mockResolvedValueOnce({ rows: [{ id: 22 }] })
        .mockResolvedValueOnce({ rows: [{ id: 22, interview_date: '2026-12-04', start_time: '10:00 AM' }] });

      const bulkRes = await request(app)
        .post('/api/interviews/slots/bulk')
        .set('Authorization', `Bearer ${recruiterToken}`)
        .send({
          slots: [
            { interviewDate: '2026-12-04', startTime: '09:00 AM', endTime: '09:45 AM' },
            { interviewDate: '2026-12-04', startTime: '10:00 AM', endTime: '10:45 AM' },
          ],
        });

      expect(bulkRes.status).toBe(201);
      expect(bulkRes.body.slots).toHaveLength(2);
    });

    test('PUT /api/interviews/slots/:id updates existing slot', async () => {
      db.query
        .mockResolvedValueOnce({
          rows: [{ id: 5, interview_date: '2026-12-05', start_time: '10:00 AM', end_time: '11:00 AM', capacity: 2 }],
        })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({
          rows: [{ id: 5, interview_date: '2026-12-05', capacity: 4, status: 'AVAILABLE' }],
        });

      const res = await request(app)
        .put('/api/interviews/slots/5')
        .set('Authorization', `Bearer ${recruiterToken}`)
        .send({ capacity: 4 });

      expect(res.status).toBe(200);
      expect(res.body.slot.capacity).toBe(4);
    });

    test('DELETE /api/interviews/slots/:id removes slot', async () => {
      db.query.mockResolvedValueOnce({ rowCount: 1 });

      const res = await request(app)
        .delete('/api/interviews/slots/5')
        .set('Authorization', `Bearer ${recruiterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Interview slot deleted successfully.');
    });
  });

  // =========================================================================
  // 2. Candidate Allocations Integration
  // =========================================================================
  describe('Candidate Allocation HTTP Pipeline', () => {
    test('POST /api/interviews/slots/:slotId/allocate pairs candidate to slot', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ id: 4, interview_date: '2026-12-06', status: 'AVAILABLE' }] })
        .mockResolvedValueOnce({ rowCount: 0 })
        .mockResolvedValueOnce({ rows: [{ id: 100, slot_id: 4, candidate_name: 'Alice Fernando' }] })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({
          rows: [{ id: 4, interview_date: '2026-12-06', status: 'SCHEDULED', booked_count: 1 }],
        });

      const res = await request(app)
        .post('/api/interviews/slots/4/allocate')
        .set('Authorization', `Bearer ${recruiterToken}`)
        .send({ id: 'APP-001', name: 'Alice Fernando', email: 'alice@example.com', score: 88 });

      expect(res.status).toBe(200);
      expect(res.body.working).toBe(true);
      expect(res.body.allocation.candidate_name).toBe('Alice Fernando');
      expect(res.body.slot.status).toBe('SCHEDULED');
    });

    test('POST /api/interviews/allocate returns 400 when slotId is omitted', async () => {
      const res = await request(app)
        .post('/api/interviews/allocate')
        .send({ name: 'Alice Fernando' });

      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Slot ID is required.');
    });

    test('GET /api/interviews/allocations lists allocations cleanly', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ count: '1' }] })
        .mockResolvedValueOnce({
          rows: [
            {
              id: 1,
              slot_id: 4,
              candidate_app_id: 'APP-001',
              candidate_name: 'Alice Fernando',
              interview_date: '2026-12-06',
              start_time: '10:00 AM',
              end_time: '11:00 AM',
              status: 'ALLOCATED',
            },
          ],
        });

      const res = await request(app).get('/api/interviews/allocations');

      expect(res.status).toBe(200);
      expect(res.body.allocations).toHaveLength(1);
      expect(res.body.allocations[0]).toMatchObject({
        candidateName: 'Alice Fernando',
        interviewDate: '06 Dec 2026',
        assignedTime: '10:00 AM – 11:00 AM',
      });
    });

    test('POST /api/interviews/auto-allocate validates empty list and auto-assigns candidates', async () => {
      const emptyRes = await request(app)
        .post('/api/interviews/auto-allocate')
        .send({ candidates: [] });
      expect(emptyRes.status).toBe(400);

      db.query
        .mockResolvedValueOnce({ rows: [{ count: '1' }] })
        .mockResolvedValueOnce({ rows: [{ id: 8, interview_date: '2026-12-07', status: 'AVAILABLE' }] })
        .mockResolvedValueOnce({ rows: [{ id: 8, interview_date: '2026-12-07', status: 'AVAILABLE' }] })
        .mockResolvedValueOnce({ rowCount: 0 })
        .mockResolvedValueOnce({ rows: [{ id: 102, slot_id: 8, candidate_name: 'Sanduni' }] })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ id: 8, interview_date: '2026-12-07', status: 'SCHEDULED' }] });

      const res = await request(app)
        .post('/api/interviews/auto-allocate')
        .send({ candidates: [{ id: 'APP-005', name: 'Sanduni', score: 74 }] });

      expect(res.status).toBe(200);
      expect(res.body.allocations).toHaveLength(1);
    });

    test('DELETE /api/interviews/allocations-reset hits reset route before /:id', async () => {
      db.query
        .mockResolvedValueOnce({ rowCount: 3 })
        .mockResolvedValueOnce({ rowCount: 0 })
        .mockResolvedValueOnce({ rowCount: 3 });

      const res = await request(app).delete('/api/interviews/allocations-reset');

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('All allocations reset successfully.');
    });

    test('DELETE /api/interviews/allocations/:id unassigns candidate allocation', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ slot_id: 4 }] })
        .mockResolvedValueOnce({ rows: [{ count: '0' }] })
        .mockResolvedValueOnce({ rowCount: 1 });

      const res = await request(app).delete('/api/interviews/allocations/APP-001');

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Allocation removed successfully.');
    });
  });

  // =========================================================================
  // 3. Reschedule Requests & Direct Rescheduling Integration
  // =========================================================================
  describe('Reschedule & Direct Reschedule HTTP Pipeline', () => {
    test('POST /api/interviews/reschedule-requests submits request and updates slot status', async () => {
      const badRes = await request(app)
        .post('/api/interviews/reschedule-requests')
        .send({ slotId: 2 });
      expect(badRes.status).toBe(400);

      db.query
        .mockResolvedValueOnce({ rows: [{ id: 5, slot_id: 2, status: 'PENDING' }] })
        .mockResolvedValueOnce({ rowCount: 1 });

      const okRes = await request(app)
        .post('/api/interviews/reschedule-requests')
        .set('Authorization', `Bearer ${recruiterToken}`)
        .send({
          slotId: 2,
          reasonCategory: 'Schedule Conflict',
          detailedReason: 'Urgent production issue',
          proposedSlots: [{ date: '2026-12-10', startTime: '02:00 PM', endTime: '03:00 PM' }],
        });

      expect(okRes.status).toBe(201);
      expect(okRes.body.request.status).toBe('PENDING');
    });

    test('PUT /api/interviews/reschedule-requests/:id/approve updates request and slot', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ id: 5, slot_id: 2, status: 'PENDING' }] })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rowCount: 1 });

      const res = await request(app)
        .put('/api/interviews/reschedule-requests/5/approve')
        .set('Authorization', `Bearer ${recruiterToken}`)
        .send({
          selectedProposedSlot: { date: '2026-12-10', startTime: '02:00 PM', endTime: '03:00 PM' },
          recruiterNotes: 'Confirmed',
        });

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Reschedule request approved.');
    });

    test('POST /api/interviews/reschedule-direct updates slot and allocation through HTTP pipeline', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ id: 1, slot_id: 4 }] })
        .mockResolvedValueOnce({ rows: [{ id: 4 }] })
        .mockResolvedValueOnce({ rows: [{ cnt: '1' }] })
        .mockResolvedValueOnce({ rowCount: 1 });

      const res = await request(app)
        .post('/api/interviews/reschedule-direct')
        .set('Authorization', `Bearer ${recruiterToken}`)
        .send({
          slotId: 'SLOT-4',
          candidateId: 'APP-001',
          candidateName: 'Alice Fernando',
          newDate: '2026-12-08',
          newStartTime: '02:00 PM',
          newEndTime: '03:00 PM',
          reason: 'Candidate requested afternoon slot',
        });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        working: true,
        success: true,
        message: 'Interview rescheduled directly through system successfully.',
      });
    });
  });

  // =========================================================================
  // 4. Evaluations & Automated Interview Reminders Integration
  // =========================================================================
  describe('Evaluations & Automated Reminders HTTP Pipeline', () => {
    test('POST /api/interviews/evaluations submits evaluation and marks slot COMPLETED', async () => {
      const badRes = await request(app)
        .post('/api/interviews/evaluations')
        .send({ recommendation: 'HIRE' });
      expect(badRes.status).toBe(400);

      db.query
        .mockResolvedValueOnce({
          rows: [{ id: 1, slot_id: 4, recommendation: 'HIRE', overall_rating: 4.5 }],
        })
        .mockResolvedValueOnce({ rowCount: 1 });

      const res = await request(app)
        .post('/api/interviews/evaluations')
        .set('Authorization', `Bearer ${recruiterToken}`)
        .send({
          slotId: 4,
          score: 5,
          overallRating: 4.5,
          recommendation: 'HIRE',
          evaluatedBy: 'Saman Tech',
        });

      expect(res.status).toBe(201);
      expect(res.body.evaluation.recommendation).toBe('HIRE');
    });

    test('GET /api/interviews/evaluations retrieves submitted evaluations', async () => {
      db.query.mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            slot_id: 4,
            candidate_app_id: 'APP-001',
            candidate_name: 'Alice Fernando',
            recommendation: 'HIRE',
            overall_rating: '4.5',
            submitted_at: '2026-12-01',
            interview_date: '2026-12-01',
          },
        ],
      });

      const res = await request(app).get('/api/interviews/evaluations');
      expect(res.status).toBe(200);
      expect(res.body.evaluations).toHaveLength(1);
    });

    test('POST /api/interviews/reminders/send dispatches automated reminder log', async () => {
      sendInterviewReminderEmail.mockResolvedValueOnce({
        delivered: true,
        mode: 'smtp',
        recipients: ['alice@example.com', 'saman.tech@company.com'],
      });

      const res = await request(app)
        .post('/api/interviews/reminders/send')
        .set('Authorization', `Bearer ${recruiterToken}`)
        .send({
          slotId: 4,
          candidateId: 'APP-001',
          candidateName: 'Alice Fernando',
          candidateEmail: 'alice@example.com',
          panelEmails: 'saman.tech@company.com',
          type: '1h',
          reminderMethod: 'both',
          jobPosition: 'Senior Software Engineer',
        });

      expect(res.status).toBe(200);
      expect(res.body.working).toBe(true);
      expect(sendInterviewReminderEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          candidateEmail: 'alice@example.com',
          panelEmails: 'saman.tech@company.com',
          type: '1h',
          jobPosition: 'Senior Software Engineer',
        })
      );
      expect(res.body.reminder).toMatchObject({
        slotId: 4,
        candidateEmail: 'alice@example.com',
        type: '1h',
        reminderMethod: 'both',
        deliveryMode: 'smtp',
        emailDelivered: true,
        status: 'SENT',
      });
    });

    test('GET /api/interviews/shortlisted-candidates returns live shortlisted applicants', async () => {
      db.query.mockResolvedValueOnce({
        rows: [
          {
            application_id: 21,
            candidate_id: 8,
            vacancy_id: 4,
            application_status: 'shortlisted',
            overall_score: '91.2',
            candidate_name: 'Maya Silva',
            candidate_email: 'maya@example.com',
            job_position: 'Data Engineer',
          },
        ],
      });

      const res = await request(app).get('/api/interviews/shortlisted-candidates?position=Data');

      expect(res.status).toBe(200);
      expect(res.body.working).toBe(true);
      expect(res.body.candidates).toEqual([
        {
          id: 'APP-021',
          applicationId: 21,
          candidateId: 8,
          vacancyId: 4,
          name: 'Maya Silva',
          email: 'maya@example.com',
          jobPosition: 'Data Engineer',
          score: 91,
          status: 'SHORTLISTED',
        },
      ]);
    });

    test('GET /api/interviews/my-interviews validates email and returns candidate schedule', async () => {
      const missingRes = await request(app).get('/api/interviews/my-interviews');
      expect(missingRes.status).toBe(400);
      expect(missingRes.body.working).toBe(false);

      const candidateToken = signToken({
        id: 101,
        email: 'alice@example.com',
        fullName: 'Alice Fernando',
        role: 'candidate',
      });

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
            additional_notes: '',
            allow_direct_reschedule: true,
            reschedule_notice_hours: '24',
            max_reschedules_allowed: '2',
          },
        ],
      });

      const res = await request(app)
        .get('/api/interviews/my-interviews')
        .set('Authorization', `Bearer ${candidateToken}`);

      expect(res.status).toBe(200);
      expect(res.body.working).toBe(true);
      expect(res.body.interviews).toHaveLength(1);
      expect(res.body.interviews[0]).toMatchObject({
        slotId: 4,
        candidateEmail: 'alice@example.com',
        displayDate: '28 Dec 2026',
        status: 'SCHEDULED',
      });
    });
  });
});
