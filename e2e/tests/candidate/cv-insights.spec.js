/**
 * Tests CV Insights, the CV Assistant, and the related API.
 * UI tests use sample responses; the live AI tests use real services.
 */

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { DEMO_CANDIDATE_EMAIL, DEMO_CANDIDATE_PASSWORD, BASE_URL } = require('../helpers/api');

/**
 * Sign in with the demo candidate and open CV Insights.
 */
async function loginAndNavigateToInsights(page) {
  await page.goto('/signin');
  await page.locator('#email').fill(DEMO_CANDIDATE_EMAIL);
  await page.locator('#password').fill(DEMO_CANDIDATE_PASSWORD);
  await page.locator('button[type="submit"]').click();

  await page.waitForURL('**/candidate/**', { timeout: 10_000 });

  await page.goto('/candidate/cv-insights');
  await expect(page.locator('.cv-insights')).toBeVisible({ timeout: 10_000 });
}

/**
 * Wait for the initial analysis to finish before checking another message.
 */
async function waitForInitialAnalysisToSettle(page) {
  // The loading indicator may have already disappeared.
  await page
    .locator('.cv-insights__skeleton')
    .first()
    .waitFor({ state: 'visible', timeout: 5_000 })
    .catch(() => {});

  await expect(page.locator('.cv-insights__skeleton')).toHaveCount(0, { timeout: 15_000 });
}

/**
 * Return sample insights so UI checks do not depend on AI availability.
 */
async function stubCVInsightsApi(page, insightsOverrides = {}) {
  const insights = {
    weaknesses: ['CV lacks a dedicated professional summary section.'],
    suggestions: [
      { text: 'Add a concise professional summary at the top of the CV.' },
    ],
    ...insightsOverrides,
  };

  await page.route('**/api/auth/candidate/cvs/*/insights*', async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        working: true,
        message: 'Stubbed CV insights for deterministic UI rendering.',
        insights,
        cvId: 1,
        cached: false,
      }),
    });
  });
}

/**
 * Sign in through the API and get a token for backend tests.
 */
async function getCandidateToken(email = DEMO_CANDIDATE_EMAIL, password = DEMO_CANDIDATE_PASSWORD) {
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      password,
    }),
  });
  expect(res.ok, `Candidate login failed with HTTP ${res.status}`).toBe(true);
  const data = await res.json();
  expect(data.token).toBeTruthy();
  return data.token;
}

test.describe('Candidate CV Insights — Frontend UI & Interactions', () => {
  // Use two sample CVs and sample insights to test the page without changing an account.
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/auth/candidate/cvs', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await route.fulfill({
        json: { cvs: [
          { id: 42, cv_name: 'First.pdf', is_active: true },
          { id: 43, cv_name: 'Second.pdf', is_active: false },
        ] },
      });
    });
    await stubCVInsightsApi(page);
  });

  test('should load CV Insights page with toolbar, AI analysis panel, and chat assistant', async ({ page }) => {
    await loginAndNavigateToInsights(page);

    await expect(page.locator('.cv-insights__toolbar')).toBeVisible();
    await expect(page.locator('.cv-insights__cv-trigger')).toBeVisible();
    await expect(page.locator('.cv-insights__upload-btn')).toBeVisible();

    await expect(page.getByRole('heading', { name: 'AI Analysis' })).toBeVisible();
    await expect(page.locator('.cv-insights__analysis-header-badge')).toContainText('POWERED BY GOOGLE GEMINI');

    await expect(page.getByRole('heading', { name: 'Ask the CV Assistant' })).toBeVisible();
    await expect(page.locator('.chat-panel__input')).toBeVisible();
    await expect(page.locator('.chat-panel__send-btn')).toBeVisible();
  });

  test('should display CV selector and allow switching active document', async ({ page }) => {
    await loginAndNavigateToInsights(page);

    const trigger = page.locator('.cv-insights__cv-trigger');
    await trigger.click();

    const dropdown = page.locator('.cv-insights__cv-dropdown');
    await expect(dropdown).toBeVisible();

    const options = page.locator('.cv-insights__cv-option');
    const optionCount = await options.count();
    expect(optionCount).toBeGreaterThan(0);

    // This checks the page selection, not the account's active CV.
    if (optionCount > 1) {
      const secondOptionName = await options.nth(1).locator('.cv-insights__cv-option-name').textContent();
      await options.nth(1).click();

      await expect(dropdown).not.toBeVisible();
      await expect(page.locator('.cv-insights__cv-trigger-name')).toContainText(secondOptionName.trim());
    }
  });

  test('should close the CV selector dropdown when clicking outside', async ({ page }) => {
    await loginAndNavigateToInsights(page);

    const trigger = page.locator('.cv-insights__cv-trigger');
    await trigger.click();

    const dropdown = page.locator('.cv-insights__cv-dropdown');
    await expect(dropdown).toBeVisible();

    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await expect(dropdown).not.toBeVisible();
  });

  test('should switch between analysis tabs and render corresponding insight items', async ({ page }) => {
    await stubCVInsightsApi(page);
    await loginAndNavigateToInsights(page);

    // Check each tab displays the sample insights.
    const suggestionsTab = page.locator('.cv-insights__tab', { hasText: 'Suggestions' });
    await expect(suggestionsTab).toHaveClass(/cv-insights__tab--active/);
    await expect(page.locator('.insight-item').first()).toContainText('Add a concise professional summary');

    const weaknessesTab = page.locator('.cv-insights__tab', { hasText: 'Weaknesses' });
    await weaknessesTab.click();
    await expect(weaknessesTab).toHaveClass(/cv-insights__tab--active/);
    await expect(page.locator('.insight-item__icon--weakness').first()).toBeVisible();

    await expect(page.locator('.cv-insights__tab')).toHaveCount(2);
  });

  test('marks job target skills against the active CV', async ({ page }) => {
    // Use sample job and CV skill data without accessing a real candidate CV.
    const vacancy = {
      id: 'VAC-123', title: 'Engineer', company: 'Example', location: 'Remote',
      description: 'Build software', skills: ['React', 'AWS'],
    };
    await page.route('**/api/vacancies/published*', async (route) => {
      await route.fulfill({ json: { vacancies: [vacancy], totalPages: 1 } });
    });
    await page.route('**/api/vacancies/published/VAC-123', async (route) => {
      await route.fulfill({ json: { vacancy } });
    });
    await page.route('**/api/auth/candidate/cvs/active/skills', async (route) => {
      await route.fulfill({ json: { activeCV: { id: 42, name: 'First.pdf' }, skills: ['React'] } });
    });
    await loginAndNavigateToInsights(page);
    await page.goto('/candidate/jobs');
    await page.getByRole('button', { name: /view details/i }).click();
    const targets = page.getByRole('region', { name: 'TARGET SKILLS' });
    await expect(targets.getByText('React')).toHaveClass(/job-detail__skill-tag/);
    // The original target tags remain separate from the CV match statuses.
    const result = page.getByRole('region', { name: 'CV SKILL COMPARISON' });
    await expect(result).toContainText('First.pdf');
    await expect(result.getByRole('listitem').filter({ hasText: 'React' })).toContainText('Found in CV');
    await expect(result.getByRole('listitem').filter({ hasText: 'AWS' })).toContainText('Not found in CV');
  });

  test('should display validation error when uploading non-PDF file', async ({ page }) => {
    await loginAndNavigateToInsights(page);

    const fileInput = page.locator('.cv-insights__file-input');
    await fileInput.setInputFiles({
      name: 'invalid_resume.png',
      mimeType: 'image/png',
      buffer: Buffer.from('fake image content'),
    });

    const alert = page.locator('.cv-insights__alert--error');
    await expect(alert).toBeVisible();
    await expect(alert).toContainText('Invalid file format. Only PDF files (.pdf) are allowed.');
  });

  test('should reject files exceeding 5MB limit with exact error message', async ({ page }) => {
    await loginAndNavigateToInsights(page);

    // Finish the initial analysis before checking the upload error.
    await waitForInitialAnalysisToSettle(page);

    // Create a file larger than the 5 MB limit.
    const largeBuffer = Buffer.alloc(5.5 * 1024 * 1024);
    const fileInput = page.locator('.cv-insights__file-input');

    await fileInput.setInputFiles({
      name: 'huge_document.pdf',
      mimeType: 'application/pdf',
      buffer: largeBuffer,
    });

    const alert = page.locator('.cv-insights__alert--error');
    await expect(alert).toBeVisible();
    await expect(alert).toContainText('File size exceeds 5MB limit. Please upload a smaller PDF.');
  });

  test('should dismiss the alert message when clicking the close button', async ({ page }) => {
    await loginAndNavigateToInsights(page);

    const fileInput = page.locator('.cv-insights__file-input');
    await fileInput.setInputFiles({
      name: 'test.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from('test'),
    });

    const alert = page.locator('.cv-insights__alert--error');
    await expect(alert).toBeVisible();

    await page.locator('.cv-insights__alert-close').click();
    await expect(alert).not.toBeVisible();
  });

  test('should successfully upload a valid PDF and update active analysis', async ({ page }) => {
    // Simulate upload success without adding a CV to the demo account.
    await page.route('**/api/auth/candidate/cvs', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await route.fulfill({
        status: 201,
        json: { cv: { id: 44, cv_name: 'Test_CV.pdf', is_active: true } },
      });
    });
    await loginAndNavigateToInsights(page);

    const testPdfName = 'Test_CV.pdf';
    const dummyPdfBuffer = Buffer.from('%PDF-1.4\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

    const fileInput = page.locator('.cv-insights__file-input');
    await fileInput.setInputFiles({
      name: testPdfName,
      mimeType: 'application/pdf',
      buffer: dummyPdfBuffer,
    });

    const alert = page.locator('.cv-insights__alert--success');
    await expect(alert).toBeVisible({ timeout: 15_000 });
    await expect(alert).toContainText('uploaded successfully and set as active document!');

    await expect(page.locator('.cv-insights__cv-trigger-name')).toContainText(testPdfName);
  });

  test('gives the assistant more space and preserves long response paragraphs', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const reply = `First paragraph.\n\nSecond paragraph.\n\n${'Long skill '.repeat(200)}${'x'.repeat(500)}`;
    await page.route('**/api/auth/candidate/cvs/*/chat', async (route) => {
      await route.fulfill({ json: { reply } });
    });
    await loginAndNavigateToInsights(page);

    // Check desktop proportions, then verify wrapping and scrolling on mobile.
    const analysis = page.locator('.cv-insights__analysis');
    const chat = page.locator('.cv-insights__chat');
    const analysisBox = await analysis.boundingBox();
    const chatBox = await chat.boundingBox();
    expect(chatBox.width / (chatBox.width + analysisBox.width)).toBeCloseTo(0.6, 2);

    await page.locator('.chat-panel__input').fill('Review my CV');
    await page.locator('.chat-panel__send-btn').click();
    const bubble = page.locator('.chat-message--ai .chat-message__bubble').last();
    await expect(bubble).toHaveText(reply);
    await expect(bubble).toHaveCSS('white-space', 'pre-wrap');
    expect(await bubble.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

    await page.setViewportSize({ width: 390, height: 844 });
    expect((await page.locator('.chat-panel').boundingBox()).height).toBeGreaterThanOrEqual(500);
    expect(await bubble.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(await page.locator('.chat-panel__messages').evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  });

  test('should send a question to the CV Assistant and receive response', async ({ page }) => {
    // Use a sample reply to check the question sent and the reply shown.
    await page.route('**/api/auth/candidate/cvs/*/chat', async (route) => {
      await route.fulfill({ json: { reply: 'Consider highlighting your relevant skills.' } });
    });
    await loginAndNavigateToInsights(page);

    const input = page.locator('.chat-panel__input');
    const sendBtn = page.locator('.chat-panel__send-btn');

    await expect(sendBtn).toBeDisabled();

    await input.fill('How can I optimize this CV for an ATS scanner?');
    await expect(sendBtn).toBeEnabled();
    const requestPromise = page.waitForRequest((request) =>
      request.method() === 'POST' && request.url().endsWith('/api/auth/candidate/cvs/42/chat')
    );
    await sendBtn.click();
    const request = await requestPromise;
    expect(request.postDataJSON()).toEqual({
      message: 'How can I optimize this CV for an ATS scanner?',
      history: [{ role: 'ai', text: "Hi! I'm your CV assistant. Ask me anything about improving your CV." }],
    });

    await expect(page.locator('.chat-message--user').last()).toContainText('How can I optimize this CV for an ATS scanner?');

    const aiMessages = page.locator('.chat-message--ai');
    await expect(aiMessages).toHaveCount(2);
    await expect(aiMessages.last()).toHaveText('Consider highlighting your relevant skills.');
  });

  test('should show an error when the CV Assistant is unavailable', async ({ page }) => {
    // Simulate a service failure and check that no new AI reply appears.
    await page.route('**/api/auth/candidate/cvs/*/chat', async (route) => {
      await route.fulfill({ status: 503, json: { message: 'AI service unavailable.' } });
    });
    await loginAndNavigateToInsights(page);
    await page.locator('.chat-panel__input').fill('Review my CV');
    await page.locator('.chat-panel__send-btn').click();
    await expect(page.locator('.cv-insights__alert--error')).toContainText('AI service unavailable.');
    await expect(page.locator('.chat-message--ai')).toHaveCount(1);
  });

  test('should explain when the CV Assistant times out', async ({ page }) => {
    // Simulate a gateway timeout and check the message shown to the candidate.
    await page.route('**/api/auth/candidate/cvs/*/chat', async (route) => {
      await route.fulfill({ status: 504, contentType: 'text/html', body: 'Gateway Timeout' });
    });
    await loginAndNavigateToInsights(page);
    await page.locator('.chat-panel__input').fill('Review my CV');
    await page.locator('.chat-panel__send-btn').click();
    await expect(page.locator('.cv-insights__alert--error'))
      .toContainText('The CV assistant took too long to respond. Please try again.');
    await expect(page.locator('.chat-message--ai')).toHaveCount(1);
  });

  test('should populate input and prompt when clicking a suggestion chip', async ({ page }) => {
    await page.route('**/api/auth/candidate/cvs/*/chat', async (route) => {
      await route.fulfill({ json: { reply: 'Consider highlighting your relevant skills.' } });
    });
    await loginAndNavigateToInsights(page);

    const chip = page.locator('.chat-panel__chip').first();
    const chipText = await chip.textContent();

    await chip.click();

    const input = page.locator('.chat-panel__input');
    await expect(input).toHaveValue(chipText.trim());

    await input.press('Enter');

    await expect(page.locator('.chat-message--user').last()).toContainText(chipText.trim());
  });

});

test.describe('Candidate CV Insights — Backend API & Security', () => {
  // These tests call the real backend without generating AI responses.

  let candidateToken;

  test.beforeAll(async () => {
    candidateToken = await getCandidateToken();
  });

  test('should return 401 Unauthorized when requesting insights without token', async () => {
    const response = await fetch(`${BASE_URL}/auth/candidate/cvs/1/insights`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
    });

    expect(response.status).toBe(401);
  });

  test('should return 404 when candidate attempts to access an unauthorized or non-existent CV', async () => {
    const nonExistentCvId = 9999999;
    const response = await fetch(`${BASE_URL}/auth/candidate/cvs/${nonExistentCvId}/insights`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${candidateToken}`,
      },
    });

    expect([404, 403]).toContain(response.status);
    const data = await response.json();
    expect(data?.message || data?.error).toBeDefined();
  });

  test('should reject empty message submissions on backend chat endpoint with 400', async () => {
    const response = await fetch(`${BASE_URL}/auth/candidate/cvs/1/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${candidateToken}`,
      },
      body: JSON.stringify({ message: '   ' }),
    });

    expect(response.status).toBe(400);
    const data = await response.json();
    expect(data?.message).toContain('Message must be between 1 and 2000 characters.');
  });
});

test.describe('Candidate CV Insights — live AI', () => {
  // These opt-in tests call the real backend, NLP service, and Gemini.
  test.skip(process.env.CV_INSIGHTS_LIVE !== '1', 'Set CV_INSIGHTS_LIVE=1 and CV_INSIGHTS_TEST_PDF to run live AI tests.');
  test.describe.configure({ timeout: 120_000 });
  let token;
  let cvId;

  test.beforeAll(async () => {
    // Upload a readable test PDF without changing the account's active CV.
    const pdfPath = process.env.CV_INSIGHTS_TEST_PDF;
    const email = process.env.CV_INSIGHTS_TEST_EMAIL;
    const password = process.env.CV_INSIGHTS_TEST_PASSWORD;
    if (!pdfPath) throw new Error('CV_INSIGHTS_TEST_PDF must point to a fictional, readable PDF.');
    if (!email || !password) throw new Error('CV_INSIGHTS_TEST_EMAIL and CV_INSIGHTS_TEST_PASSWORD are required for live tests.');
    const pdf = fs.readFileSync(pdfPath);
    token = await getCandidateToken(email, password);
    const form = new FormData();
    form.append('cv', new Blob([pdf], { type: 'application/pdf' }), path.basename(pdfPath));
    form.append('setActive', 'false');
    const response = await fetch(`${BASE_URL}/auth/candidate/cvs`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    expect(response.ok, `CV upload failed with HTTP ${response.status}`).toBe(true);
    const body = await response.json();
    const cv = body.cv || body.data?.cv;
    expect(cv?.id).toBeTruthy();
    cvId = cv.id;
    expect(cv.is_active).toBe(false);
    expect(typeof cv.raw_text === 'string' && cv.raw_text.trim().length >= 20).toBe(true);
  });

  test.afterAll(async () => {
    // Delete the test CV and check that its database record is gone.
    // The backend attempts Cloudinary deletion but does not confirm it here.
    if (!cvId) return;
    const response = await fetch(`${BASE_URL}/auth/candidate/cvs/${cvId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.ok, `Test CV cleanup failed with HTTP ${response.status}`).toBe(true);
    const list = await fetch(`${BASE_URL}/auth/candidate/cvs`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(list.ok, `CV cleanup verification failed with HTTP ${list.status}`).toBe(true);
    const body = await list.json();
    expect((body.cvs || body.data?.cvs || []).some((cv) => cv.id === cvId)).toBe(false);
  });

  test('generates insights and returns cached results on the next request', async () => {
    // The first request generates insights; the second should use the cache.
    const headers = { Authorization: `Bearer ${token}` };
    const first = await fetch(`${BASE_URL}/auth/candidate/cvs/${cvId}/insights`, { headers });
    expect(first.status).toBe(200);
    const body = await first.json();
    const insights = body.insights || body.data?.insights;
    expect(body.cached ?? body.data?.cached).toBe(false);
    expect(Array.isArray(insights.weaknesses)).toBe(true);
    expect(Array.isArray(insights.suggestions)).toBe(true);
    expect(insights.strengths).toBeUndefined();
    expect(insights.presentKeywords).toBeUndefined();
    expect(insights.atsScore).toBeUndefined();
    expect(insights.missingKeywords).toBeUndefined();
    const second = await fetch(`${BASE_URL}/auth/candidate/cvs/${cvId}/insights`, { headers });
    expect(second.status).toBe(200);
    const cached = await second.json();
    expect(cached.cached ?? cached.data?.cached).toBe(true);
  });

  test('returns a non-empty live assistant reply', async () => {
    // Check for a real reply without expecting exact AI wording.
    const response = await fetch(`${BASE_URL}/auth/candidate/cvs/${cvId}/chat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'How can I improve my CV summary?', history: [] }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    const reply = body.reply || body.data?.reply;
    expect(typeof reply).toBe('string');
    expect(reply.trim().length).toBeGreaterThan(0);
  });
});
