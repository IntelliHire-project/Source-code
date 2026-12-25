/**
 * tests/candidate/assessments/tc-ca-013.spec.js
 *
 * Test Case IDs: TC-CA-13, TC-CA-14, TC-CA-15
 * Test Scenario: End-to-End Email Assessment Invitation, Auth Return URL, Start/Resume, Submission & Resend Lock
 *
 * Preconditions:
 *  - Full IntelliHire stack is running at http://localhost:8080 (frontend + backend + PostgreSQL)
 *  - Seeded recruiter (recruiter@intellihire.com) and candidate (candidate@intellihire.com) accounts exist
 *
 * Note: Creates an isolated temporary assessment per run and deletes it in afterAll (ON DELETE CASCADE).
 */

const { test, expect } = require('@playwright/test');
const {
  BASE_URL,
  DEMO_RECRUITER_EMAIL,
  DEMO_RECRUITER_PASSWORD,
  DEMO_CANDIDATE_EMAIL,
  DEMO_CANDIDATE_PASSWORD,
} = require('../../helpers/api');

async function apiLogin(email, password) {
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(`Login failed for ${email}: HTTP ${res.status}`);
  }
  return res.json();
}

test.describe.serial('TC-CA-013 to TC-CA-015: Assessment Email Invitation E2E Flow', () => {
  let recruiterAuth = null;
  let createdAssessmentCode = null;
  let createdAssessmentTitle = null;
  let inviteRelativeUrl = null;
  let rawInviteToken = null;

  test.beforeAll(async () => {
    recruiterAuth = await apiLogin(DEMO_RECRUITER_EMAIL, DEMO_RECRUITER_PASSWORD);
    createdAssessmentTitle = `PW Invite E2E Assessment ${Date.now()}`;

    const createRes = await fetch(`${BASE_URL}/assessments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${recruiterAuth.token}`,
      },
      body: JSON.stringify({
        title: createdAssessmentTitle,
        jobRole: 'Senior Frontend Engineer',
        difficulty: 'Mid-level',
        duration: 30,
        passingScore: 70,
        status: 'Draft',
        questions: [
          {
            id: 1,
            title: 'HTTP Status 410',
            type: 'MCQ',
            points: 50,
            prompt: 'Which HTTP status code indicates an expired resource (Gone)?',
            options: ['404', '410', '403', '409'],
            correct: 1,
          },
          {
            id: 2,
            title: 'Token Verification Note',
            type: 'Short Answer',
            points: 50,
            prompt: 'Briefly explain why invite links require candidate authentication.',
          },
        ],
      }),
    });

    if (!createRes.ok) {
      throw new Error(`Failed to create temporary Draft assessment: HTTP ${createRes.status}`);
    }
    const createdData = await createRes.json();
    createdAssessmentCode = createdData?.assessment?.assessmentCode || createdData?.assessment?.id;
  });

  test.afterAll(async () => {
    if (recruiterAuth?.token && createdAssessmentCode) {
      await fetch(`${BASE_URL}/assessments/${encodeURIComponent(createdAssessmentCode)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${recruiterAuth.token}` },
      }).catch(() => {});
    }
  });

  test('TC-CA-13: Blocks inviting on Draft, publishes inline, and sends tokenized invite email', async ({ page }) => {
    await page.addInitScript(({ token, user }) => {
      localStorage.setItem('intellihire_token', token);
      localStorage.setItem('intellihire_user', JSON.stringify(user));
    }, recruiterAuth);

    await page.goto(`/recruiter/assessments/${createdAssessmentCode}`, { waitUntil: 'domcontentloaded' });

    // Draft assessment blocks invite sending UI + backend API
    const draftWarn = page.locator('.ap-invite-warn');
    await expect(draftWarn).toBeVisible({ timeout: 10_000 });
    await expect(draftWarn).toContainText('Draft status');
    await expect(page.locator('button.ap-send-btn')).toBeDisabled();

    const draftApiRes = await fetch(`${BASE_URL}/assessments/${encodeURIComponent(createdAssessmentCode)}/invite`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${recruiterAuth.token}`,
      },
      body: JSON.stringify({ email: DEMO_CANDIDATE_EMAIL, mode: 'Mandatory' }),
    });
    expect(draftApiRes.status).toBe(400);

    // Publish inline from AssessmentPreviewPage
    const publishPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/assessments/${createdAssessmentCode}`) &&
        res.request().method() === 'PUT',
      { timeout: 10_000 }
    );
    await page.locator('.ap-publish-inline').click();
    const publishRes = await publishPromise;
    expect(publishRes.status()).toBe(200);

    await expect(page.locator('button.ap-send-btn')).toBeEnabled();

    // Send Mandatory invite to seeded candidate email
    await page.locator('.ap-mode-group button:has-text("Mandatory")').click();
    await page.locator('#ap-candidate-emails').fill(DEMO_CANDIDATE_EMAIL);
    await page.locator('#ap-candidate-name').fill('Seeded Candidate');

    const invitePromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/assessments/${createdAssessmentCode}/invite`) &&
        res.request().method() === 'POST',
      { timeout: 10_000 }
    );
    await page.locator('button.ap-send-btn').click();
    const inviteHttp = await invitePromise;
    expect(inviteHttp.status()).toBe(201);

    const inviteJson = await inviteHttp.json();
    const generatedUrl = inviteJson?.invitation?.devInviteUrl || inviteJson?.sent?.[0]?.devInviteUrl;
    expect(generatedUrl).toBeTruthy();

    const parsed = new URL(generatedUrl);
    inviteRelativeUrl = `${parsed.pathname}${parsed.search}`;
    rawInviteToken = parsed.searchParams.get('invite');
    expect(rawInviteToken).toBeTruthy();

    await expect(page.locator('.ap-success')).toBeVisible();
  });

  test('TC-CA-14: Unauthenticated email click -> /signin pre-fill -> resume draft -> submit -> blocks resend', async ({ browser }) => {
    expect(inviteRelativeUrl).toBeTruthy();

    const candidateContext = await browser.newContext();
    const page = await candidateContext.newPage();

    try {
      // 1. Open email link unauthenticated -> redirects to /signin with redirect & pre-filled email
      await page.goto(inviteRelativeUrl, { waitUntil: 'domcontentloaded' });
      await page.waitForURL('**/signin**', { timeout: 12_000 });

      const currentUrl = new URL(page.url());
      expect(currentUrl.searchParams.get('redirect')).toContain(`/a/${createdAssessmentCode}`);
      await expect(page.locator('#email')).toHaveValue(DEMO_CANDIDATE_EMAIL);

      // 2. Sign in -> returns straight back to invited assessment
      await page.locator('#password').fill(DEMO_CANDIDATE_PASSWORD);
      await page.locator('button[type="submit"]').click();
      await page.waitForURL(`**/a/${createdAssessmentCode}**`, { timeout: 15_000 });

      await expect(page.locator('.cap-invite-meta')).toContainText(DEMO_CANDIDATE_EMAIL);
      const startBtn = page.locator('.cap-modal-box button:has-text("Start Assessment Session")');
      await expect(startBtn).toBeVisible({ timeout: 10_000 });

      // 3. Click Start -> marks invite Started -> answer Q1 -> reload to verify localStorage draft restore
      const startPromise = page.waitForResponse(
        (res) => res.url().includes('/start') && res.request().method() === 'POST',
        { timeout: 10_000 }
      );
      await startBtn.click();
      expect((await startPromise).status()).toBe(200);

      await page.locator('.cap-options-list .cap-option-item').nth(1).click();
      await page.reload({ waitUntil: 'domcontentloaded' });

      await expect(page.locator('.cap-modal-box')).toContainText('Saved progress restored (1 answered');
      await page.locator('.cap-modal-box button:has-text("Start Assessment Session")').click();

      // 4. Complete Q2 and submit with inviteToken
      await page.locator('button:has-text("Next Question")').click();
      await page.locator('textarea.cap-textarea').fill('Ensures submission links to authenticated candidate account.');

      await page.locator('.cap-header-actions button.cap-btn-submit').click();
      const submitPromise = page.waitForResponse(
        (res) => res.url().includes(`/assessments/${createdAssessmentCode}/submit`) && res.request().method() === 'POST',
        { timeout: 10_000 }
      );
      await page.locator('button:has-text("Confirm Final Submission")').click();
      expect((await submitPromise).status()).toBe(201);

      await expect(page.locator('.cap-success-title')).toHaveText('Assessment Submitted Successfully!');

      // 5. Re-opening same invite link shows Assessment Already Completed
      await page.goto(inviteRelativeUrl, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('.cap-success-title')).toHaveText('Assessment Already Completed');

      // 6. Candidate Assigned Assessments list shows Completed status for invited card
      await page.goto('/candidate/my-assessments', { waitUntil: 'domcontentloaded' });
      const invitedCard = page.locator('.cap-question-card').filter({ hasText: createdAssessmentTitle }).first();
      await expect(invitedCard).toBeVisible({ timeout: 10_000 });
      await expect(invitedCard).toContainText('Completed');
    } finally {
      await candidateContext.close();
    }

    // 7. Recruiter sees Completed status and resend is blocked (409 Conflict)
    const recruiterContext = await browser.newContext();
    const recruiterPage = await recruiterContext.newPage();
    try {
      await recruiterPage.addInitScript(({ token, user }) => {
        localStorage.setItem('intellihire_token', token);
        localStorage.setItem('intellihire_user', JSON.stringify(user));
      }, recruiterAuth);

      await recruiterPage.goto(`/recruiter/assessments/${createdAssessmentCode}/candidates`, {
        waitUntil: 'domcontentloaded',
      });
      await recruiterPage.locator('button:has-text("Invited Candidates")').click();
      const inviteRow = recruiterPage.locator('.aci-table .aci-row').filter({ hasText: DEMO_CANDIDATE_EMAIL });
      await expect(inviteRow).toBeVisible({ timeout: 10_000 });
      await expect(inviteRow.locator('.aci-status')).toHaveText('Completed');

      const resendRes = await fetch(`${BASE_URL}/assessments/${encodeURIComponent(createdAssessmentCode)}/invite`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${recruiterAuth.token}`,
        },
        body: JSON.stringify({ email: DEMO_CANDIDATE_EMAIL, mode: 'Mandatory' }),
      });
      expect(resendRes.status).toBe(409);
    } finally {
      await recruiterContext.close();
    }
  });

  test('TC-CA-15: Wrong account shows switch-account gate (403) and invalid token renders error card (404)', async ({ page }) => {
    await page.addInitScript(({ token, user }) => {
      localStorage.setItem('intellihire_token', token);
      localStorage.setItem('intellihire_user', JSON.stringify(user));
    }, recruiterAuth);

    await page.goto(`/a/${createdAssessmentCode}?invite=${encodeURIComponent(rawInviteToken)}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.locator('.cap-success-title')).toHaveText('Account Mismatch or Access Restricted');
    await expect(page.locator('button:has-text("Sign Out & Switch Account")')).toBeVisible();

    await page.goto(`/a/${createdAssessmentCode}?invite=invalid-nonexistent-token-xyz`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.locator('.cap-success-title')).toHaveText('Invalid Invitation Link');
  });
});
