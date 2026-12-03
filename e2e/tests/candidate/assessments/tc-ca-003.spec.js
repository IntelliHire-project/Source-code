/**
 * tests/candidate/assessments/tc-ca-003.spec.js
 *
 * Test Case ID: TC-CA-003
 * Test Scenario: Assessment Launch & Pre-Test Instructions Modal
 *
 * Preconditions:
 *  - Application is running at http://localhost:8080
 *  - Seeded candidate account exists (candidate@intellihire.com / Candidate@2026)
 *
 * Test Steps:
 *  1. Log in as candidate and navigate to /candidate/my-assessments
 *  2. Click 'Start Assessment' (or 'Continue Assessment') on an available card (or open /a/A-001)
 *  3. Verify URL navigates to /a/:assessmentId
 *  4. Verify pre-test Instructions modal (.cap-modal-box) is visible with Duration, Questions, Pass Score, and instructions
 *  5. Click 'Start Assessment Session' button
 *  6. Verify instructions modal closes, countdown timer (.cap-timer-pill) starts, and Question 1 (.cap-q-prompt) renders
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

test.describe('TC-CA-003: Assessment Launch & Instructions Modal Suite', () => {

  test('TC-CA-003: Launches assessment from list, inspects instructions modal, and starts live session', async ({ page }) => {
    // Step 1: Login and open Candidate Assessments List
    await loginAndOpenCandidateAssessments(page);

    const startBtn = page.locator('.cap-question-card button.cap-btn-prim').first();
    if ((await startBtn.count()) > 0) {
      // Step 2: Click Start / Continue Assessment button on card
      await startBtn.click();
    } else {
      // Fallback if all assigned assessments are already completed
      await page.goto('/a/A-001', { waitUntil: 'domcontentloaded' });
    }

    // Step 3: Verify navigation to /a/:assessmentId
    await expect(page).toHaveURL(/\/a\//, { timeout: 10_000 });

    // Step 4: Verify Instructions modal & summary cards
    const modal = page.locator('.cap-modal-box');
    await expect(modal).toBeVisible({ timeout: 10_000 });
    await expect(modal.locator('.cap-modal-title')).toBeVisible();
    await expect(modal).toContainText('Duration');
    await expect(modal).toContainText('Questions');
    await expect(modal).toContainText('Pass Score');
    await expect(modal.locator('button:has-text("Cancel & Exit")')).toBeVisible();

    const beginBtn = modal.locator('button:has-text("Start Assessment Session")');
    await expect(beginBtn).toBeVisible();

    // Step 5: Click Start Assessment Session
    await beginBtn.click();

    // Step 6: Verify modal closes, timer is visible, and Question 1 renders
    await expect(modal).toBeHidden();
    await expect(page.locator('.cap-timer-pill')).toBeVisible();
    await expect(page.locator('.cap-q-prompt')).toContainText('Question 1:');
  });

});
