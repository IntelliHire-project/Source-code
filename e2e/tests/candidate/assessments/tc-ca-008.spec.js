/**
 * tests/candidate/assessments/tc-ca-008.spec.js
 *
 * Test Case ID: TC-CA-008
 * Test Scenario: Recruiter Candidate Results Tab Live Submission Table & Search
 *
 * Preconditions:
 *  - Application is running at http://localhost:8080
 *  - Seeded recruiter & candidate accounts exist
 *
 * Test Steps:
 *  1. Ensure at least 1 candidate submission exists in database (submitting via API if none exist)
 *  2. Log in as recruiter and navigate to /recruiter/assessments
 *  3. Click the 'Candidate Results' tab (.am-tab-btn.nth(2)) and wait for GET /api/assessments/submissions
 *  4. Verify all 4 KPI summary cards (.am-stat-card) and live submission rows (.am-table tbody tr) render
 *  5. Search candidate name in toolbar search input, verify match, test empty state, and clear search
 */

const { test, expect } = require('@playwright/test');
const {
  BASE_URL,
  DEMO_RECRUITER_EMAIL,
  DEMO_RECRUITER_PASSWORD,
  DEMO_CANDIDATE_EMAIL,
  DEMO_CANDIDATE_PASSWORD,
} = require('../../helpers/api');

async function ensureAtLeastOneSubmission() {
  try {
    const loginRes = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: DEMO_CANDIDATE_EMAIL,
        password: DEMO_CANDIDATE_PASSWORD,
      }),
    });
    if (!loginRes.ok) return;
    const { token } = await loginRes.json();

    const [subsRes, assessRes] = await Promise.all([
      fetch(`${BASE_URL}/assessments/my-submissions`, { headers: { Authorization: `Bearer ${token}` } }),
      fetch(`${BASE_URL}/assessments`, { headers: { Authorization: `Bearer ${token}` } }),
    ]);

    if (subsRes.ok && assessRes.ok) {
      const subsData = await subsRes.json();
      const assessData = await assessRes.json();
      const submissions = subsData?.submissions || [];
      const assessments = assessData?.assessments || [];
      if (submissions.length === 0 && assessments.length > 0) {
        const target = assessments.find((a) => ['active', 'published'].includes(String(a.status || '').toLowerCase())) || assessments[0];
        await fetch(`${BASE_URL}/assessments/${target.assessmentCode || target.id}/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ answers: { Q1: 0 }, timeSpentSeconds: 185 }),
        });
      }
    }
  } catch (err) {
    // Non-fatal
  }
}

async function loginAsRecruiter(page) {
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
      await page.goto('/recruiter/assessments', { waitUntil: 'domcontentloaded' });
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
  await page.goto('/recruiter/assessments', { waitUntil: 'domcontentloaded' });
}

test.describe('TC-CA-008: Recruiter Candidate Results Tab Suite', () => {

  test('TC-CA-08: Loads live candidate submissions in Candidate Results tab and filters by candidate name', async ({ page }) => {
    // Step 1: Ensure live candidate submission exists
    await ensureAtLeastOneSubmission();

    // Step 2: Login as recruiter and open Assessment Management
    await loginAsRecruiter(page);

    // Step 3: Click 'Candidate Results' tab and wait for GET /api/assessments/submissions
    const subsPromise = page.waitForResponse(
      (res) => res.url().includes('/api/assessments/submissions') && res.request().method() === 'GET',
      { timeout: 10_000 }
    ).catch(() => null);

    const resultsTab = page.locator('.am-tab-btn').nth(2);
    await expect(resultsTab).toContainText('Candidate Results', { timeout: 10_000 });
    await resultsTab.click();
    await expect(resultsTab).toHaveClass(/active/);
    await subsPromise;

    // Step 4: Verify 4 analytics KPI cards and live submission row(s)
    await expect(page.locator('.am-analytics-grid .am-stat-card')).toHaveCount(4);

    const rows = page.locator('.am-table tbody tr');
    await expect(rows.first()).toBeVisible({ timeout: 10_000 });
    await expect(rows.first().locator('.am-score-chip')).toBeVisible();
    await expect(rows.first().locator('button:has-text("Dossier")')).toBeVisible();

    const initialCount = await rows.count();
    const candidateName = ((await rows.first().locator('.am-candidate-cell strong').textContent()) || '').trim();
    expect(candidateName.length).toBeGreaterThan(0);

    // Step 5: Search candidate name, test empty state, then clear search
    const searchInput = page.locator('input[placeholder*="Search candidates by name"]');
    await searchInput.fill(candidateName);
    await expect(rows.first()).toContainText(candidateName);

    await searchInput.fill('NonExistentCandidateXYZ999');
    await expect(page.locator('.am-table-empty')).toBeVisible();
    await expect(page.locator('.am-table-empty')).toContainText('No candidates found');

    await searchInput.fill('');
    await expect(rows).toHaveCount(initialCount);
  });

});
