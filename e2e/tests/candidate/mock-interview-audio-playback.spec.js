/**
 * tests/candidate/mock-interview-audio-playback.spec.js
 *
 * Playwright End-to-End (E2E) test suite for IntelliHire
 * Mock Interview AI Question Audio Playback (TTS).
 *
 * Covers:
 *  - Previewing generated question audio on Generated Questions page (Listen / Stop)
 *  - Selecting AI Voice Style persona and previewing Q1 audio on Voice Bot tab
 *  - Auto-playing AI question audio in Voice Mode session & toggling Stop Audio / Listen to Question
 *  - Graceful fallback to browser speechSynthesis when the TTS API is unavailable
 */

const { test, expect, chromium } = require('@playwright/test');
const {
  BASE_URL,
  DEMO_CANDIDATE_EMAIL,
  DEMO_CANDIDATE_PASSWORD,
} = require('../helpers/api');

const APP_ORIGIN = 'http://localhost:8080';

let cachedAuth = null;

function buildSilentWavBase64(durationMs = 600, sampleRate = 24000) {
  const numSamples = Math.floor((sampleRate * durationMs) / 1000);
  const dataSize = numSamples * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, Buffer.alloc(dataSize)]).toString('base64');
}

const SILENT_WAV_BASE64 = buildSilentWavBase64(700);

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
    window.__spokenTexts = [];
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel = () => {};
      window.speechSynthesis.speak = (utterance) => {
        window.__spokenTexts.push(utterance?.text || '');
        if (typeof utterance?.onstart === 'function') utterance.onstart();
        setTimeout(() => {
          if (typeof utterance?.onend === 'function') utterance.onend();
        }, 150);
      };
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

async function navigateToGeneratedQuestions(page) {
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
}

test.describe('Mock Interview — Audio Playback E2E Suite', () => {
  test.describe.configure({ timeout: 150_000 });

  const createdSessions = [];

  test.afterAll(async () => {
    const auth = await getCandidateAuth().catch(() => null);
    if (!auth?.token) return;
    for (const code of createdSessions) {
      await deleteSessionIfExists(code, auth.token);
    }
  });

  test('TC-TTS-01: Generated Questions Listen & Voice Bot Preview Q1 Audio play synthesized speech', async () => {
    const browser = await chromium.launch({
      channel: 'chrome',
      args: [
        '--autoplay-policy=no-user-gesture-required',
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

      const ttsRequests = [];
      await page.route(/\/api\/mock-interviews\/.*(?:text-to-speech|tts)/, async (route) => {
        const body = route.request().postDataJSON?.() || {};
        ttsRequests.push(body);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            working: true,
            audioBase64: SILENT_WAV_BASE64,
            mimeType: 'audio/wav',
            voiceName: body.persona === 'strict' ? 'Charon' : 'Kore',
            provider: 'gemini-tts',
          }),
        });
      });

      await navigateToGeneratedQuestions(page);

      // Click Listen on the first generated question card
      const firstListenBtn = page.locator('.question-card .listen-btn').first();
      await expect(firstListenBtn).toBeVisible({ timeout: 8_000 });
      await firstListenBtn.click();

      await expect(firstListenBtn).toContainText(/Stop/i, { timeout: 8_000 });
      await firstListenBtn.click();
      await expect(firstListenBtn).toContainText(/Listen/i, { timeout: 8_000 });

      // Switch to Voice Bot Interview tab, pick strict persona, and preview Q1 audio
      await page
        .locator('.interview-mode-toggle .mode-btn', { hasText: 'Voice Bot Interview' })
        .click();
      await expect(page.locator('.voice-bot-container')).toBeVisible({ timeout: 8_000 });

      await page.locator('.gq-voice-persona-label select').selectOption('strict');
      const previewBtn = page.locator('.gq-preview-voice-btn');
      await expect(previewBtn).toBeVisible({ timeout: 8_000 });
      await previewBtn.click();

      await expect(previewBtn).toContainText(/Stop Preview/i, { timeout: 8_000 });
      await previewBtn.click();
      await expect(previewBtn).toContainText(/Preview Q1 Audio/i, { timeout: 8_000 });

      expect(ttsRequests.length).toBeGreaterThanOrEqual(2);
      expect(ttsRequests[ttsRequests.length - 1].persona).toBe('strict');
    } finally {
      await browser.close();
    }
  });

  test('TC-TTS-02: Voice session auto-plays question audio and toggles Stop Audio / Listen to Question', async () => {
    const browser = await chromium.launch({
      channel: 'chrome',
      args: [
        '--autoplay-policy=no-user-gesture-required',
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

      let ttsCallCount = 0;
      await page.route(/\/api\/mock-interviews\/.*(?:text-to-speech|tts)/, async (route) => {
        ttsCallCount += 1;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            working: true,
            audioBase64: SILENT_WAV_BASE64,
            mimeType: 'audio/wav',
            voiceName: 'Kore',
            provider: 'gemini-tts',
          }),
        });
      });

      await navigateToGeneratedQuestions(page);

      await page
        .locator('.interview-mode-toggle .mode-btn', { hasText: 'Voice Bot Interview' })
        .click();
      await expect(page.locator('.gq-mic-status-pill')).toContainText(/Microphone Ready/i, {
        timeout: 8_000,
      });

      await page.locator('.start-voice-btn').click();
      await expect(page).toHaveURL(/\/candidate\/mock-interviews\/session/, { timeout: 15_000 });
      await expect(page.locator('.voice-interaction-wrapper')).toBeVisible({ timeout: 10_000 });

      const questionAudioBtn = page.locator('.question-audio-btn');
      await expect(questionAudioBtn).toBeVisible({ timeout: 8_000 });

      // Wait for auto-play or click Listen to Question, then verify Stop Audio toggles back cleanly
      if (await questionAudioBtn.textContent().then((t) => /Listen to Question/i.test(t || ''))) {
        await questionAudioBtn.click();
      }
      await expect(questionAudioBtn).toContainText(/Stop Audio/i, { timeout: 8_000 });
      await questionAudioBtn.click();
      await expect(questionAudioBtn).toContainText(/Listen to Question/i, { timeout: 8_000 });

      expect(ttsCallCount).toBeGreaterThanOrEqual(1);

      const sessionCodeText = await page
        .locator('.session-code-badge')
        .textContent({ timeout: 1000 })
        .catch(() => null);
      if (sessionCodeText) createdSessions.push(sessionCodeText.trim());
    } finally {
      await browser.close();
    }
  });

  test('TC-TTS-03: Falls back to browser speechSynthesis when TTS API returns 503', async () => {
    const browser = await chromium.launch({
      channel: 'chrome',
      args: [
        '--autoplay-policy=no-user-gesture-required',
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

      await page.route(/\/api\/mock-interviews\/.*(?:text-to-speech|tts)/, async (route) => {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            working: false,
            message: 'Text-to-speech is unavailable because the AI service is not configured.',
          }),
        });
      });

      await navigateToGeneratedQuestions(page);

      const firstListenBtn = page.locator('.question-card .listen-btn').first();
      await firstListenBtn.click();

      await expect
        .poll(async () => page.evaluate(() => (window.__spokenTexts || []).length), {
          timeout: 8_000,
        })
        .toBeGreaterThan(0);
    } finally {
      await browser.close();
    }
  });
});
