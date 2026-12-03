/**
 * tests/candidate/assessments/tc-ca-011.spec.js
 *
 * Test Case ID: TC-CA-011
 * Test Scenario: Candidate Evaluation Dossier (CandidateReportPage) Live View & Notes
 *
 * Preconditions:
 *  - Application is running at http://localhost:8080
 *  - Seeded recruiter & candidate accounts exist
 *
 * Test Steps:
 *  1. Ensure at least 1 candidate submission exists in database
 *  2. Log in as recruiter, open /recruiter/assessments -> Candidate Results tab
 *  3. Click 'Dossier' button on the first candidate row to open /recruiter/assessments/report/:submissionId
 *  4. Verify candidate name, Report ID (SUB-...), 4 KPI cards (.report-kpis article), Domain Proficiency Breakdown, and Accuracy Ring
 *  5. Verify Itemized Question & Code Submission Audit renders candidate's submitted answers
 *  6. Click 'Edit Note' in Recruiter Notes, enter a note, click 'Save Note' (PUT /evaluate), and verify note persists on screen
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
          body: JSON.stringify({ answers: { Q1: 0 }, timeSpentSeconds: 260 }),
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

test.describe('TC-CA-011: Candidate Evaluation Dossier (CandidateReportPage) Suite', () => {

  test('TC-CA-11: Loads live candidate evaluation report, verifies sections, and saves recruiter note', async ({ page }) => {
    // Step 1: Ensure live submission exists
    await ensureAtLeastOneSubmission();

    // Step 2: Open Candidate Results tab
    await loginAsRecruiterAndOpenResults(page);

    const firstRow = page.locator('.am-table tbody tr').first();
    await expect(firstRow).toBeVisible({ timeout: 10_000 });
    const candidateName = ((await firstRow.locator('.am-candidate-cell strong').textContent()) || '').trim();

    // Step 3: Click 'Dossier' to open CandidateReportPage
    const reportPromise = page.waitForResponse(
      (res) => res.url().includes('/api/assessments/submissions/') && res.request().method() === 'GET',
      { timeout: 10_000 }
    ).catch(() => null);

    await firstRow.locator('button:has-text("Dossier")').click();
    await expect(page).toHaveURL(/\/recruiter\/assessments\/report\//, { timeout: 10_000 });
    await reportPromise;

    // Step 4: Verify live candidate header, Report ID, KPIs, Domain Breakdown, and Accuracy Ring
    await expect(page.locator('.report-profile h1')).toContainText(candidateName, { timeout: 10_000 });
    await expect(page.locator('.report-profile p')).toContainText('Report ID: SUB-');
    await expect(page.locator('.report-kpis article')).toHaveCount(4);
    await expect(page.locator('.report-evaluation')).toContainText('Domain Proficiency Breakdown');
    await expect(page.locator('.accuracy-ring')).toBeVisible();

    // Step 5: Verify Itemized Question & Code Submission Audit
    await expect(page.locator('h2:has-text("Itemized Question & Code Submission Audit")')).toBeVisible();

    // Step 6: Edit & Save Recruiter Note
    const editNoteBtn = page.locator('.report-note button:has-text("Edit Note")');
    await expect(editNoteBtn).toBeVisible();
    await editNoteBtn.click();

    const noteText = `Strong performance verified in E2E dossier test [${Date.now().toString().slice(-4)}].`;
    await page.locator('.report-note textarea').fill(noteText);

    const savePromise = page.waitForResponse(
      (res) => res.url().includes('/evaluate') && res.request().method() === 'PUT',
      { timeout: 10_000 }
    );

    await page.locator('.report-note button:has-text("Save Note")').click();
    const saveRes = await savePromise;
    expect(saveRes.status()).toBe(200);

    await expect(page.locator('.report-note blockquote')).toContainText(noteText, { timeout: 5_000 });
  });

});
