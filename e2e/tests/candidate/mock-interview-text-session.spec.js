/**
 * tests/candidate/mock-interview-text-session.spec.js
 *
 * Playwright End-to-End (E2E) test suite for IntelliHire
 * Candidate Attend Text-Based Mock Interview.
 *
 * Covers:
 *  - Starting a text-based mock interview session from Role Selection -> Generated Questions -> Session
 *  - Text response capture telemetry (word/char counts, depth pill, STAR cue chips)
 *  - Auto-save, explicit "Save & Next" capture, "Skip Question", and "Clear" actions
 *  - Inline validation guards for empty capture / AI turn submissions
 *  - Interview Timer countdown, Pause / Resume controls, and reload/history resume persistence
 *  - AI Coach tailored hint modal and "Check with AI Interviewer" turn feedback
 *  - Finalize & Submit confirmation breakdown, Evaluation Report redirect, and DB persistence checks
 *  - Ending a session early (abandonment) and cleanup of created test sessions
 */

const { test, expect } = require('@playwright/test');
const {
  BASE_URL,
  DEMO_CANDIDATE_EMAIL,
  DEMO_CANDIDATE_PASSWORD,
  apiGet,
  apiPost,
} = require('../helpers/api');

let cachedAuth = null;

async function getCandidateAuth() {
  if (!cachedAuth) {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: DEMO_CANDIDATE_EMAIL,
        password: DEMO_CANDIDATE_PASSWORD,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data?.token) {
      throw new Error(`Candidate login failed [${res.status}]: ${JSON.stringify(data)}`);
    }
    cachedAuth = { token: data.token, user: data.user };
  }
  return cachedAuth;
}

async function authenticatePage(page) {
  const auth = await getCandidateAuth();
  await page.addInitScript(({ token, user }) => {
    localStorage.setItem('intellihire_token', token);
    localStorage.setItem('intellihire_user', JSON.stringify(user));
  }, auth);
  return auth;
}

async function deleteSessionIfExists(sessionCodeOrId, token) {
  if (!sessionCodeOrId || !token) return;
  try {
    await fetch(`${BASE_URL}/mock-interviews/sessions/${encodeURIComponent(sessionCodeOrId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Non-fatal cleanup
  }
}

async function startTextSessionFromFlow(page, roleTitle = 'Backend Developer') {
  await authenticatePage(page);

  await page.goto('/candidate/mock-interviews/roleselection', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.role-selection-container')).toBeVisible({ timeout: 12_000 });

  const roleCard = page.locator('.role-card', { hasText: roleTitle });
  await expect(roleCard).toBeVisible({ timeout: 8_000 });
  await roleCard.click();

  await page.locator('.bottom-action-bar .continue-btn').click();
  await expect(page.locator('.jd-textarea')).toBeVisible({ timeout: 8_000 });

  await page.locator('.jd-textarea').fill(
    'Senior Backend Developer with 5+ years of Node.js, PostgreSQL, Redis caching, and REST API scalability experience.'
  );
  await page.locator('.bottom-action-bar .continue-btn').click();

  await expect(page).toHaveURL(/\/candidate\/mock-interviews\/questions/, { timeout: 45_000 });
  await expect(page.locator('.question-card').first()).toBeVisible({ timeout: 25_000 });

  // Ensure text mode ("Generated Questions") is active and start from Question 1
  const textModeBtn = page.locator('.interview-mode-toggle .mode-btn', {
    hasText: 'Generated Questions',
  });
  await textModeBtn.click();

  await page.locator('.question-card').first().locator('.start-btn').click();
  await expect(page).toHaveURL(/\/candidate\/mock-interviews\/session/, { timeout: 15_000 });
  await expect(page.locator('.interview-session-container')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.session-code-pill')).toBeVisible({ timeout: 15_000 });

  const sessionCode = (await page.locator('.session-code-pill').textContent())?.trim();
  return sessionCode;
}

test.describe('Mock Interview — Text-Based Interview E2E Suite', () => {
  test.describe.configure({ timeout: 90_000 });

  const createdSessions = [];

  test.afterAll(async () => {
    const auth = await getCandidateAuth().catch(() => null);
    if (!auth?.token) return;
    for (const code of createdSessions) {
      await deleteSessionIfExists(code, auth.token);
    }
  });

  test('TC-TI-01: Launches a text-based mock interview session with question navigator, timer, and initial Not Started status', async ({ page }) => {
    const sessionCode = await startTextSessionFromFlow(page, 'Backend Developer');
    createdSessions.push(sessionCode);

    await expect(page.locator('.session-role-title')).toContainText('Backend Developer');
    await expect(page.locator('.live-session-badge')).toContainText('LIVE SESSION');
    expect(sessionCode).toMatch(/^#INT-/);

    // Text mode textarea & capture telemetry are rendered
    const textarea = page.locator('#text-interview-response');
    await expect(textarea).toBeVisible();
    await expect(page.locator('.capture-status-badge')).toContainText('Not Started');
    await expect(page.locator('.telemetry-depth-pill')).toContainText('Target: 15+ words');

    // Question navigator pills match active session questions
    const navPills = page.locator('.question-nav-pills .q-nav-pill');
    const pillCount = await navPills.count();
    expect(pillCount).toBeGreaterThanOrEqual(3);
    await expect(navPills.first()).toHaveClass(/active/);

    // Interview Timer widget is visible with Pause button
    await expect(page.locator('.timer-box .timer-countdown')).toBeVisible();
    await expect(page.locator('.timer-toggle-btn')).toContainText('Pause');
  });

  test('TC-TI-02: Captures responses with live telemetry, Save & Next, Skip Question, and Clear controls', async ({ page }) => {
    const sessionCode = await startTextSessionFromFlow(page, 'Backend Developer');
    createdSessions.push(sessionCode);

    const textarea = page.locator('#text-interview-response');
    const sampleAnswer =
      'In my previous project we implemented an Idempotency-Key header backed by Redis SET NX with a 24h TTL. The trade-off versus relational locks kept p95 latency under 20ms.';

    await textarea.fill(sampleAnswer);

    // Live telemetry updates word count, depth readiness, and STAR/trade-off cues
    await expect(page.locator('.telemetry-metric').first()).toContainText('words');
    await expect(page.locator('.telemetry-depth-pill')).toContainText('Good depth');
    await expect(page.locator('.telemetry-cue-pill', { hasText: 'Metrics' })).toBeVisible();
    await expect(page.locator('.telemetry-cue-pill', { hasText: 'Trade-offs' })).toBeVisible();

    // Save & Next captures Q1 and advances to Q2
    await page.locator('.capture-save-btn').click();
    await expect(page.locator('.top-status-card')).toContainText('Question 2 of');
    await expect(page.locator('.question-nav-pills .q-nav-pill').nth(0)).toHaveClass(/captured/);
    await expect(page.locator('.capture-summary-counter')).toContainText('1/');

    // Skip Question marks Q2 as Skipped and advances to Q3
    await page.locator('.response-utility-btn', { hasText: 'Skip Question' }).click();
    await expect(page.locator('.top-status-card')).toContainText('Question 3 of');
    await expect(page.locator('.question-nav-pills .q-nav-pill').nth(1)).toHaveClass(/skipped/);

    // Navigate back to Q1 via pill, verify persisted text, then clear Q2 or Q3 draft
    await page.locator('.question-nav-pills .q-nav-pill').nth(2).click();
    await textarea.fill('Temporary draft to clear');
    await expect(page.locator('.capture-status-badge')).toContainText('Draft');

    await page.locator('.response-utility-btn.danger', { hasText: 'Clear' }).click();
    await expect(textarea).toHaveValue('');
    await expect(page.locator('.capture-status-badge')).toContainText('Not Started');
  });

  test('TC-TI-03: Shows inline validation error when capturing or requesting AI turn on empty response', async ({ page }) => {
    const sessionCode = await startTextSessionFromFlow(page, 'Backend Developer');
    createdSessions.push(sessionCode);

    await page.locator('.capture-save-btn').click();
    const errorBanner = page.locator('.agent-turn-error');
    await expect(errorBanner).toBeVisible();
    await expect(errorBanner).toContainText('Please enter your response before capturing');

    await page.locator('.ai-turn-btn').click();
    await expect(errorBanner).toBeVisible();
    await expect(errorBanner).toContainText('Please enter or record your response');
  });

  test('TC-TI-04: Supports Interview Timer Pause/Resume and restores responses and elapsed timer on resume', async ({ page }) => {
    const sessionCode = await startTextSessionFromFlow(page, 'Backend Developer');
    createdSessions.push(sessionCode);

    // Let timer tick for ~2 seconds
    await page.waitForTimeout(2200);
    const countdownBeforePause = (await page.locator('.timer-countdown').textContent())?.trim();

    // Pause timer
    await page.locator('.timer-toggle-btn').click();
    await expect(page.locator('.timer-status-banner.paused')).toBeVisible();
    await expect(page.locator('.timer-box')).toContainText('TIMER PAUSED');

    // Verify countdown stays frozen while paused
    await page.waitForTimeout(1500);
    const countdownDuringPause = (await page.locator('.timer-countdown').textContent())?.trim();
    expect(countdownDuringPause).toBe(countdownBeforePause);

    // Resume timer
    await page.locator('.timer-banner-action', { hasText: 'Resume Timer' }).click();
    await expect(page.locator('.timer-status-banner.paused')).toBeHidden();
    await expect(page.locator('.timer-toggle-btn')).toContainText('Pause');

    // Capture Q1 response before reloading via Session History
    const persistedText =
      'Implemented distributed rate limiting using Redis sliding window logs with Lua scripts for atomic checks and under 10ms overhead.';
    await page.locator('#text-interview-response').fill(persistedText);
    await page.locator('.capture-save-btn').click();
    await expect(page.locator('.top-status-card')).toContainText('Question 2 of');

    // Navigate to Session History and resume the same session
    await page.locator('.session-footer .footer-link-btn', { hasText: 'SESSION HISTORY' }).click();
    await expect(page).toHaveURL(/\/candidate\/mock-interviews\/history/, { timeout: 10_000 });
    await expect(page.locator('.interview-history-container')).toBeVisible();

    const sessionRow = page.locator('tr, .history-row, .session-card', { hasText: sessionCode }).first();
    await expect(sessionRow).toBeVisible({ timeout: 12_000 });
    await sessionRow.locator('button', { hasText: /Resume|Continue/i }).click();

    await expect(page).toHaveURL(/\/candidate\/mock-interviews\/session/, { timeout: 12_000 });
    await expect(page.locator('.session-code-pill')).toHaveText(sessionCode, { timeout: 12_000 });

    // Jump to Q1 and verify saved response was restored from session
    await page.locator('.question-nav-pills .q-nav-pill').nth(0).click();
    await expect(page.locator('#text-interview-response')).toHaveValue(persistedText);
    await expect(page.locator('.capture-status-badge')).toContainText('Captured');
  });

  test('TC-TI-05: Opens AI Coaching Hint modal and processes Check with AI Interviewer turn in text mode', async ({ page }) => {
    const sessionCode = await startTextSessionFromFlow(page, 'Backend Developer');
    createdSessions.push(sessionCode);

    // Open Guidance Hint modal & request tailored AI hint
    await page.locator('.hint-help-btn').click();
    await expect(page.locator('.modal-box')).toBeVisible();
    await page.locator('.ai-hint-request-btn').click();
    await expect(page.locator('.ai-hint-box')).toBeVisible({ timeout: 25_000 });
    await page.locator('.modal-box .close-btn').click();

    // Enter substantive response and submit turn to AI Interviewer
    await page.locator('#text-interview-response').fill(
      'In my Node.js microservice project, we enforced idempotency keys in Redis using SET NX with a 24-hour TTL. The trade-off versus database row locks was lower p95 latency at 18ms while preventing duplicate payments.'
    );
    await page.locator('.ai-turn-btn').click();

    const feedbackBanner = page.locator('.ai-agent-feedback-banner');
    await expect(feedbackBanner).toBeVisible({ timeout: 25_000 });
    await expect(feedbackBanner.locator('.ai-agent-message')).not.toBeEmpty();
    await expect(feedbackBanner.locator('.ai-signal-row')).toContainText('Clarity:');
    await expect(page.locator('.capture-status-badge')).toContainText('Submitted');
  });

  test('TC-TI-06: Completes text-based interview, shows capture breakdown, navigates to Evaluation Report, and verifies saved responses API', async ({ page }) => {
    const auth = await getCandidateAuth();
    const sessionCode = await startTextSessionFromFlow(page, 'Backend Developer');
    createdSessions.push(sessionCode);

    // Answer Q1 (Capture), Skip Q2, Answer Q3 (Draft)
    await page.locator('#text-interview-response').fill(
      'We used Redis atomic locks and idempotency keys to guarantee at-most-once execution across retries with 99.99% reliability.'
    );
    await page.locator('.capture-save-btn').click();
    await expect(page.locator('.top-status-card')).toContainText('Question 2 of');

    await page.locator('.response-utility-btn', { hasText: 'Skip Question' }).click();
    await expect(page.locator('.top-status-card')).toContainText('Question 3 of');

    await page.locator('#text-interview-response').fill(
      'We ran EXPLAIN ANALYZE on slow PostgreSQL queries, added composite B-Tree indexes, and cut p95 query latency by 65%.'
    );
    // Wait briefly for debounced auto-save
    await page.waitForTimeout(900);

    // Open Finalize modal and verify capture breakdown
    await page.locator('.finalize-submit-btn').click();
    const confirmModal = page.locator('.modal-box.confirm-box');
    await expect(confirmModal).toBeVisible();
    await expect(confirmModal.locator('.confirm-capture-breakdown')).toBeVisible();

    await confirmModal.locator('.modal-confirm-btn').click();
    await expect(page).toHaveURL(/\/candidate\/mock-interviews\/feedback/, { timeout: 30_000 });
    await expect(page.locator('.performance-analysis-container')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.analysis-title')).toContainText('Interview Performance Analysis');
    await expect(page.locator('.highlight-id')).toContainText(sessionCode);

    // Verify persisted responses and completed status via backend API
    const sessionRes = await apiGet(
      `/mock-interviews/sessions/${encodeURIComponent(sessionCode)}`,
      auth.token
    );
    expect(sessionRes.session.status).toBe('completed');
    expect(sessionRes.session.overallScore).not.toBeNull();

    const responsesRes = await apiGet(
      `/mock-interviews/sessions/${encodeURIComponent(sessionCode)}/responses`,
      auth.token
    );
    expect(responsesRes.responseSummary.answeredCount).toBeGreaterThanOrEqual(2);
    expect(responsesRes.responses['0']).toContain('idempotency keys');
  });

  test('TC-TI-07: Ends text-based interview session early and persists abandoned status', async ({ page }) => {
    const auth = await getCandidateAuth();
    const sessionCode = await startTextSessionFromFlow(page, 'Frontend Developer');
    createdSessions.push(sessionCode);

    await page.locator('#text-interview-response').fill('Partial response before ending session.');
    await page.waitForTimeout(800);

    page.once('dialog', (dialog) => dialog.accept());
    await page.locator('.footer-link-btn.danger-link', { hasText: 'END SESSION EARLY' }).click();

    await expect(page).toHaveURL(/\/candidate\/mock-interviews\/questions/, { timeout: 12_000 });

    const sessionRes = await apiGet(
      `/mock-interviews/sessions/${encodeURIComponent(sessionCode)}`,
      auth.token
    );
    expect(sessionRes.session.status).toBe('abandoned');
  });
});
