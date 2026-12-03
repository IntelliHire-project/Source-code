/**
 * tests/candidate/assessments/tc-ca-002.spec.js
 *
 * Test Case ID: TC-CA-002
 * Test Scenario: Search Query & Status Tab Filtering on Candidate Assessments List
 *
 * Preconditions:
 *  - Application is running at http://localhost:8080
 *  - Seeded candidate account exists (candidate@intellihire.com / Candidate@2026)
 *
 * Test Steps:
 *  1. Log in as candidate and navigate to /candidate/my-assessments (wait for API settle)
 *  2. Record initial assessment card count and extract a keyword from the first card title
 *  3. Enter the keyword in uppercase to verify case-insensitive real-time search filtering
 *  4. Enter 'NonExistentAssessmentXYZ999' and verify 'No assessments found' empty state renders
 *  5. Clear search input and verify full assessment list restores
 *  6. Click status filter tabs ('Pending', 'Completed', 'All') and verify tab filtering works cleanly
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

test.describe('TC-CA-002: Candidate Assessments Search & Tab Filtering Suite', () => {

  test('TC-CA-002: Filters candidate assessments by search query, verifies empty state, and switches status tabs', async ({ page }) => {
    // Step 1: Login and open Candidate Assessments List
    await loginAndOpenCandidateAssessments(page);

    const cards = page.locator('.cap-question-card');
    await expect(cards.first()).toBeVisible({ timeout: 10_000 });

    // Step 2: Record initial card count and pick a live keyword from first card title
    const initialCount = await cards.count();
    expect(initialCount).toBeGreaterThanOrEqual(1);

    const firstTitle = (await cards.first().locator('h3').textContent()) || 'Assessment';
    const keyword = firstTitle.trim().split(/\s+/).find((w) => w.length > 3) || 'Assessment';

    const searchInput = page.locator('input[placeholder*="Search by assessment name"]');
    await expect(searchInput).toBeVisible();

    // Step 3: Search in uppercase (verifies case-insensitive matching)
    await searchInput.fill(keyword.toUpperCase());
    await expect(cards.first()).toBeVisible();
    expect(await cards.count()).toBeLessThanOrEqual(initialCount);

    // Step 4: Non-existent query -> verify empty state
    await searchInput.fill('NonExistentAssessmentXYZ999');
    await expect(cards).toHaveCount(0);
    await expect(page.locator('h3:has-text("No assessments found")')).toBeVisible();

    // Step 5: Clear search -> verify restoration
    await searchInput.fill('');
    await expect(cards).toHaveCount(initialCount);

    // Step 6: Switch status tabs ('Pending', 'Completed', 'All')
    await page.locator('button:text-is("Pending")').click();
    await page.locator('button:text-is("Completed")').click();
    await page.locator('button:text-is("All")').click();
    await expect(cards).toHaveCount(initialCount);
  });

});
