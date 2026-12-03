/**
 * tests/candidate/assessments/tc-ca-009.spec.js
 *
 * Test Case ID: TC-CA-009
 * Test Scenario: Per-Assessment Candidate Results Page KPIs & Live Table
 *
 * Preconditions:
 *  - Application is running at http://localhost:8080
 *  - Seeded recruiter & candidate accounts exist
 *
 * Test Steps:
 *  1. Ensure at least 1 candidate submission exists for an assessment in database
 *  2. Log in as recruiter and navigate to /recruiter/assessments/:assessmentId/candidates
 *  3. Wait for GET /api/assessments/:id/submissions to finish
 *  4. Verify 'Candidate Results' heading and all 4 .acr-summary KPI cards (Submitted, Graded, Needs Review, Average Score)
 *  5. Verify live candidate row in .acr-table displays candidate name, score, status badge, time used, and 'View Report' button
 *  6. Test candidate search filter (.acr-search input) and click 'View Report' to verify navigation to /recruiter/assessments/report/:id
 */

const { test, expect } = require('@playwright/test');
const {
  BASE_URL,
  DEMO_RECRUITER_EMAIL,
  DEMO_RECRUITER_PASSWORD,
  DEMO_CANDIDATE_EMAIL,
  DEMO_CANDIDATE_PASSWORD,
} = require('../../helpers/api');

async function ensureSubmissionAndGetAssessmentId() {
  try {
    const candLogin = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: DEMO_CANDIDATE_EMAIL,
        password: DEMO_CANDIDATE_PASSWORD,
      }),
    });
    if (!candLogin.ok) return 'A-1001';
    const { token } = await candLogin.json();

    const [subsRes, assessRes] = await Promise.all([
      fetch(`${BASE_URL}/assessments/my-submissions`, { headers: { Authorization: `Bearer ${token}` } }),
      fetch(`${BASE_URL}/assessments`, { headers: { Authorization: `Bearer ${token}` } }),
    ]);

    const subsData = subsRes.ok ? await subsRes.json() : {};
    const assessData = assessRes.ok ? await assessRes.json() : {};
    const submissions = subsData?.submissions || [];
    const assessments = assessData?.assessments || [];

    if (submissions.length > 0) {
      return submissions[0].assessmentCode || submissions[0].assessmentId || 'A-1001';
    }

    if (assessments.length > 0) {
      const target = assessments.find((a) => ['active', 'published'].includes(String(a.status || '').toLowerCase())) || assessments[0];
      const code = target.assessmentCode || target.id;
      await fetch(`${BASE_URL}/assessments/${code}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ answers: { Q1: 0 }, timeSpentSeconds: 210 }),
      });
      return code;
    }
  } catch (err) {
    // Fallback below
  }
  return 'A-1001';
}

async function loginAsRecruiter(page, targetPath) {
  const waitSubs = () =>
    page.waitForResponse(
      (res) => res.url().includes('/submissions') && res.request().method() === 'GET',
      { timeout: 10_000 }
    ).catch(() => null);

  try {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: DEMO_RECRUITER_EMAIL,
        password: DEMO_RECRUITER_PASSWORD,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      await page.addInitScript(({ token, user }) => {
        localStorage.setItem('intellihire_token', token);
        localStorage.setItem('intellihire_user', JSON.stringify(user));
      }, { token: data.token, user: data.user });

      const apiPromise = waitSubs();
      await page.goto(targetPath, { waitUntil: 'domcontentloaded' });
      await apiPromise;
      await page.waitForTimeout(200);
      return;
    }
  } catch (err) {
    // Fallback to UI login
  }

  await page.goto('/signin', { waitUntil: 'domcontentloaded' });
  await page.locator('#email').fill(DEMO_RECRUITER_EMAIL);
  await page.locator('#password').fill(DEMO_RECRUITER_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL('**/recruiter/**', { waitUntil: 'domcontentloaded', timeout: 12_000 });

  const apiPromise = waitSubs();
  await page.goto(targetPath, { waitUntil: 'domcontentloaded' });
  await apiPromise;
  await page.waitForTimeout(200);
}

test.describe('TC-CA-009: Per-Assessment Candidate Results Page Suite', () => {

  test('TC-CA-09: Displays live per-assessment KPIs, candidate rows, search, and View Report redirect', async ({ page }) => {
    // Step 1: Ensure live submission exists and get assessment ID
    const assessmentId = await ensureSubmissionAndGetAssessmentId();

    // Step 2 & 3: Open /recruiter/assessments/:assessmentId/candidates
    await loginAsRecruiter(page, `/recruiter/assessments/${assessmentId}/candidates`);

    // Step 4: Verify heading and 4 KPI cards
    await expect(page.locator('.af-page-title h1')).toHaveText('Candidate Results', { timeout: 10_000 });
    const kpiCards = page.locator('.acr-summary article');
    await expect(kpiCards).toHaveCount(4);
    await expect(page.locator('.acr-summary')).toContainText('Submitted');
    await expect(page.locator('.acr-summary')).toContainText('Graded');
    await expect(page.locator('.acr-summary')).toContainText('Needs Review');
    await expect(page.locator('.acr-summary')).toContainText('Average Score');

    // Step 5: Verify live candidate row and View Report button
    const rows = page.locator('.acr-table article');
    await expect(rows.first()).toBeVisible({ timeout: 10_000 });
    const candidateName = ((await rows.first().locator('.acr-candidate strong').textContent()) || '').trim();
    expect(candidateName.length).toBeGreaterThan(0);

    await expect(rows.first().locator('.acr-status')).toBeVisible();
    const viewReportBtn = rows.first().locator('button:has-text("View Report")');
    await expect(viewReportBtn).toBeVisible();
    await expect(viewReportBtn).toBeEnabled();

    // Step 6: Test search input & click View Report
    const searchInput = page.locator('.acr-search input');
    await searchInput.fill(candidateName);
    await expect(rows.first()).toContainText(candidateName);
    await searchInput.fill('');

    await viewReportBtn.click();
    await expect(page).toHaveURL(/\/recruiter\/assessments\/report\//, { timeout: 10_000 });
  });

});
