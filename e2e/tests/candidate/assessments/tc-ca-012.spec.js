/**
 * tests/candidate/assessments/tc-ca-012.spec.js
 *
 * Test Case ID: TC-CA-012
 * Test Scenario: Candidate Submissions & Reports Access Control Guard
 *
 * Preconditions:
 *  - Application is running at http://localhost:8080
 *  - Seeded candidate account exists (candidate@intellihire.com / Candidate@2026)
 *
 * Test Steps:
 *  1. Authenticate as Candidate via /api/auth/login
 *  2. Attempt direct UI navigation to /recruiter/assessments/report/SUB-1001 and verify route guard blocks access
 *  3. Attempt direct UI navigation to /recruiter/assessments/A-1001/candidates and verify route guard blocks access
 *  4. Send GET /api/assessments/submissions with Candidate JWT token and assert HTTP 403 Forbidden
 *  5. Send PUT /api/assessments/submissions/SUB-1001/evaluate with Candidate JWT token and assert HTTP 403 Forbidden
 *  6. Send GET /api/assessments/my-submissions without a token and assert HTTP 401 Unauthorized
 */

const { test, expect } = require('@playwright/test');
const {
  BASE_URL,
  DEMO_CANDIDATE_EMAIL,
  DEMO_CANDIDATE_PASSWORD,
} = require('../../helpers/api');

async function getCandidateAuth() {
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: DEMO_CANDIDATE_EMAIL,
      password: DEMO_CANDIDATE_PASSWORD,
    }),
  });
  const data = await res.json();
  return { token: data.token, user: data.user };
}

test.describe('TC-CA-012: Candidate Submissions & Reports Access Control Suite', () => {

  test('TC-CA-12: Blocks candidate from recruiter report UI routes and rejects unauthorized API requests', async ({ page }) => {
    // Step 1: Obtain Candidate JWT token and inject session
    const auth = await getCandidateAuth();
    expect(auth.token).toBeTruthy();

    await page.addInitScript(({ token, user }) => {
      localStorage.setItem('intellihire_token', token);
      localStorage.setItem('intellihire_user', JSON.stringify(user));
    }, auth);

    // Step 2: Candidate blocked from /recruiter/assessments/report/SUB-1001
    await page.goto('/recruiter/assessments/report/SUB-1001', { waitUntil: 'domcontentloaded' });
    await expect(page).not.toHaveURL(/\/recruiter\/assessments\/report\//, { timeout: 10_000 });
    await expect(page.locator('.report-profile')).toBeHidden();

    // Step 3: Candidate blocked from /recruiter/assessments/A-1001/candidates
    await page.goto('/recruiter/assessments/A-1001/candidates', { waitUntil: 'domcontentloaded' });
    await expect(page).not.toHaveURL(/\/recruiter\/assessments\/.*\/candidates/, { timeout: 10_000 });

    // Step 4: Candidate JWT rejected on recruiter-only GET /api/assessments/submissions (403)
    const listSubsRes = await fetch(`${BASE_URL}/assessments/submissions`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    expect(listSubsRes.status).toBe(403);

    // Step 5: Candidate JWT rejected on recruiter-only PUT /evaluate (403)
    const evalRes = await fetch(`${BASE_URL}/assessments/submissions/SUB-1001/evaluate`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auth.token}`,
      },
      body: JSON.stringify({ recommendation: 'Shortlist' }),
    });
    expect(evalRes.status).toBe(403);

    // Step 6: Unauthenticated request rejected on /api/assessments/my-submissions (401)
    const unauthRes = await fetch(`${BASE_URL}/assessments/my-submissions`);
    expect(unauthRes.status).toBe(401);
  });

});
