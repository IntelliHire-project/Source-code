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

const request = require('supertest');
const app = require('../../app');
const db = require('../../config/db');

describe('Recruiter Analytics API & Database Integration Tests', () => {
  beforeEach(() => {
    db.query.mockReset();
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // =========================================================================
  // 1. Applicant Analytics Endpoints
  // =========================================================================
  describe('GET /api/analytics/applicants & /analytics/applicants', () => {
    test('returns baseline vacancy applicant stats and totals over HTTP when DB has no slots', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      const res = await request(app).get('/api/analytics/applicants');

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        working: true,
        message: 'Applicant analytics retrieved successfully.',
        totals: {
          total: 167,
          newApplicants: 38,
          shortlisted: 29,
          rejected: 55,
          pending: 83,
          avgScore: 81,
        },
      });
      expect(res.body.tableData).toHaveLength(6);
      expect(res.body.departments).toEqual(['Engineering', 'Design', 'Product', 'QA & Testing']);
      expect(res.body.positions).toHaveLength(6);
    });

    test('updates shortlisted pipeline totals when live allocations exceed baseline', async () => {
      const liveRows = Array.from({ length: 12 }, (_, idx) => ({
        id: idx + 1,
        job_position: 'Senior Software Engineer',
        candidate_name: `Candidate ${idx + 1}`,
      }));
      db.query.mockResolvedValueOnce({ rows: liveRows });

      const res = await request(app).get('/api/analytics/applicants');

      expect(res.status).toBe(200);
      const sse = res.body.tableData.find((row) => row.position === 'Senior Software Engineer');
      expect(sse.shortlisted).toBe(12);
      expect(res.body.totals.shortlisted).toBe(32);
    });

    test('filters applicant analytics via query params (?department, ?position, ?search)', async () => {
      db.query.mockResolvedValue({ rows: [] });

      const byDept = await request(app).get('/api/analytics/applicants?department=Engineering');
      expect(byDept.status).toBe(200);
      expect(byDept.body.tableData).toHaveLength(3);
      expect(byDept.body.totals.total).toBe(86);

      const bySearch = await request(app).get('/analytics/applicants?search=DevOps');
      expect(bySearch.status).toBe(200);
      expect(bySearch.body.tableData).toHaveLength(1);
      expect(bySearch.body.tableData[0].position).toBe('DevOps Engineer');
    });

    test('falls back gracefully to baseline applicant metrics when database query fails', async () => {
      db.query.mockRejectedValueOnce(new Error('Simulated PG failure'));

      const res = await request(app).get('/api/analytics/applicants');

      expect(res.status).toBe(200);
      expect(res.body.working).toBe(true);
      expect(res.body.tableData).toHaveLength(6);
      expect(res.body.totals.total).toBe(167);
    });
  });

  // =========================================================================
  // 2. Assessment Performance Analytics Endpoints
  // =========================================================================
  describe('GET /api/analytics/assessments & /analytics/assessments', () => {
    test('returns default zero-evaluation metrics when DB has no submitted evaluations', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      const res = await request(app).get('/api/analytics/assessments');

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        working: true,
        message: 'Assessment analytics retrieved successfully.',
      });
      expect(res.body.panelEvaluations).toEqual([]);
      expect(res.body.stats[0]).toMatchObject({ label: 'Evaluations Completed', value: 0 });
      expect(res.body.stats[1]).toMatchObject({ label: 'Hire Recommendation Rate', value: '0%' });
    });

    test('maps live PostgreSQL evaluation records and computes score distribution over HTTP', async () => {
      db.query.mockResolvedValueOnce({
        rows: [
          {
            id: 5,
            evaluation_id: 21,
            candidate_name: 'Alice Fernando',
            job_position: 'Senior Software Engineer',
            round: 'Technical Interview',
            comm_skills: 5,
            tech_skills: 5,
            problem_solving: 4,
            teamwork: 5,
            overall_rating: '4.5',
            recommendation: 'HIRE',
            evaluated_by: 'Saman Tech',
          },
          {
            id: 6,
            evaluation_id: 22,
            candidate_name: 'Kamal Perera',
            job_position: 'Backend Engineer',
            round: 'System Architecture',
            comm_skills: 3,
            tech_skills: 4,
            problem_solving: 3,
            teamwork: 4,
            overall_rating: '3.5',
            recommendation: 'REJECT',
            evaluated_by: 'Nayana HR',
          },
        ],
      });

      const res = await request(app).get('/analytics/assessments');

      expect(res.status).toBe(200);
      expect(res.body.panelEvaluations).toHaveLength(2);
      expect(res.body.panelEvaluations[0]).toMatchObject({
        id: 'E-LIVE-21',
        candidate: 'Alice Fernando',
        recommendation: 'Hire',
        overall: '4.5 / 5',
      });
      expect(res.body.stats[0].value).toBe(2);
      expect(res.body.stats[1].value).toBe('50%');
      expect(res.body.stats[3].value).toBe(1);
      expect(res.body.scoreDistribution[0]).toMatchObject({ range: '81–100 Score', count: 1, pct: 50 });
      expect(res.body.scoreDistribution[1]).toMatchObject({ range: '61–80 Score', count: 1, pct: 50 });
    });
  });

  // =========================================================================
  // 3. Shortlisting Analytics Endpoints
  // =========================================================================
  describe('GET /api/analytics/shortlisting & /analytics/shortlisting', () => {
    test('synchronizes candidate statuses with live slot allocations and computes criteria metrics', async () => {
      db.query.mockResolvedValueOnce({
        rows: [
          { id: 1, candidate_name: 'Alice Fernando', slot_status: 'COMPLETED' },
          { id: 2, candidate_name: 'Sanduni Wickramasinghe', slot_status: 'SCHEDULED' },
        ],
      });

      const res = await request(app).get('/api/analytics/shortlisting');

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        working: true,
        message: 'Shortlisting analytics retrieved successfully.',
      });
      expect(res.body.candidates).toHaveLength(9);

      const alice = res.body.candidates.find((c) => c.name === 'Alice Fernando');
      const sanduni = res.body.candidates.find((c) => c.name === 'Sanduni Wickramasinghe');
      expect(alice.status).toBe('INTERVIEWED');
      expect(sanduni.status).toBe('ALLOCATED');
      expect(res.body.stats).toEqual([
        { label: 'Total Shortlisted', value: 9 },
        { label: 'Shortlist Rate', value: '19%' },
        { label: 'Allocated to Slot', value: 4 },
        { label: 'Pending Slot Allocation', value: 5 },
      ]);
      expect(res.body.criteriaMetrics).toHaveLength(5);
    });

    test('filters shortlisting candidates by role, status, and search query params', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      const res = await request(app).get(
        '/analytics/shortlisting?role=Senior+Software+Engineer&status=ALLOCATED&search=Kamal'
      );

      expect(res.status).toBe(200);
      expect(res.body.candidates).toHaveLength(1);
      expect(res.body.candidates[0]).toMatchObject({
        id: 'APP-002',
        name: 'Kamal Perera',
        status: 'ALLOCATED',
      });
    });
  });

  // =========================================================================
  // 4. Recruitment Progress & Funnel Endpoints
  // =========================================================================
  describe('GET /api/analytics/progress & /analytics/progress', () => {
    test('returns deduplicated progress stats, 7-stage hiring funnel, and live stage records', async () => {
      db.query.mockResolvedValueOnce({
        rows: [
          {
            id: 101,
            job_position: 'Senior Software Engineer',
            round: 'Technical Interview',
            interview_date: '2026-11-28T00:00:00.000Z',
            start_time: '09:00 AM',
            end_time: '10:00 AM',
            interview_type: 'Online',
            slot_status: 'COMPLETED',
            candidate_name: 'Alice Fernando',
            recommendation: 'HIRE',
          },
          {
            id: 101,
            job_position: 'Senior Software Engineer',
            round: 'Technical Interview',
            interview_date: '2026-11-28T00:00:00.000Z',
            start_time: '09:00 AM',
            end_time: '10:00 AM',
            interview_type: 'Online',
            slot_status: 'COMPLETED',
            candidate_name: 'Alice Fernando',
            recommendation: 'HIRE',
          },
          {
            id: 102,
            job_position: 'UI/UX Designer',
            round: 'Portfolio Review',
            interview_date: null,
            start_time: '02:00 PM',
            end_time: '03:00 PM',
            interview_type: 'Physical',
            slot_status: 'RESCHEDULE_REQUESTED',
            candidate_name: 'Malith Senanayake',
            recommendation: null,
          },
        ],
      });

      const res = await request(app).get('/api/analytics/progress');

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        working: true,
        message: 'Recruitment progress analytics retrieved successfully.',
      });
      expect(res.body.stats).toEqual([
        { label: 'Interview Progress', value: '50%', change: '1 of 2 completed' },
        { label: 'Completed Interviews', value: 1, change: '2 allocated candidates' },
        { label: 'Scheduled Interviews', value: 0, change: 'Upcoming sessions' },
        { label: 'Pending Reschedule', value: 1, change: 'Requires attention' },
      ]);
      expect(res.body.funnelStages).toHaveLength(7);
      expect(res.body.stageRecords).toHaveLength(2);
      expect(res.body.stageRecords[0]).toMatchObject({
        id: 'SLOT-101',
        candidate: 'Alice Fernando',
        status: 'COMPLETED',
      });
    });

    test('supports /analytics/progress path with empty database slots', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      const res = await request(app).get('/analytics/progress');

      expect(res.status).toBe(200);
      expect(res.body.stats[0].value).toBe('0%');
      expect(res.body.stats[3].change).toBe('All confirmed');
      expect(res.body.stageRecords).toEqual([]);
    });
  });

  // =========================================================================
  // 5. Overview Dashboard Endpoints
  // =========================================================================
  describe('GET /api/analytics/overview, /analytics/overview & root /', () => {
    test('returns consolidated overview analytics payload over /api/analytics/overview', async () => {
      db.query.mockResolvedValue({ rows: [] });

      const res = await request(app).get('/api/analytics/overview');

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        working: true,
        message: 'Overview analytics retrieved successfully.',
      });
      expect(res.body.applicantSummary.total).toBe(167);
      expect(res.body.assessmentSummary).toHaveLength(4);
      expect(res.body.shortlistingSummary).toHaveLength(4);
      expect(res.body.progressSummary).toHaveLength(4);
      expect(res.body.funnel).toHaveLength(7);
    });

    test('serves overview analytics on both /api/analytics and /analytics root routes', async () => {
      db.query.mockResolvedValue({ rows: [] });

      const [apiRoot, directRoot, directOverview] = await Promise.all([
        request(app).get('/api/analytics'),
        request(app).get('/analytics'),
        request(app).get('/analytics/overview'),
      ]);

      [apiRoot, directRoot, directOverview].forEach((res) => {
        expect(res.status).toBe(200);
        expect(res.body.working).toBe(true);
        expect(res.body.applicantSummary.total).toBe(167);
        expect(res.body.funnel).toHaveLength(7);
      });
    });

    test('serves live applications aggregations across applicants, shortlisting, and progress APIs', async () => {
      const recentDate = new Date().toISOString();
      db.query.mockImplementation(async (sql) => {
        if (String(sql).includes('FROM vacancies')) {
          return {
            rows: [{ id: 12, title: 'Data Engineer', department: 'Data', status: 'active' }],
          };
        }
        if (String(sql).includes('FROM applications')) {
          return {
            rows: [
              {
                id: 11,
                vacancy_id: 12,
                vacancy_title: 'Data Engineer',
                vacancy_department: 'Data',
                candidate_name: 'Nethmi Perera',
                status: 'shortlisted',
                overall_score: '86',
                skills_score: '85',
                experience_score: '80',
                education_score: '82',
                projects_score: '75',
                applied_at: recentDate,
              },
              {
                id: 12,
                vacancy_id: 12,
                vacancy_title: 'Data Engineer',
                vacancy_department: 'Data',
                candidate_name: 'Kasun Silva',
                status: 'applied',
                overall_score: '60',
                skills_score: '60',
                experience_score: '55',
                education_score: '65',
                projects_score: '58',
                applied_at: recentDate,
              },
            ],
          };
        }
        return { rows: [] };
      });

      const [applicantsRes, shortlistingRes, progressRes] = await Promise.all([
        request(app).get('/api/analytics/applicants'),
        request(app).get('/api/analytics/shortlisting'),
        request(app).get('/api/analytics/progress'),
      ]);

      expect(applicantsRes.status).toBe(200);
      expect(applicantsRes.body.totals).toMatchObject({ total: 2, newApplicants: 2, shortlisted: 1, pending: 1, avgScore: 73 });
      expect(applicantsRes.body.tableData[0]).toMatchObject({ id: 'V-12', position: 'Data Engineer', total: 2 });

      expect(shortlistingRes.status).toBe(200);
      expect(shortlistingRes.body.candidates).toHaveLength(1);
      expect(shortlistingRes.body.candidates[0]).toMatchObject({ name: 'Nethmi Perera', role: 'Data Engineer', score: 86 });
      expect(shortlistingRes.body.stats[1]).toEqual({ label: 'Shortlist Rate', value: '50%' });

      expect(progressRes.status).toBe(200);
      expect(progressRes.body.funnelStages[0]).toMatchObject({ stage: 'Applied', count: 2, pct: 100 });
      expect(progressRes.body.funnelStages[2]).toMatchObject({ stage: 'Shortlisted', count: 1, pct: 50 });
    });
  });
});
