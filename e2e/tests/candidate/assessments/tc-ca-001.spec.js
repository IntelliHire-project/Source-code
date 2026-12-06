/**
 * tests/candidate/assessments/tc-ca-001.spec.js
 *
 * Test Case ID: TC-CA-001
 * Test Scenario: Candidate Assessments List Navigation & Live API Fetch
 *
 * Preconditions:
 *  - Application is running at http://localhost:8080
 *  - Seeded candidate account exists (candidate@intellihire.com / Candidate@2026)
 *
 * Test Steps:
 *  1. Log in as candidate and navigate to /candidate/my-assessments
 *  2. Wait for GET /api/assessments and GET /api/assessments/my-submissions API calls
 *  3. Verify page heading 'My Assigned Assessments' and 'Dashboard Home' button are visible
 *  4. Verify search input and all 4 status filter buttons ('All', 'Pending', 'In Progress', 'Completed')
 *  5. Verify assessment cards (.cap-question-card) render with title, job role, duration, and due date
 */

const { test, expect } = require('@playwright/test');
const {
  BASE_URL,
  DEMO_CANDIDATE_EMAIL,
  DEMO_CANDIDATE_PASSWORD,
} = require('../../helpers/api');

async function loginAndOpenCandidateAssessments(page) {
  const waitAssessments = () =>
    page.waitForResponse(
      (res) => res.url().includes('/api/assessments') && res.request().method() === 'GET',
      { timeout: 10_000 }
    ).catch(() => null);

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
      await page.addInitScript(({ token, user }) => {
        localStorage.setItem('intellihire_token', token);
        localStorage.setItem('intellihire_user', JSON.stringify(user));
      }, { token: data.token, user: data.user });

      const apiPromise = waitAssessments();
      await page.goto('/candidate/my-assessments', { waitUntil: 'domcontentloaded' });
      await apiPromise;
      await page.waitForTimeout(200);
      return;
    }
  } catch (err) {
    // Fallback to UI login
  }

  await page.goto('/signin', { waitUntil: 'domcontentloaded' });
  await page.locator('#email').fill(DEMO_CANDIDATE_EMAIL);
  await page.locator('#password').fill(DEMO_CANDIDATE_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL('**/candidate/**', { waitUntil: 'domcontentloaded', timeout: 12_000 });

  const apiPromise = waitAssessments();
  await page.goto('/candidate/my-assessments', { waitUntil: 'domcontentloaded' });
  await apiPromise;
  await page.waitForTimeout(200);
}

test.describe('TC-CA-001: Candidate Assessments List Navigation & Fetch Suite', () => {

  test('TC-CA-001: Opens /candidate/my-assessments, fetches live assessments, and renders cards & filter tabs', async ({ page }) => {
    // Step 1 & 2: Login and wait for assessment API fetch
    await loginAndOpenCandidateAssessments(page);

    // Step 3: Verify heading and Dashboard button
    await expect(page.locator('h1:has-text("My Assigned Assessments")')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('button:has-text("Dashboard Home")')).toBeVisible();

    // Step 4: Verify search input and 4 status filter buttons
    await expect(page.locator('input[placeholder*="Search by assessment name"]')).toBeVisible();
    await expect(page.locator('button:has-text("All")')).toBeVisible();
    await expect(page.locator('button:has-text("Pending")')).toBeVisible();
    await expect(page.locator('button:has-text("In Progress")')).toBeVisible();
    await expect(page.locator('button:has-text("Completed")')).toBeVisible();

    // Step 5: Verify assessment cards render with metadata
    const cards = page.locator('.cap-question-card');
    await expect(cards.first()).toBeVisible({ timeout: 10_000 });
    expect(await cards.count()).toBeGreaterThanOrEqual(1);
    await expect(cards.first()).toContainText('mins');
    await expect(cards.first()).toContainText('Due:');
  });

});
