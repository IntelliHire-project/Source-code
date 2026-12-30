/**
 * tests/candidate/mock-interview-voice-transcription.spec.js
 *
 * Playwright End-to-End (E2E) test suite for IntelliHire
 * Mock Interview Voice Transcription & Transcript Processing.
 *
 * Covers:
 *  - Recording candidate audio in Voice Mode and automatically transcribing via STT API
 *  - Displaying transcript processing metrics (word count, WPM, filler count, clarity score)
 *  - Re-transcribing recorded audio via the "Transcribe Audio" button
 *  - Cleaning & processing a transcript via the "Clean & Process Transcript" button
 *  - Graceful error handling when the Speech-to-Text API fails
 */

const { test, expect, chromium } = require('@playwright/test');
const {
  BASE_URL,
  DEMO_CANDIDATE_EMAIL,
  DEMO_CANDIDATE_PASSWORD,
} = require('../helpers/api');

const APP_ORIGIN = 'http://localhost:8080';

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
    if (window.speechSynthesis) {
      window.speechSynthesis.speak = () => {};
    }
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

async function enterVoiceSession(page) {
  await page.goto(`${APP_ORIGIN}/candidate/mock-interviews/roleselection`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.locator('.role-selection-container')).toBeVisible({ timeout: 12_000 });

  const roleCard = page.locator('.role-card', { hasText: 'Backend Developer' });
  await expect(roleCard).toBeVisible({ timeout: 8_000 });
  await roleCard.click();

  await page.locator('.bottom-action-bar .continue-btn').click();
  await expect(page.locator('.jd-textarea')).toBeVisible({ timeout: 8_000 });

  await page.locator('.jd-textarea').fill(
    'Senior Backend Developer with 5+ years of Node.js, PostgreSQL, Redis, and REST API design.'
  );
  await page.locator('.bottom-action-bar .continue-btn').click();

  await expect(page).toHaveURL(/\/candidate\/mock-interviews\/questions/, { timeout: 45_000 });
  await expect(page.locator('.question-card').first()).toBeVisible({ timeout: 25_000 });

  const voiceModeBtn = page.locator('.interview-mode-toggle .mode-btn', {
    hasText: 'Voice Bot Interview',
  });
  await voiceModeBtn.click();
  await expect(page.locator('.voice-bot-container')).toBeVisible({ timeout: 8_000 });

  await expect(page.locator('.gq-mic-status-pill')).toContainText(/Microphone Ready/i, {
    timeout: 8_000,
  });

  await page.locator('.start-voice-btn').click();
  await expect(page).toHaveURL(/\/candidate\/mock-interviews\/session/, { timeout: 15_000 });
  await expect(page.locator('.voice-interaction-wrapper')).toBeVisible({ timeout: 10_000 });
}

test.describe('Mock Interview — Voice Transcription E2E Suite', () => {
  test.describe.configure({ timeout: 150_000 });

  const createdSessions = [];

  test.afterAll(async () => {
    const auth = await getCandidateAuth().catch(() => null);
    if (!auth?.token) return;
    for (const code of createdSessions) {
      await deleteSessionIfExists(code, auth.token);
    }
  });

  test('TC-STT-01: Recording voice answer auto-transcribes audio and shows transcript processing metrics', async () => {
    const browser = await chromium.launch({
      channel: 'chrome',
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
      ],
    });
    const context = await browser.newContext({
      baseURL: APP_ORIGIN,
      permissions: ['microphone'],
    });
    const page = await context.newPage();

    try {
      await authenticatePage(page);

      await page.route(/\/api\/mock-interviews\/.*(?:transcribe|speech-to-text)/, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            working: true,
            message: 'Audio transcribed successfully.',
            transcript: 'We designed a distributed rate limiter using Redis and token bucket.',
            rawTranscript: 'um, we designed a distributed rate limiter using Redis and token bucket.',
            wordCount: 11,
            characterCount: 66,
            estimatedWpm: 132,
            transcriptAnalysis: {
              sentenceCount: 1,
              averageWordsPerSentence: 11,
              paceLabel: 'conversational',
              fillerCount: 1,
              fillerRatePercent: 8.3,
              clarityScore: 84,
              warnings: [],
            },
          }),
        });
      });

      await enterVoiceSession(page);

      const recordBtn = page.locator('.record-btn');
      await expect(recordBtn).toBeEnabled({ timeout: 8_000 });
      await recordBtn.click();

      await expect(page.locator('.recording-duration-pill')).toBeVisible({ timeout: 8_000 });
      await page.waitForTimeout(800);
      await recordBtn.click();

      await expect(page.locator('.recorded-audio-card')).toBeVisible({ timeout: 10_000 });
      await expect(page.locator('.transcript-textarea')).toHaveValue(
        /We designed a distributed rate limiter using Redis and token bucket\./,
        { timeout: 10_000 }
      );
      await expect(page.locator('.speech-transcript-note')).toContainText(
        /Speech-to-Text transcription complete/i
      );

      const processingBar = page.locator('.transcript-processing-bar');
      await expect(processingBar).toBeVisible({ timeout: 8_000 });
      await expect(processingBar).toContainText('11 words');
      await expect(processingBar).toContainText('132 WPM (conversational)');
      await expect(processingBar).toContainText('1 fillers');
      await expect(processingBar).toContainText('Clarity: 84%');

      const sessionCodeText = await page
        .locator('.session-code-badge')
        .textContent({ timeout: 1000 })
        .catch(() => null);
      if (sessionCodeText) createdSessions.push(sessionCodeText.trim());
    } finally {
      await browser.close();
    }
  });

  test('TC-STT-02: Re-transcribe Audio and Clean & Process Transcript buttons update transcript state', async () => {
    const browser = await chromium.launch({
      channel: 'chrome',
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
      ],
    });
    const context = await browser.newContext({
      baseURL: APP_ORIGIN,
      permissions: ['microphone'],
    });
    const page = await context.newPage();

    try {
      await authenticatePage(page);

      let transcribeCalls = 0;
      await page.route(/\/api\/mock-interviews\/.*(?:transcribe|speech-to-text)/, async (route) => {
        transcribeCalls += 1;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            working: true,
            transcript:
              transcribeCalls === 1
                ? 'Um, we used Redis for caching.'
                : 'Um, we used Redis and PostgreSQL for caching.',
            wordCount: transcribeCalls === 1 ? 6 : 8,
            estimatedWpm: 120,
            transcriptAnalysis: {
              paceLabel: 'conversational',
              fillerCount: 1,
              clarityScore: 78,
              warnings: [],
            },
          }),
        });
      });

      await page.route(/\/api\/mock-interviews\/.*(?:process-transcript|transcripts\/process)/, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            working: true,
            transcript: 'We used Redis and PostgreSQL for caching.',
            wordCount: 7,
            estimatedWpm: 125,
            transcriptAnalysis: {
              paceLabel: 'conversational',
              fillerCount: 0,
              clarityScore: 92,
              warnings: [],
            },
          }),
        });
      });

      await enterVoiceSession(page);

      const recordBtn = page.locator('.record-btn');
      await recordBtn.click();
      await page.waitForTimeout(700);
      await recordBtn.click();

      await expect(page.locator('.recorded-audio-card')).toBeVisible({ timeout: 10_000 });
      await expect(page.locator('.transcript-textarea')).toHaveValue('Um, we used Redis for caching.');

      // Click manual "Transcribe Audio" button
      await page.locator('.transcribe-audio-btn').click();
      await expect(page.locator('.transcript-textarea')).toHaveValue(
        'Um, we used Redis and PostgreSQL for caching.',
        { timeout: 10_000 }
      );

      // Click "Clean & Process Transcript" button
      await page.locator('.process-transcript-btn').click();
      await expect(page.locator('.transcript-textarea')).toHaveValue(
        'We used Redis and PostgreSQL for caching.',
        { timeout: 10_000 }
      );
      await expect(page.locator('.transcript-processing-bar')).toContainText('0 fillers');
      await expect(page.locator('.transcript-processing-bar')).toContainText('Clarity: 92%');
    } finally {
      await browser.close();
    }
  });

  test('TC-STT-03: Displays graceful fallback notice when STT API fails', async () => {
    const browser = await chromium.launch({
      channel: 'chrome',
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
      ],
    });
    const context = await browser.newContext({
      baseURL: APP_ORIGIN,
      permissions: ['microphone'],
    });
    const page = await context.newPage();

    try {
      await authenticatePage(page);

      await page.route(/\/api\/mock-interviews\/.*(?:transcribe|speech-to-text)/, async (route) => {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            working: false,
            message: 'Speech-to-text is unavailable because the AI service is not configured.',
          }),
        });
      });

      await enterVoiceSession(page);

      const recordBtn = page.locator('.record-btn');
      await recordBtn.click();
      await page.waitForTimeout(700);
      await recordBtn.click();

      await expect(page.locator('.recorded-audio-card')).toBeVisible({ timeout: 10_000 });
      await expect(page.locator('.speech-transcript-note')).toContainText(
        /Speech-to-text is unavailable/i,
        { timeout: 10_000 }
      );
      // Candidate can still type manually in the transcript textarea
      await page.locator('.transcript-textarea').fill('Manual fallback answer.');
      await expect(page.locator('.transcript-textarea')).toHaveValue('Manual fallback answer.');
    } finally {
      await browser.close();
    }
  });
});
