/**
 * tests/candidate/assessments/tc-ca-005.spec.js
 *
 * Test Case ID: TC-CA-005
 * Test Scenario: Answering MCQ, Written Text & Coding Sandbox Execution
 *
 * Preconditions:
 *  - Application is running at http://localhost:8080
 *  - Seeded candidate account exists (candidate@intellihire.com / Candidate@2026)
 *
 * Test Steps:
 *  1. Log in as candidate, open an assessment, and click 'Start Assessment Session'
 *  2. Iterate through every question in the Question Navigator (.cap-q-grid .cap-q-num-btn)
 *  3. For MCQ / Multi-select: click an option (.cap-option-item) and verify .selected class
 *  4. For Written Answer: fill .cap-textarea and verify value persists
 *  5. For Coding Challenge: enter code in .cap-code-input, click 'Run Sample Tests' (.cap-btn-run), and verify .cap-console-out output
 *  6. Verify Answered counter (.cap-q-stats), palette .answered badge, and 'Saved' auto-save status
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

test.describe('TC-CA-005: Multi-Type Question Answering & Code Sandbox Suite', () => {

  test('TC-CA-05: Answers MCQ, Written, and Coding questions, runs sample tests, and verifies auto-save', async ({ page }) => {
    // Step 1: Login and start active assessment session
    await loginAndStartAssessment(page);

    const qButtons = page.locator('.cap-q-grid .cap-q-num-btn');
    const totalCount = await qButtons.count();
    expect(totalCount).toBeGreaterThanOrEqual(1);

    // Step 2: Answer each question according to its type
    for (let i = 0; i < totalCount; i += 1) {
      await qButtons.nth(i).click();
      await expect(page.locator('.cap-q-prompt')).toContainText(`Question ${i + 1}:`);

      const optionItems = page.locator('.cap-options-list .cap-option-item');
      const textArea = page.locator('textarea.cap-textarea');
      const codeInput = page.locator('textarea.cap-code-input');

      if ((await optionItems.count()) > 0) {
        // Step 3: MCQ / Multi-select
        const targetOpt = (await optionItems.count()) > 1 ? optionItems.nth(1) : optionItems.first();
        await targetOpt.click();
        await expect(targetOpt).toHaveClass(/selected/);
      } else if ((await textArea.count()) > 0) {
        // Step 4: Written Text Answer
        await textArea.fill(`Candidate explanation for Question ${i + 1}: clean architecture and modular design.`);
        await expect(textArea).toContainText('clean architecture');
      } else if ((await codeInput.count()) > 0) {
        // Step 5: Coding Challenge + Run Sample Tests
        await codeInput.fill('function solution(input) {\n  return input;\n}');
        const runBtn = page.locator('button.cap-btn-run');
        await expect(runBtn).toBeVisible();
        await runBtn.click();

        const consoleOut = page.locator('.cap-console-out');
        await expect(consoleOut).toBeVisible({ timeout: 5_000 });
        await expect(consoleOut).toContainText('PASSED', { timeout: 5_000 }).catch(async () => {
          await expect(consoleOut).toContainText('completed');
        });
      }

      await expect(qButtons.nth(i)).toHaveClass(/answered/);
    }

    // Step 6: Verify all questions counted as Answered and auto-save settles to 'Saved'
    await expect(page.locator('.cap-q-stats')).toContainText(`${totalCount} Answered`);
    await expect(page.locator('.cap-autosave-status')).toContainText('Saved', { timeout: 5_000 });
  });

});
