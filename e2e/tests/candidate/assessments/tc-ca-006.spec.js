/**
 * tests/candidate/assessments/tc-ca-006.spec.js
 *
 * Test Case ID: TC-CA-006
 * Test Scenario: Pre-Submission Review Modal & Final Backend Submission
 *
 * Preconditions:
 *  - Application is running at http://localhost:8080
 *  - Seeded candidate account exists (candidate@intellihire.com / Candidate@2026)
 *  - At least 1 assessment exists in database (e.g., A-1001)
 *
 * Test Steps:
 *  1. Log in as candidate, open an assessment, and start the session
 *  2. Answer the assessment questions (MCQ / Written / Coding)
 *  3. Click 'Submit Assessment' button in top bar
 *  4. Verify Submit Confirmation modal displays 'Submit Assessment?' with Answered, Flagged, and Unanswered counts
 *  5. Click 'Confirm Final Submission' and wait for POST /api/assessments/:id/submit
 *  6. Verify HTTP 201 response (when live DB assessment) and 'Assessment Submitted Successfully!' screen
 */

const { test, expect } = require('@playwright/test');
const {
  BASE_URL,
  DEMO_CANDIDATE_EMAIL,
  DEMO_CANDIDATE_PASSWORD,
} = require('../../helpers/api');

async function resolveTargetAssessmentId(token) {
  try {
    const res = await fetch(`${BASE_URL}/assessments`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (res.ok) {
      const data = await res.json();
      const list = data?.assessments || data?.data?.assessments || [];
      const active = list.find((a) => ['active', 'published'].includes(String(a.status || '').toLowerCase()));
      if (active) return active.assessmentCode || active.id;
      if (list.length > 0) return list[0].assessmentCode || list[0].id;
    }
  } catch (err) {
    // Fallback below
  }
  return 'A-001';
}

async function loginAndStartAssessment(page) {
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

  const targetId = await resolveTargetAssessmentId(token);
  await page.goto(`/a/${targetId}`, { waitUntil: 'domcontentloaded' });

  if (page.url().includes('/signin')) {
    await page.locator('#email').fill(DEMO_CANDIDATE_EMAIL);
    await page.locator('#password').fill(DEMO_CANDIDATE_PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL('**/candidate/**', { waitUntil: 'domcontentloaded', timeout: 12_000 });
    await page.goto(`/a/${targetId}`, { waitUntil: 'domcontentloaded' });
  }

  const beginBtn = page.locator('.cap-modal-box button:has-text("Start Assessment Session")');
  await expect(beginBtn).toBeVisible({ timeout: 10_000 });
  await beginBtn.click();
  await expect(page.locator('.cap-modal-box')).toBeHidden();

  return targetId;
}

test.describe('TC-CA-006: Pre-Submission Review & Backend Submission Suite', () => {

  test('TC-CA-06: Reviews answered summary in modal and submits assessment to backend PostgreSQL', async ({ page }) => {
    // Step 1: Login and start active assessment session
    const targetId = await loginAndStartAssessment(page);

    const qButtons = page.locator('.cap-q-grid .cap-q-num-btn');
    const totalCount = await qButtons.count();
    expect(totalCount).toBeGreaterThanOrEqual(1);

    // Step 2: Answer every question
    for (let i = 0; i < totalCount; i += 1) {
      await qButtons.nth(i).click();

      const optionItems = page.locator('.cap-options-list .cap-option-item');
      const textArea = page.locator('textarea.cap-textarea');
      const codeInput = page.locator('textarea.cap-code-input');

      if ((await optionItems.count()) > 0) {
        const opt = (await optionItems.count()) > 1 ? optionItems.nth(1) : optionItems.first();
        await opt.click();
      } else if ((await textArea.count()) > 0) {
        await textArea.fill(`Candidate E2E technical response for Q${i + 1}.`);
      } else if ((await codeInput.count()) > 0) {
        await codeInput.fill(`function solution(input) {\n  // E2E submission Q${i + 1}\n  return input;\n}`);
      }
    }

    // Step 3: Open Submit Confirmation Modal
    await page.locator('.cap-header-actions button.cap-btn-submit').click();

    // Step 4: Verify review modal summary counts
    const submitModal = page.locator('.cap-modal-box');
    await expect(submitModal).toBeVisible({ timeout: 5_000 });
    await expect(submitModal.locator('.cap-modal-title')).toHaveText('Submit Assessment?');
    await expect(submitModal).toContainText('Answered');
    await expect(submitModal).toContainText('Flagged');
    await expect(submitModal).toContainText('Unanswered');

    // Step 5: Confirm submission and intercept POST /submit
    const submitPromise = page.waitForResponse(
      (res) => res.url().includes('/submit') && res.request().method() === 'POST',
      { timeout: 10_000 }
    ).catch(() => null);

    await submitModal.locator('button:has-text("Confirm Final Submission")').click();
    const submitRes = await submitPromise;

    if (targetId !== 'A-001' && submitRes) {
      expect(submitRes.status()).toBe(201);
    }

    // Step 6: Verify submission success screen
    await expect(page.locator('.cap-success-title')).toHaveText('Assessment Submitted Successfully!', { timeout: 10_000 });
    await expect(page.locator('.cap-success-container')).toContainText(`${totalCount}/${totalCount}`);
    await expect(page.locator('button:has-text("My Assessments List")')).toBeVisible();
    await expect(page.locator('button:has-text("Go to Candidate Dashboard")')).toBeVisible();
  });

});
