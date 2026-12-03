/**
 * tests/candidate/assessments/tc-ca-004.spec.js
 *
 * Test Case ID: TC-CA-004
 * Test Scenario: Countdown Timer, Question Navigator & Flagging
 *
 * Preconditions:
 *  - Application is running at http://localhost:8080
 *  - Seeded candidate account exists (candidate@intellihire.com / Candidate@2026)
 *
 * Test Steps:
 *  1. Log in as candidate, open an assessment, and click 'Start Assessment Session'
 *  2. Capture countdown timer text (.cap-timer-pill span), wait 1.5s, and verify timer decrements
 *  3. Click 'Flag Question' (.cap-btn-flag) on Question 1
 *  4. Verify button text updates to 'Flagged for Review', stats show '1 Flagged', and Q1 palette button gets .flagged class
 *  5. Click Question 2 (.cap-q-num-btn) in Question Navigator and verify Question 2 renders
 *  6. Click 'Previous Question' button and verify navigation returns to Question 1 with flagged state preserved
 */

const { test, expect } = require('@playwright/test');
const {
  BASE_URL,
  DEMO_CANDIDATE_EMAIL,
  DEMO_CANDIDATE_PASSWORD,
} = require('../../helpers/api');

async function loginAndStartAssessment(page) {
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
    }
  } catch (err) {
    // Fallback to UI login below
  }

  await page.goto('/candidate/my-assessments', { waitUntil: 'domcontentloaded' });
  if (page.url().includes('/signin')) {
    await page.locator('#email').fill(DEMO_CANDIDATE_EMAIL);
    await page.locator('#password').fill(DEMO_CANDIDATE_PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL('**/candidate/**', { waitUntil: 'domcontentloaded', timeout: 12_000 });
    await page.goto('/candidate/my-assessments', { waitUntil: 'domcontentloaded' });
  }

  await page.waitForTimeout(400);
  const startBtn = page.locator('.cap-question-card button.cap-btn-prim').first();
  if ((await startBtn.count()) > 0) {
    await startBtn.click();
  } else {
    await page.goto('/a/A-001', { waitUntil: 'domcontentloaded' });
  }

  const beginBtn = page.locator('.cap-modal-box button:has-text("Start Assessment Session")');
  await expect(beginBtn).toBeVisible({ timeout: 10_000 });
  await beginBtn.click();
  await expect(page.locator('.cap-modal-box')).toBeHidden();
}

test.describe('TC-CA-004: Countdown Timer, Question Navigator & Flagging Suite', () => {

  test('TC-CA-04: Verifies ticking countdown timer, flagging Q1, and navigating via Question Palette', async ({ page }) => {
    // Step 1: Login and start active assessment session
    await loginAndStartAssessment(page);

    // Step 2: Verify timer ticks down
    const timerTextLocator = page.locator('.cap-timer-pill span');
    await expect(timerTextLocator).toBeVisible();
    const initialTime = (await timerTextLocator.textContent()).trim();
    await page.waitForTimeout(1500);
    const updatedTime = (await timerTextLocator.textContent()).trim();
    expect(updatedTime).not.toBe(initialTime);

    // Step 3 & 4: Flag Question 1 and verify flag indicator & stats
    const flagBtn = page.locator('.cap-btn-flag');
    await expect(flagBtn).toContainText('Flag Question');
    await flagBtn.click();

    await expect(flagBtn).toContainText('Flagged for Review');
    await expect(flagBtn).toHaveClass(/flagged/);
    await expect(page.locator('.cap-q-stats')).toContainText('1 Flagged');

    const qButtons = page.locator('.cap-q-grid .cap-q-num-btn');
    await expect(qButtons.first()).toHaveClass(/flagged/);

    // Step 5: Navigate to Question 2 via palette
    if ((await qButtons.count()) > 1) {
      await qButtons.nth(1).click();
      await expect(page.locator('.cap-q-prompt')).toContainText('Question 2:');
      await expect(qButtons.nth(1)).toHaveClass(/active/);

      // Step 6: Return to Question 1 via Previous Question button and verify flag persisted
      await page.locator('.cap-nav-bar button:has-text("Previous Question")').click();
      await expect(page.locator('.cap-q-prompt')).toContainText('Question 1:');
      await expect(flagBtn).toContainText('Flagged for Review');
    }
  });

});
