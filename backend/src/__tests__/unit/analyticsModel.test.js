jest.mock('../../config/db', () => ({
  query: jest.fn(),
}));

const db = require('../../config/db');
const {
  getApplicantAnalytics,
  getAssessmentAnalytics,
  getShortlistingAnalytics,
  getRecruitmentProgress,
  getOverviewAnalytics,
} = require('../../models/analyticsModel');

describe('analyticsModel Unit Tests', () => {
  beforeEach(() => {
    db.query.mockReset();
    jest.clearAllMocks();
  });

  // =========================================================================
  // 1. getApplicantAnalytics
  // =========================================================================
  describe('getApplicantAnalytics', () => {
    test('returns baseline vacancy metrics, totals, departments, and positions when DB is empty', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      const result = await getApplicantAnalytics();

      expect(db.query).toHaveBeenCalledTimes(3);
      expect(result.tableData).toHaveLength(6);
      expect(result.totals).toEqual({
        total: 167,
        newApplicants: 38,
        shortlisted: 29,
        rejected: 55,
        pending: 83,
        avgScore: 81,
      });
      expect(result.stats).toEqual([
        { label: 'Total Applicants', value: 167, key: 'total' },
        { label: 'New Applicants', value: 38, key: 'new' },
        { label: 'Shortlisted', value: 29, key: 'shortlisted' },
        { label: 'Rejected', value: 55, key: 'rejected' },
      ]);
      expect(result.departments).toEqual(['Engineering', 'Design', 'Product', 'QA & Testing']);
      expect(result.positions).toHaveLength(6);
    });

    test('raises shortlisted count dynamically when live DB allocations exceed baseline for a position', async () => {
      const liveAllocations = Array.from({ length: 11 }, (_, idx) => ({
        id: idx + 1,
        job_position: 'Senior Software Engineer',
        candidate_name: `Candidate ${idx + 1}`,
      }));
      db.query.mockResolvedValueOnce({ rows: liveAllocations });

      const result = await getApplicantAnalytics();

      const sseRow = result.tableData.find((r) => r.position === 'Senior Software Engineer');
      expect(sseRow.shortlisted).toBe(11);
      expect(result.totals.shortlisted).toBe(31);
    });

    test('keeps baseline shortlisted count when live allocations are below baseline', async () => {
      db.query.mockResolvedValueOnce({
        rows: [
          { id: 1, job_position: 'Senior Software Engineer', candidate_name: 'Alice Fernando' },
          { id: 2, job_position: 'UI/UX Designer', candidate_name: 'Malith Senanayake' },
        ],
      });

      const result = await getApplicantAnalytics();

      const sseRow = result.tableData.find((r) => r.position === 'Senior Software Engineer');
      const designRow = result.tableData.find((r) => r.position === 'UI/UX Designer');
      expect(sseRow.shortlisted).toBe(9);
      expect(designRow.shortlisted).toBe(6);
    });

    test('filters applicant analytics by position, department, and search query', async () => {
      db.query.mockResolvedValue({ rows: [] });

      const byDepartment = await getApplicantAnalytics({ department: 'engineering' });
      expect(byDepartment.tableData).toHaveLength(3);
      expect(byDepartment.tableData.every((r) => r.department === 'Engineering')).toBe(true);
      expect(byDepartment.totals.total).toBe(86);

      const byPosition = await getApplicantAnalytics({ position: 'DevOps' });
      expect(byPosition.tableData).toHaveLength(1);
      expect(byPosition.tableData[0].position).toBe('DevOps Engineer');

      const bySearch = await getApplicantAnalytics({ search: '  qa  ' });
      expect(bySearch.tableData).toHaveLength(1);
      expect(bySearch.tableData[0].position).toBe('QA Automation Engineer');
    });

    test('returns zeroed totals when filters match no rows', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      const result = await getApplicantAnalytics({ search: 'nonexistent-role' });

      expect(result.tableData).toEqual([]);
      expect(result.totals).toEqual({
        total: 0,
        newApplicants: 0,
        shortlisted: 0,
        rejected: 0,
        pending: 0,
        avgScore: 0,
      });
      expect(result.departments).toHaveLength(4);
      expect(result.positions).toHaveLength(6);
    });

    test('falls back gracefully to baseline data when DB query fails', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      db.query.mockRejectedValueOnce(new Error('DB connection lost'));

      const result = await getApplicantAnalytics();

      expect(warnSpy).toHaveBeenCalledWith(
        '[AnalyticsModel] Live DB query warning:',
        'DB connection lost'
      );
      expect(result.tableData).toHaveLength(6);
      expect(result.totals.total).toBe(167);
      warnSpy.mockRestore();
    });

    test('aggregates live PostgreSQL applications counts, 7-day new count, and avgScore per vacancy', async () => {
      const recentDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
      const oldDate = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString();

      db.query.mockImplementation(async (sql) => {
        if (String(sql).includes('FROM vacancies')) {
          return {
            rows: [{ id: 10, title: 'Cloud Architect', department: 'Engineering', status: 'active' }],
          };
        }
        if (String(sql).includes('FROM applications')) {
          return {
            rows: [
              { id: 1, vacancy_id: 10, vacancy_title: 'Cloud Architect', vacancy_department: 'Engineering', status: 'shortlisted', overall_score: '90', applied_at: recentDate },
              { id: 2, vacancy_id: 10, vacancy_title: 'Cloud Architect', vacancy_department: 'Engineering', status: 'applied', overall_score: '70', applied_at: recentDate },
              { id: 3, vacancy_id: 10, vacancy_title: 'Cloud Architect', vacancy_department: 'Engineering', status: 'rejected', overall_score: '50', applied_at: oldDate },
            ],
          };
        }
        return { rows: [] };
      });

      const result = await getApplicantAnalytics();

      expect(result.tableData).toHaveLength(1);
      expect(result.tableData[0]).toEqual({
        id: 'V-10',
        position: 'Cloud Architect',
        department: 'Engineering',
        total: 3,
        newApplicants: 2,
        shortlisted: 1,
        rejected: 1,
        pending: 1,
        avgScore: 70,
      });
      expect(result.totals).toEqual({
        total: 3,
        newApplicants: 2,
        shortlisted: 1,
        rejected: 1,
        pending: 1,
        avgScore: 70,
      });
    });
  });

  // =========================================================================
  // 2. getAssessmentAnalytics
  // =========================================================================
  describe('getAssessmentAnalytics', () => {
    test('returns default zero-evaluation metrics when no evaluations exist', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{ id: 1, candidate_name: 'Alice Fernando', evaluation_id: null }],
      });

      const result = await getAssessmentAnalytics();

      expect(result.panelEvaluations).toEqual([]);
      expect(result.stats).toEqual([
        { label: 'Evaluations Completed', value: 0, change: '0 recommended for hire' },
        { label: 'Hire Recommendation Rate', value: '0%', change: 'No evaluations yet' },
        { label: 'Avg Assessment Score', value: '90%', change: '4.5 / 5 rating' },
        { label: 'Rejected Candidates', value: 0, change: 'Decision logged' },
      ]);
      expect(result.scoreDistribution.every((band) => band.count === 0 && band.pct === 0)).toBe(
        true
      );
    });

    test('maps live DB evaluations, defaults, recommendation labels, and score distribution', async () => {
      db.query.mockResolvedValueOnce({
        rows: [
          {
            id: 10,
            evaluation_id: 101,
            candidate_name: 'Alice Fernando',
            job_position: 'Senior Software Engineer',
            round: 'System Architecture',
            comm_skills: 5,
            tech_skills: 5,
            problem_solving: 5,
            teamwork: 4,
            overall_rating: '4.5',
            recommendation: 'HIRE',
            evaluated_by: 'Kamal Tech',
          },
          {
            id: 11,
            evaluation_id: 102,
            candidate_name: 'Nimal Silva',
            job_position: null,
            round: null,
            comm_skills: null,
            tech_skills: null,
            problem_solving: null,
            teamwork: null,
            overall_rating: '3.5',
            recommendation: 'REJECT',
            evaluated_by: null,
          },
          {
            id: 12,
            evaluation_id: 103,
            candidate_name: 'Kamal Perera',
            job_position: 'Backend Engineer',
            round: 'Technical Interview',
            comm_skills: 4,
            tech_skills: 4,
            problem_solving: 4,
            teamwork: 4,
            overall_rating: null,
            recommendation: 'HOLD',
            evaluated_by: 'Nayana HR',
          },
        ],
      });

      const result = await getAssessmentAnalytics();

      expect(result.panelEvaluations).toHaveLength(3);
      expect(result.panelEvaluations[0]).toEqual({
        id: 'E-LIVE-101',
        candidate: 'Alice Fernando',
        role: 'Senior Software Engineer',
        round: 'System Architecture',
        comm: 5,
        tech: 5,
        problem: 5,
        teamwork: 4,
        overall: '4.5 / 5',
        recommendation: 'Hire',
        evaluatedBy: 'Kamal Tech',
      });
      expect(result.panelEvaluations[1]).toMatchObject({
        id: 'E-LIVE-102',
        role: 'Senior Software Engineer',
        round: 'Technical Interview',
        comm: 4,
        tech: 5,
        problem: 4,
        teamwork: 4,
        overall: '3.5 / 5',
        recommendation: 'Reject',
        evaluatedBy: 'Saman Tech',
      });
      expect(result.panelEvaluations[2]).toMatchObject({
        overall: '4.5 / 5',
        recommendation: 'Hold',
      });

      // (4.5 + 3.5 + 4.5) / 3 = 4.1667 -> 83%
      expect(result.stats).toEqual([
        { label: 'Evaluations Completed', value: 3, change: '1 recommended for hire' },
        { label: 'Hire Recommendation Rate', value: '33%', change: 'Active decision rate' },
        { label: 'Avg Assessment Score', value: '83%', change: '4.2 / 5 rating' },
        { label: 'Rejected Candidates', value: 1, change: 'Decision logged' },
      ]);

      expect(result.scoreDistribution[0]).toMatchObject({ range: '81–100 Score', count: 2, pct: 67 });
      expect(result.scoreDistribution[1]).toMatchObject({ range: '61–80 Score', count: 1, pct: 33 });
    });

    test('dynamically bins evaluations across lower score bands including 41-60, 21-40, and 0-20', async () => {
      db.query.mockResolvedValueOnce({
        rows: [
          { id: 21, evaluation_id: 201, candidate_name: 'Candidate A', overall_rating: '2.5', recommendation: 'HOLD' },
          { id: 22, evaluation_id: 202, candidate_name: 'Candidate B', overall_rating: '1.5', recommendation: 'REJECT' },
          { id: 23, evaluation_id: 203, candidate_name: 'Candidate C', overall_rating: '0.5', recommendation: 'REJECT' },
          { id: 24, evaluation_id: 204, candidate_name: 'Candidate D', overall_rating: '0', recommendation: 'REJECT' },
        ],
      });

      const result = await getAssessmentAnalytics();

      expect(result.scoreDistribution).toEqual([
        { range: '81–100 Score', label: 'High Distinction', count: 0, pct: 0, color: '#22C55E' },
        { range: '61–80 Score', label: 'Good Performance', count: 0, pct: 0, color: '#22C55E' },
        { range: '41–60 Score', label: 'Average Score', count: 1, pct: 25, color: '#F0B90B' },
        { range: '21–40 Score', label: 'Needs Improvement', count: 1, pct: 25, color: '#E63946' },
        { range: '0–20 Score', label: 'Below Threshold', count: 2, pct: 50, color: '#E63946' },
      ]);
      expect(result.panelEvaluations[3].overall).toBe('0.0 / 5');
    });
  });

  // =========================================================================
  // 3. getShortlistingAnalytics
  // =========================================================================
  describe('getShortlistingAnalytics', () => {
    test('merges live slot statuses into baseline candidates and computes pipeline stats', async () => {
      db.query.mockResolvedValueOnce({
        rows: [
          { id: 1, candidate_name: 'Alice Fernando', slot_status: 'COMPLETED' },
          { id: 2, candidate_name: 'Dinesh Mendis', slot_status: 'SCHEDULED' },
        ],
      });

      const result = await getShortlistingAnalytics();

      expect(result.candidates).toHaveLength(9);
      const alice = result.candidates.find((c) => c.id === 'APP-001');
      const dinesh = result.candidates.find((c) => c.id === 'APP-004');
      expect(alice.status).toBe('INTERVIEWED');
      expect(dinesh.status).toBe('ALLOCATED');

      // 4 allocated/interviewed (APP-001..APP-004), 5 pending shortlisted (APP-005..APP-009)
      expect(result.stats).toEqual([
        { label: 'Total Shortlisted', value: 9 },
        { label: 'Shortlist Rate', value: '19%' },
        { label: 'Allocated to Slot', value: 4 },
        { label: 'Pending Slot Allocation', value: 5 },
      ]);
      expect(result.criteriaMetrics).toHaveLength(5);
    });

    test('filters shortlisting candidates by role, status, and search term and recalculates criteria', async () => {
      db.query.mockResolvedValue({ rows: [] });

      const byRole = await getShortlistingAnalytics({ role: 'UI/UX' });
      expect(byRole.candidates).toHaveLength(1);
      expect(byRole.candidates[0].name).toBe('Malith Senanayake');

      const byStatus = await getShortlistingAnalytics({ status: 'allocated' });
      expect(byStatus.candidates).toHaveLength(3);
      expect(byStatus.candidates.every((c) => c.status === 'ALLOCATED')).toBe(true);

      const bySearch = await getShortlistingAnalytics({ search: '  Sanduni  ' });
      expect(bySearch.candidates).toHaveLength(1);
      expect(bySearch.candidates[0].id).toBe('APP-005');

      const empty = await getShortlistingAnalytics({ search: 'no-match-xyz' });
      expect(empty.candidates).toEqual([]);
      expect(empty.criteriaMetrics.every((m) => m.pct === 0 && m.total === 0)).toBe(true);
    });
  });

  // =========================================================================
  // 4. getRecruitmentProgress
  // =========================================================================
  describe('getRecruitmentProgress', () => {
    test('deduplicates slots by id, builds progress stats, funnel stages, and formatted stage records', async () => {
      db.query.mockResolvedValueOnce({
        rows: [
          {
            id: 1,
            job_position: 'Senior Software Engineer',
            round: 'Technical Interview',
            interview_date: '2026-11-25T00:00:00.000Z',
            start_time: '09:00 AM',
            end_time: '10:00 AM',
            interview_type: 'Online',
            slot_status: 'COMPLETED',
            candidate_name: 'Alice Fernando',
            recommendation: 'HIRE',
          },
          // Duplicate slot row (e.g. joined evaluation) should not be counted twice in allSlots
          {
            id: 1,
            job_position: 'Senior Software Engineer',
            round: 'Technical Interview',
            interview_date: '2026-11-25T00:00:00.000Z',
            start_time: '09:00 AM',
            end_time: '10:00 AM',
            interview_type: 'Online',
            slot_status: 'COMPLETED',
            candidate_name: 'Alice Fernando',
            recommendation: 'HIRE',
          },
          {
            id: 2,
            job_position: 'Backend Engineer',
            round: 'System Architecture',
            interview_date: '2026-11-26T00:00:00.000Z',
            start_time: '10:30 AM',
            end_time: '11:30 AM',
            interview_type: 'Physical',
            slot_status: 'RESCHEDULE_REQUESTED',
            candidate_name: 'Kamal Perera',
            recommendation: null,
          },
          {
            id: 3,
            job_position: null,
            round: null,
            interview_date: null,
            start_time: '01:00 PM',
            end_time: '02:00 PM',
            interview_type: null,
            slot_status: 'SCHEDULED',
            candidate_name: 'Nimal Silva',
            recommendation: null,
          },
          {
            id: 4,
            job_position: 'UI/UX Designer',
            round: 'Design Review',
            interview_date: null,
            start_time: '03:00 PM',
            end_time: '04:00 PM',
            interview_type: 'Online',
            slot_status: 'AVAILABLE',
            candidate_name: null,
            recommendation: null,
          },
        ],
      });

      const result = await getRecruitmentProgress();

      // 3 allocated slots (ids 1, 2, 3); 1 completed -> 33%
      expect(result.stats).toEqual([
        { label: 'Interview Progress', value: '33%', change: '1 of 3 completed' },
        { label: 'Completed Interviews', value: 1, change: '3 allocated candidates' },
        { label: 'Scheduled Interviews', value: 1, change: 'Upcoming sessions' },
        { label: 'Pending Reschedule', value: 1, change: 'Requires attention' },
      ]);

      expect(result.funnelStages).toHaveLength(7);
      expect(result.funnelStages[4]).toMatchObject({ stage: 'Interview Allocated', count: 3, pct: 6 });
      expect(result.funnelStages[5]).toMatchObject({ stage: 'Interview Completed', count: 1, pct: 2 });
      expect(result.funnelStages[6]).toMatchObject({ stage: 'Hired (Offer Accepted)', count: 2, pct: 4 });

      expect(result.stageRecords).toHaveLength(4);
      expect(result.stageRecords[0]).toMatchObject({
        id: 'SLOT-1',
        candidate: 'Alice Fernando',
        role: 'Senior Software Engineer',
        time: '09:00 AM – 10:00 AM',
        type: 'Online',
        stage: 'Technical Interview',
        status: 'COMPLETED',
      });
      expect(result.stageRecords[3]).toEqual({
        id: 'SLOT-4',
        candidate: '— (Open Slot)',
        role: 'UI/UX Designer',
        date: '02 Nov 2026',
        time: '03:00 PM – 04:00 PM',
        type: 'Online',
        stage: 'Design Review',
        status: 'AVAILABLE',
      });
    });

    test('handles empty live slots cleanly with 0% progress and baseline hired floor', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      const result = await getRecruitmentProgress();

      expect(result.stats[0]).toEqual({
        label: 'Interview Progress',
        value: '0%',
        change: '0 of 0 completed',
      });
      expect(result.stats[3].change).toBe('All confirmed');
      expect(result.stageRecords).toEqual([]);
      expect(result.funnelStages[6].count).toBe(1);
    });

    test('builds live shortlisting candidates and dynamic hiring funnel from applications rows', async () => {
      db.query.mockImplementation(async (sql) => {
        if (String(sql).includes('FROM applications')) {
          return {
            rows: [
              {
                id: 7,
                candidate_name: 'Maya Silva',
                vacancy_title: 'Cloud Architect',
                status: 'shortlisted',
                overall_score: '88',
                skills_score: '90',
                experience_score: '80',
                education_score: '85',
                projects_score: '78',
              },
              {
                id: 8,
                candidate_name: 'Kavin Perera',
                vacancy_title: 'Cloud Architect',
                status: 'applied',
                overall_score: '62',
                skills_score: '60',
                experience_score: '65',
                education_score: '70',
                projects_score: '55',
              },
            ],
          };
        }
        return {
          rows: [
            {
              id: 101,
              job_position: 'Cloud Architect',
              round: 'Technical Interview',
              interview_date: null,
              start_time: '10:00 AM',
              end_time: '11:00 AM',
              interview_type: 'Online',
              slot_status: 'SCHEDULED',
              candidate_name: 'Maya Silva',
              recommendation: null,
            },
          ],
        };
      });

      const shortlisting = await getShortlistingAnalytics();
      expect(shortlisting.candidates).toHaveLength(1);
      expect(shortlisting.candidates[0]).toMatchObject({
        id: 'APP-007',
        name: 'Maya Silva',
        role: 'Cloud Architect',
        score: 88,
        expMatch: 'Matched',
        status: 'ALLOCATED',
        criteriaMet: '5/5 Criteria',
      });
      expect(shortlisting.stats[1]).toEqual({ label: 'Shortlist Rate', value: '50%' });

      const progress = await getRecruitmentProgress();
      expect(progress.funnelStages[0]).toMatchObject({ stage: 'Applied', count: 2, pct: 100 });
      expect(progress.funnelStages[1]).toMatchObject({ stage: 'CV Screened', count: 2, pct: 100 });
      expect(progress.funnelStages[2]).toMatchObject({ stage: 'Shortlisted', count: 1, pct: 50 });
      expect(progress.funnelStages[4]).toMatchObject({ stage: 'Interview Allocated', count: 1, pct: 50 });
    });
  });

  // =========================================================================
  // 5. getOverviewAnalytics
  // =========================================================================
  describe('getOverviewAnalytics', () => {
    test('aggregates applicant, assessment, shortlisting, and progress summaries into overview payload', async () => {
      db.query.mockImplementation(async (sql) => {
        if (String(sql).includes('FROM vacancies')) {
          return { rows: [] };
        }
        if (String(sql).includes('FROM assessment_submissions')) {
          return { rows: [] };
        }
        if (String(sql).includes('FROM applications')) {
          return { rows: [] };
        }
        return {
          rows: [
            {
              id: 1,
              job_position: 'Senior Software Engineer',
              round: 'Technical Interview',
              interview_date: null,
              start_time: '09:00 AM',
              end_time: '10:00 AM',
              interview_type: 'Online',
              slot_status: 'COMPLETED',
              candidate_name: 'Alice Fernando',
              evaluation_id: 1,
              overall_rating: '5.0',
              recommendation: 'HIRE',
            },
          ],
        };
      });

      const result = await getOverviewAnalytics();

      expect(db.query).toHaveBeenCalledTimes(10);
      expect(result).toHaveProperty('applicantSummary');
      expect(result.applicantSummary.total).toBe(167);
      expect(result.assessmentSummary).toHaveLength(4);
      expect(result.shortlistingSummary).toHaveLength(4);
      expect(result.progressSummary).toHaveLength(4);
      expect(result.funnel).toHaveLength(7);
      expect(result.funnel[4].count).toBe(1);
      expect(result.vacancyBreakdown).toHaveLength(6);
      expect(result.scheduledInterviews).toHaveLength(1);
      expect(result.scheduledInterviews[0]).toMatchObject({
        id: 'SLOT-1',
        candidate: 'Alice Fernando',
        status: 'COMPLETED',
      });
    });
  });
});
