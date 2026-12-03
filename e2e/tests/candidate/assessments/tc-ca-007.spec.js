/**
 * tests/candidate/assessments/tc-ca-007.spec.js
 *
 * Test Case ID: TC-CA-007
 * Test Scenario: Completed Status & Score Sync on Candidate Assessments List
 *
 * Preconditions:
 *  - Application is running at http://localhost:8080
 *  - Seeded candidate account exists (candidate@intellihire.com / Candidate@2026)
 *
 * Test Steps:
 *  1. Log in as candidate and ensure at least 1 active assessment has a candidate submission
 *  2. Navigate to /candidate/my-assessments and wait for GET /api/assessments & /my-submissions
 *  3. Click the 'Completed' status filter button (button:text-is("Completed"))
 *  4. Verify at least 1 completed assessment card (.cap-question-card) is visible
 *  5. Verify the card displays 'Completed' badge and 'Score:' summary block
 */

const { test, expect } = require('@playwright/test');
const {
  BASE_URL,
  DEMO_CANDIDATE_EMAIL,
  DEMO_CANDIDATE_PASSWORD,
} = require('../../helpers/api');

async function ensureCandidateLoginAndSubmission(page) {
  let token = null;
  try {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: DEMO_CANDIDATE_EMAIL,
        password: DEMO_CANDIDATE_PASSWORD,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      token = data.token;
      await page.addInitScript(({ t, user }) => {
        localStorage.setItem('intellihire_token', t);
        localStorage.setItem('intellihire_user', JSON.stringify(user));
      }, { t: data.token, user: data.user });
    }
  } catch (err) {
    // Fallback to UI login below
  }

  // Ensure an active assessment has a submission if one exists in DB
  if (token) {
    try {
      const [assessRes, subsRes] = await Promise.all([
        fetch(`${BASE_URL}/assessments`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${BASE_URL}/assessments/my-submissions`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (assessRes.ok && subsRes.ok) {
        const assessData = await assessRes.json();
        const subsData = await subsRes.json();
        const assessments = assessData?.assessments || [];
        const submissions = subsData?.submissions || [];
        const active = assessments.find((a) => ['active', 'published'].includes(String(a.status || '').toLowerCase()));
        if (active && submissions.length === 0) {
          await fetch(`${BASE_URL}/assessments/${active.assessmentCode || active.id}/submit`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ answers: {}, timeSpentSeconds: 120 }),
          });
        }
      }
    } catch (err) {
      // Non-fatal
    }
  }

  const waitSubs = page.waitForResponse(
    (res) => res.url().includes('/api/assessments/my-submissions') && res.request().method() === 'GET',
    { timeout: 10_000 }
  ).catch(() => null);

  await page.goto('/candidate/my-assessments', { waitUntil: 'domcontentloaded' });
  if (page.url().includes('/signin')) {
    await page.locator('#email').fill(DEMO_CANDIDATE_EMAIL);
    await page.locator('#password').fill(DEMO_CANDIDATE_PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL('**/candidate/**', { waitUntil: 'domcontentloaded', timeout: 12_000 });
    await page.goto('/candidate/my-assessments', { waitUntil: 'domcontentloaded' });
  }

  await waitSubs;
  await page.waitForTimeout(250);
}

test.describe('TC-CA-007: Completed Status & Score Sync Suite', () => {

  test('TC-CA-07: Displays Completed status and synced score on Candidate Assessments List', async ({ page }) => {
    // Step 1 & 2: Login and load candidate assessments with submissions
    await ensureCandidateLoginAndSubmission(page);

    // Step 3: Click 'Completed' status filter tab
    const completedTab = page.locator('button:text-is("Completed")');
    await expect(completedTab).toBeVisible({ timeout: 10_000 });
    await completedTab.click();

    // Step 4 & 5: Verify completed card displays Completed badge and Score
    const cards = page.locator('.cap-question-card');
    await expect(cards.first()).toBeVisible({ timeout: 10_000 });
    await expect(cards.first()).toContainText('Completed');
    await expect(cards.first()).toContainText('Score:');
  });

});
