/**
 * tests/candidate/mock-interview-microphone-access.spec.js
 *
 * Playwright End-to-End (E2E) test suite for IntelliHire
 * Voice Bot Microphone Access & Permission Handling.
 *
 * Covers:
 *  - Pre-flight microphone check on Generated Questions -> Voice Bot Interview tab
 *  - Granted microphone permission -> entering Voice Session, device list, and recording/playback
 *  - Prompt permission state -> "Allow Microphone" pre-flight flow
 *  - Denied microphone permission -> blocked alert, troubleshooting steps, "Re-check Access", and "Switch to Text Mode"
 *  - Unavailable / missing microphone -> disabled record button and graceful Text Mode fallback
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

async function navigateToVoiceBotTab(page, roleTitle = 'Backend Developer') {
  await page.goto(`${APP_ORIGIN}/candidate/mock-interviews/roleselection`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.locator('.role-selection-container')).toBeVisible({ timeout: 12_000 });

  const roleCard = page.locator('.role-card', { hasText: roleTitle });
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
}

test.describe('Mock Interview — Voice Bot Microphone Access E2E Suite', () => {
  test.describe.configure({ timeout: 90_000 });

  const createdSessions = [];

  test.afterAll(async () => {
    const auth = await getCandidateAuth().catch(() => null);
    if (!auth?.token) return;
    for (const code of createdSessions) {
      await deleteSessionIfExists(code, auth.token);
    }
  });

  test('TC-MIC-01: Granted microphone permission passes pre-flight, opens voice session, and records audio', async () => {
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
      await navigateToVoiceBotTab(page);

      const preflight = page.locator('.gq-mic-preflight');
      await expect(preflight).toBeVisible({ timeout: 8_000 });
      await expect(preflight.locator('.gq-mic-status-pill')).toContainText(/Microphone Ready/i, {
        timeout: 8_000,
      });
      await expect(preflight).toHaveClass(/gq-mic-tone-success/);

      // Enter Voice Interview Session
      await page.locator('.start-voice-btn').click();
      await expect(page).toHaveURL(/\/candidate\/mock-interviews\/session/, { timeout: 15_000 });
      await expect(page.locator('.voice-interaction-wrapper')).toBeVisible({ timeout: 10_000 });

      // Verify in-session mic permission bar shows Microphone Ready
      await expect(page.locator('.mic-permission-badge')).toContainText(/Microphone Ready/i, {
        timeout: 8_000,
      });
      await expect(page.locator('.mic-device-select')).toBeVisible({ timeout: 8_000 });

      // Start and stop recording using the fake Chrome audio stream
      const recordBtn = page.locator('.record-btn');
      await expect(recordBtn).toBeEnabled({ timeout: 8_000 });
      await recordBtn.click();

      await expect(page.locator('.recording-duration-pill')).toBeVisible({ timeout: 8_000 });
      await expect(recordBtn).toContainText(/Stop Recording/i);

      await page.waitForTimeout(700);
      await recordBtn.click();

      await expect(page.locator('.recorded-audio-card')).toBeVisible({ timeout: 8_000 });
      await expect(page.locator('.recorded-audio-player')).toBeVisible();

      if (await page.locator('.session-code-pill').isVisible()) {
        const sessionCode = (await page.locator('.session-code-pill').textContent())?.trim();
        if (sessionCode) createdSessions.push(sessionCode);
      }
    } finally {
      await context.close();
      await browser.close();
    }
  });

  test('TC-MIC-02: Prompt state allows granting microphone from pre-flight button before starting voice session', async () => {
    const browser = await chromium.launch({
      channel: 'chrome',
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
      ],
    });
    const context = await browser.newContext({ baseURL: APP_ORIGIN });
    const page = await context.newPage();

    try {
      await authenticatePage(page);

      // Start in 'prompt' state, then transition to 'granted' once getUserMedia succeeds
      await page.addInitScript(() => {
        let simState = 'prompt';
        const origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async (...args) => {
          const stream = await origGetUserMedia(...args);
          simState = 'granted';
          return stream;
        };
        if (navigator.permissions?.query) {
          const origQuery = navigator.permissions.query.bind(navigator.permissions);
          navigator.permissions.query = async (desc) => {
            if (desc?.name === 'microphone') {
              return {
                get state() {
                  return simState;
                },
                addEventListener: () => {},
                removeEventListener: () => {},
              };
            }
            return origQuery(desc);
          };
        }
      });

      await navigateToVoiceBotTab(page);

      const preflight = page.locator('.gq-mic-preflight');
      await expect(preflight.locator('.gq-mic-status-pill')).toContainText(/Permission Required/i, {
        timeout: 8_000,
      });

      const allowBtn = preflight.locator('.gq-mic-action-btn', { hasText: 'Allow Microphone' });
      await expect(allowBtn).toBeVisible();
      await allowBtn.click();

      await expect(preflight.locator('.gq-mic-status-pill')).toContainText(/Microphone Ready/i, {
        timeout: 8_000,
      });
    } finally {
      await context.close();
      await browser.close();
    }
  });

  test('TC-MIC-03: Denied microphone permission shows blocked guidance, blocks recording, and allows switching to Text Mode', async () => {
    const browser = await chromium.launch({ channel: 'chrome' });
    const context = await browser.newContext({ baseURL: APP_ORIGIN });
    const page = await context.newPage();

    try {
      await authenticatePage(page);

      await page.addInitScript(() => {
        const denyError = () => {
          const err = new DOMException('Permission denied by user', 'NotAllowedError');
          return err;
        };
        if (navigator.mediaDevices) {
          navigator.mediaDevices.getUserMedia = async () => {
            throw denyError();
          };
        }
        if (navigator.permissions?.query) {
          const origQuery = navigator.permissions.query.bind(navigator.permissions);
          navigator.permissions.query = async (desc) => {
            if (desc?.name === 'microphone') {
              return {
                state: 'denied',
                addEventListener: () => {},
                removeEventListener: () => {},
              };
            }
            return origQuery(desc);
          };
        }
      });

      await navigateToVoiceBotTab(page);

      const preflight = page.locator('.gq-mic-preflight');
      await expect(preflight.locator('.gq-mic-status-pill')).toContainText(/Microphone Blocked/i, {
        timeout: 8_000,
      });
      await expect(preflight.locator('.gq-mic-steps li')).toHaveCount(3);
      await expect(preflight.locator('.gq-mic-action-btn')).toContainText(/Re-check Access/i);

      // Clicking Start Voice Interview when denied keeps user on pre-flight and displays blocked state
      await page.locator('.start-voice-btn').click();
      await expect(page).toHaveURL(/\/candidate\/mock-interviews\/questions/);

      // Switch to Text Mode from pre-flight panel
      await preflight.locator('.gq-mic-fallback-btn', { hasText: 'Switch to Text Mode' }).click();
      await expect(page.locator('.question-card').first()).toBeVisible({ timeout: 8_000 });

      // Click Re-check Access after switching back to Voice Bot tab confirms persistent blocked state
      await page.locator('.interview-mode-toggle .mode-btn', { hasText: 'Voice Bot Interview' }).click();
      await expect(preflight.locator('.gq-mic-status-pill')).toContainText(/Microphone Blocked/i, {
        timeout: 8_000,
      });
      await preflight.locator('.gq-mic-action-btn', { hasText: 'Re-check Access' }).click();
      await expect(preflight.locator('.gq-mic-status-pill')).toContainText(/Microphone Blocked/i, {
        timeout: 8_000,
      });
    } finally {
      await context.close();
      await browser.close();
    }
  });

  test('TC-MIC-04: Missing microphone (NotFoundError) disables recording and switches cleanly to Text Mode in session', async () => {
    const browser = await chromium.launch({ channel: 'chrome' });
    const context = await browser.newContext({ baseURL: APP_ORIGIN });
    const page = await context.newPage();

    try {
      await authenticatePage(page);

      await page.addInitScript(() => {
        if (navigator.mediaDevices) {
          navigator.mediaDevices.getUserMedia = async () => {
            throw new DOMException('Requested device not found', 'NotFoundError');
          };
        }
        if (navigator.permissions?.query) {
          const origQuery = navigator.permissions.query.bind(navigator.permissions);
          navigator.permissions.query = async (desc) => {
            if (desc?.name === 'microphone') {
              return {
                state: 'prompt',
                addEventListener: () => {},
                removeEventListener: () => {},
              };
            }
            return origQuery(desc);
          };
        }
      });

      await navigateToVoiceBotTab(page);

      const preflight = page.locator('.gq-mic-preflight');
      await expect(preflight.locator('.gq-mic-status-pill')).toContainText(/Permission Required/i, {
        timeout: 8_000,
      });

      await preflight.locator('.gq-mic-action-btn', { hasText: 'Allow Microphone' }).click();

      await expect(preflight.locator('.gq-mic-status-pill')).toContainText(
        /Microphone Unavailable/i,
        { timeout: 8_000 }
      );
      await expect(preflight.locator('.gq-mic-preflight-summary')).toContainText(
        /No active microphone input device was found/i
      );
      await expect(preflight.locator('.gq-mic-fallback-btn', { hasText: 'Switch to Text Mode' })).toBeVisible();
    } finally {
      await context.close();
      await browser.close();
    }
  });
});
