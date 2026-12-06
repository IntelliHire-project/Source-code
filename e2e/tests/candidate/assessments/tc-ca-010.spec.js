/**
 * tests/candidate/assessments/tc-ca-010.spec.js
 *
 * Test Case ID: TC-CA-010
 * Test Scenario: Recruiter Grading Drawer — Manual Score, Comment & Shortlist Persist
 *
 * Preconditions:
 *  - Application is running at http://localhost:8080
 *  - Seeded recruiter & candidate accounts exist
 *
 * Test Steps:
 *  1. Ensure at least 1 candidate submission exists in database
 *  2. Log in as recruiter, open /recruiter/assessments, and switch to 'Candidate Results' tab
 *  3. Click 'Review & Evaluate' / 'Evaluate' (.am-btn--review) on the candidate submission row
 *  4. Verify .am-grading-drawer opens
 *  5. Enter manual scores (.am-score-input) and comments (.am-form-textarea) if manual questions exist
 *  6. Select 'Shortlist' recommendation button (.am-rec-opt)
 *  7. Click 'Finalize Review & Unlock Report' / 'Update Evaluation & Grades' and assert PUT /evaluate returns HTTP 200
 *  8. Verify .am-notice banner displays, row shows 'Graded' & 'Shortlist', and status persists after reload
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
          body: JSON.stringify({ answers: { Q1: 0 }, timeSpentSeconds: 240 }),
        });
      }
    }
  } catch (err) {
    // Non-fatal
  }
}

async function loginAsRecruiterAndOpenResults(page) {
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
    }
  } catch (err) {
    // Fallback below
  }

  await page.goto('/recruiter/assessments', { waitUntil: 'domcontentloaded' });
  if (page.url().includes('/signin')) {
    await page.locator('#email').fill(DEMO_RECRUITER_EMAIL);
    await page.locator('#password').fill(DEMO_RECRUITER_PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL('**/recruiter/**', { waitUntil: 'domcontentloaded', timeout: 12_000 });
    await page.goto('/recruiter/assessments', { waitUntil: 'domcontentloaded' });
  }

  const subsPromise = page.waitForResponse(
    (res) => res.url().includes('/api/assessments/submissions') && res.request().method() === 'GET',
    { timeout: 10_000 }
  ).catch(() => null);

  await page.locator('.am-tab-btn').nth(2).click();
  await subsPromise;
}

test.describe('TC-CA-010: Recruiter Grading Drawer & Evaluation Persistence Suite', () => {

  test('TC-CA-10: Grades candidate submission in drawer, selects Shortlist, saves to DB, and verifies reload', async ({ page }) => {
    // Step 1: Ensure live submission exists
    await ensureAtLeastOneSubmission();

    // Step 2: Login and open Candidate Results tab
    await loginAsRecruiterAndOpenResults(page);

    const firstRow = page.locator('.am-table tbody tr').first();
    await expect(firstRow).toBeVisible({ timeout: 10_000 });

    // Step 3 & 4: Open Grading Drawer
    await firstRow.locator('button.am-btn--review').click();
    const drawer = page.locator('.am-grading-drawer');
    await expect(drawer).toBeVisible({ timeout: 5_000 });

    // Step 5: Fill manual score inputs and evaluator comments if present
    const scoreInputs = drawer.locator('input.am-score-input');
    const scoreCount = await scoreInputs.count();
    for (let i = 0; i < scoreCount; i += 1) {
      const maxAttr = await scoreInputs.nth(i).getAttribute('max');
      const maxPts = Number(maxAttr) || 10;
      await scoreInputs.nth(i).fill(String(Math.max(1, Math.round(maxPts * 0.8))));
    }

    const commentBoxes = drawer.locator('textarea.am-form-textarea');
    const commentCount = await commentBoxes.count();
    for (let i = 0; i < commentCount; i += 1) {
      await commentBoxes.nth(i).fill(`Solid technical response verified via E2E [${i + 1}].`);
    }

    // Step 6: Select 'Shortlist' recommendation
    const shortlistBtn = drawer.locator('.am-rec-selector button:has-text("Shortlist")');
    await shortlistBtn.click();
    await expect(shortlistBtn).toHaveClass(/selected/);

    // Step 7: Save evaluation and intercept PUT /evaluate
    const evalPromise = page.waitForResponse(
      (res) => res.url().includes('/evaluate') && res.request().method() === 'PUT',
      { timeout: 10_000 }
    );

    await drawer.locator('.am-grading-footer button.am-btn--primary').click();
    const evalRes = await evalPromise;
    expect(evalRes.status()).toBe(200);

    // Step 8: Verify drawer closes, notice banner renders, and row shows Graded & Shortlist
    await expect(drawer).toBeHidden({ timeout: 5_000 });
    await expect(page.locator('.am-notice')).toContainText('Technical evaluation finalized');
    await expect(firstRow).toContainText('Graded');
    await expect(firstRow).toContainText('Shortlist');

    // Reload and verify persisted Graded & Shortlist state from PostgreSQL
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('.am-tab-btn').nth(2).click();
    await expect(page.locator('.am-table tbody tr').first()).toContainText('Graded', { timeout: 10_000 });
    await expect(page.locator('.am-table tbody tr').first()).toContainText('Shortlist');
  });

});
