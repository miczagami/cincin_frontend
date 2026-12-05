/**
 * The Content-Security-Policy (report-only for now) leaves the app's main flows alone: signing
 * up, scanning and playing, Settings and the installed app raise no reports.
 *
 * Runs against the pwa project's production build, which vite preview serves with the same
 * Content-Security-Policy-Report-Only header as the built _headers file (vite.config.js).
 */
import { test, expect } from '@playwright/test';
import { signIn, signUp, declareAge, pickBottle } from '../e2e/helpers';
import { standInForOnfido, startIdCheck, sendCheckResult } from '../e2e/idCheck';

/** The script URL of the worker controlling the page, once one does. */
async function controllingWorker(page) {
  return page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    }
    return new URL(navigator.serviceWorker.controller.scriptURL).pathname;
  });
}

/**
 * The CSP reports `page` raises from now on: Chromium logs each one to the page's console, as
 * "Loading the … '…' violates the following Content Security Policy directive: … The policy is
 * report-only, so the violation has been logged but no further action has been taken."
 */
function cspReports(page) {
  const reports = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) reports.push(message.text());
  });
  return reports;
}

test('a deep link is served under the report-only policy (so the checks below run under it)', async ({ page }) => {
  const response = await page.goto('/clubs/any-club');
  expect(response.headers()['content-security-policy-report-only']).toContain("default-src 'self'");
});

test('signing up and declaring a date of birth raise no CSP reports', async ({ page }) => {
  const reports = cspReports(page);
  await signUp(page, { name: 'CSP Check', email: `csp${Date.now()}@test.com` });
  await declareAge(page);
  await expect(page).toHaveURL(/\/auth\/notifications/);

  expect(reports).toEqual([]);
});

test("proving age with an ID check raises no CSP reports: Onfido's SDK loads from its CDN under the policy", async ({ page }) => {
  // The stand-in SDK answers https://sdk.onfido.com, which the policy checks before it's answered
  await standInForOnfido(page.context());
  const reports = cspReports(page);
  await signUp(page, { name: 'CSP Proof', email: `cspproof${Date.now()}@test.com` });
  await declareAge(page, { day: '1', month: 'January', year: String(new Date().getFullYear() - 10) });
  const ref = await startIdCheck(page);
  await page.getByRole('button', { name: 'Upload my ID (stand-in)' }).click();
  await expect(page.getByRole('status')).toContainText('Checking your ID');
  await sendCheckResult(page, { ref, dateOfBirth: '1990-01-15' });
  await expect(page).toHaveURL(/\/auth\/notifications/);

  expect(reports).toEqual([]);
});

test('scanning a bottle and playing a game raise no CSP reports', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const reports = cspReports(page);
  await page.reload();
  await pickBottle(page);
  await page.getByPlaceholder('Add player name').fill('Guesty');
  await page.getByRole('button', { name: 'Add' }).click();
  await page.getByRole('button', { name: /start|create/i }).last().click();
  await expect(page).toHaveURL(/\/game\/lobby\//);
  await page.getByRole('button', { name: /start game/i }).click();
  await expect(page).toHaveURL(/\/game\/play\//);
  await page.getByRole('button', { name: /i'm ready/i }).click();
  await page.getByPlaceholder('Type a tasting note...').fill('blackberry');
  await page.getByRole('button', { name: /submit guess/i }).click();
  await expect(page.getByText(/Correct!|Wrong/)).toBeVisible();

  expect(reports).toEqual([]);
  await page.context().close();
});

test('Settings raises no CSP reports', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const reports = cspReports(page);
  await page.goto('/settings');
  await expect(page.getByText('Cached bottles')).toBeVisible();
  await page.getByText('Clear cache', { exact: true }).click();
  await page.goto('/settings/cached-bottles');
  await page.goto('/profile');
  await expect(page.getByRole('navigation')).toBeVisible();

  expect(reports).toEqual([]);
  await page.context().close();
});

/**
 * Let push registration run to the end in this browser: it has no push service, and the build's
 * stand-in VAPID key isn't a real one, so the browser's subscribe fails before Firebase calls
 * anything. This gives a stand-in subscription, and answers Firebase's two calls (installations,
 * then the token) as Firebase would. The policy still checks each call before it is answered.
 */
async function registerForPushWithoutAPushService(context) {
  await context.addInitScript(() => {
    const subscription = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/stand-in',
      expirationTime: null,
      options: { applicationServerKey: new Uint8Array(65).buffer },
      getKey: (name) => new Uint8Array(name === 'auth' ? 16 : 65).fill(1).buffer,
      toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'AQ', auth: 'AQ' } }; },
      unsubscribe: async () => true,
    };
    PushManager.prototype.getSubscription = async () => null;
    PushManager.prototype.subscribe = async () => subscription;
  });
  await context.route('https://firebaseinstallations.googleapis.com/**', (route) => route.fulfill({
    json: { fid: 'cStandInFid0000000000A', refreshToken: 'stand-in', authToken: { token: 'stand-in', expiresIn: '604800s' } },
    headers: { 'access-control-allow-origin': '*' },
  }));
  await context.route('https://fcmregistrations.googleapis.com/**', (route) => route.fulfill({
    json: { token: 'stand-in-fcm-token' },
    headers: { 'access-control-allow-origin': '*' },
  }));
}

test('the installed app (its worker, push and an offline reload) raises no CSP reports', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const reports = cspReports(page);
  await page.context().grantPermissions(['notifications']);
  await registerForPushWithoutAPushService(page.context());
  const firebaseCalled = page.waitForRequest('https://fcmregistrations.googleapis.com/**');
  const push = page.waitForEvent('console', { predicate: (message) => message.text().startsWith('[Push]'), timeout: 20_000 });
  await page.reload();
  // Registering for push reaches both Firebase origins, under the policy
  await firebaseCalled;
  await push;
  expect(await controllingWorker(page)).toBe('/sw.js');
  // The worker answers pages from its precached index.html: they carry the policy too
  const served = await page.goto('/clubs/any-club');
  expect(served.fromServiceWorker()).toBe(true);
  expect(served.headers()['content-security-policy-report-only']).toContain("default-src 'self'");

  await page.context().setOffline(true);
  await page.goto('/profile');
  await expect(page.getByRole('navigation')).toBeVisible();
  await page.context().setOffline(false);

  expect(reports).toEqual([]);
  await page.context().close();
});
