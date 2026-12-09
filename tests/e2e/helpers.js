import fs from 'node:fs';
import { test, expect } from '@playwright/test';

export const PASSWORD = 'TestPass1';
export const BOTTLE = 'Penfolds Bin 389';
/** The seeded Penfolds bottle's ID. */
export const BOTTLE_ID = 'seed-penfolds-bin-389-cabernet-shiraz';

/** Call the API as the signed-in player. */
export function api(page, method, apiPath, body) {
  return page.evaluate(async ({ method, apiPath, body }) => (await fetch(`/api${apiPath}`, {
    method,
    headers: { Authorization: `Bearer ${sessionStorage.getItem('cin_access_token')}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  })).json(), { method, apiPath, body });
}

/**
 * Stands in for Google's and Apple's sign-in scripts (src/services/socialSignIn.js), so sign-in
 * runs without either provider: Google's button gives `google-id-token`, Apple's popup gives
 * `apple-id-token` and, as Apple does on a first sign-in, the name `appleName`. The dev server
 * offers both providers (VITE_GOOGLE_CLIENT_ID, VITE_APPLE_SERVICES_ID in playwright.config.js).
 */
export async function standInForSignInProviders(page, { appleName = { firstName: 'Apple', lastName: 'Player' } } = {}) {
  const script = (body) => (route) => route.fulfill({ contentType: 'application/javascript', body });
  await page.route('https://accounts.google.com/gsi/client', script(`
    window.google = { accounts: { id: {
      initialize(config) { window.__googleConfig = config; },
      renderButton(element) {
        const button = document.createElement('button');
        button.textContent = 'Continue with Google';
        button.onclick = () => window.__googleConfig.callback({ credential: 'google-id-token' });
        element.replaceChildren(button);
      },
    } } };
  `));
  await page.route('https://appleid.cdn-apple.com/appleauth/**', script(`
    window.AppleID = { auth: {
      init(config) { window.__appleConfig = config; },
      signIn: () => Promise.resolve({ authorization: { id_token: 'apple-id-token' }, user: { name: ${JSON.stringify(appleName)} } }),
    } };
  `));
}

/** The toasts on the page that carry `message`. */
export const toast = (page, message) => page.getByRole('alert').filter({ hasText: message });

/** Open Profile, and return its link to Settings (whose calls go out as it opens). */
export async function openProfile(page) {
  await page.goto('/profile');
  const settings = page.getByText('Settings', { exact: true });
  await expect(settings).toBeVisible();
  return settings;
}

/** The access token stops working, as one does when it expires. */
export async function expireAccessToken(page) {
  await page.evaluate(() => sessionStorage.setItem('cin_access_token', 'expired'));
}

/** The access and refresh tokens the device holds: [null, null] once the session has ended on it. */
export function deviceTokens(page) {
  return page.evaluate(() => [sessionStorage.getItem('cin_access_token'), sessionStorage.getItem('cin_refresh_token')]);
}

/** Fill in and submit the login form the page is showing. */
export async function fillLogin(page, email) {
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.getByRole('button', { name: /sign in/i }).click();
}

// The browser contexts signIn opened, each with the ID of the test that opened it. Playwright closes
// only its own `context` fixture's context, so each test's sign-ins stayed open, an app page each,
// until the worker's browser closed: across the suite they used up the CI runner's memory, and the
// runner was lost mid-run (#98). A sign-in closes the contexts earlier tests left; a test's own stay
// open while it runs, and the last test's close with the browser.
const signInContexts = new Map();

async function closeEarlierTestsContexts() {
  const { testId } = test.info();
  for (const [context, openedBy] of signInContexts) {
    if (openedBy === testId) continue;
    signInContexts.delete(context);
    await context.close().catch(() => { /* closed already, by the test or its fixture */ });
  }
}

/** The device's remembered way to guess ('wheel', the default, or 'type'): src/context/guessInputStore.js. */
const GUESS_INPUT_KEY = 'cin_guess_input';

/** Have every page of `context` remember `guessBy` ('wheel' or 'type') as the way to guess. */
export async function rememberGuessBy(context, guessBy) {
  await context.addInitScript(([key, value]) => { localStorage.setItem(key, value); }, [GUESS_INPUT_KEY, guessBy]);
}

/**
 * Sign in through the login form in a fresh browser context. With `guessBy: 'type'` the device
 * remembers typed guesses, so games open on the text input rather than the flavour wheel.
 */
export async function signIn(browser, email, { guessBy } = {}) {
  await closeEarlierTestsContexts();
  const context = await browser.newContext();
  signInContexts.set(context, test.info().testId);
  if (guessBy) await rememberGuessBy(context, guessBy);
  const page = await context.newPage();
  await page.goto('/auth/login');
  await fillLogin(page, email);
  await expect(page).not.toHaveURL(/\/auth\/login/);
  return page;
}

/** Scan search → confirm → game setup for the seeded Penfolds bottle. */
export async function pickBottle(page) {
  await page.goto('/scan/search');
  await page.locator('input').first().fill('Penfolds');
  await page.getByText(BOTTLE).first().click();
  await expect(page).toHaveURL(/\/scan\/confirm/);
  await page.getByRole('button', { name: /confirm|play|start/i }).first().click();
  await expect(page).toHaveURL(/\/game\/setup/);
}

/**
 * Without SendGrid the backend logs account emails as
 * "[Email Mock] → user <userId> | <subject> | <url>", naming the user by ID, never by address.
 * Point BACKEND_LOG at its output to test emailed links.
 */
export async function emailedLink(userId, path) {
  const log = process.env.BACKEND_LOG;
  const logPrefix = `[Email Mock] → user ${userId} `;
  for (let i = 0; i < 40; i++) {
    const line = fs.readFileSync(log, 'utf8').split('\n').reverse()
      .find((l) => l.includes(logPrefix) && l.includes(path));
    if (line) {
      const url = new URL(line.split(' | ').pop().trim());
      return url.pathname + url.search;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no ${path} email logged for user ${userId}`);
}

/** The signed-in user's ID, read from the app's auth store. */
export async function currentUserId(page) {
  return page.evaluate(async () => {
    const { default: useAuthStore } = await import('/src/context/authStore.js');
    return useAuthStore.getState().user.id;
  });
}

/**
 * Declare a date of birth on the age step of sign-up (backend ADR 0001): day, month and year, then
 * confirm it. `month` is its name as the month list shows it.
 */
export async function declareAge(page, { day = '15', month = 'January', year = '1990' } = {}) {
  await page.getByLabel('Day').fill(day);
  await page.getByLabel('Month').selectOption({ label: month });
  await page.getByLabel('Year').fill(year);
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: "Yes, that's right" }).click();
}

/**
 * Tick the Terms and the Privacy Policy on the agreement step (frontend #73), and the marketing-email
 * box if `marketingEmail`, then agree. `scope`: the page, or the dialog the step shows in.
 */
export async function agreeToTerms(scope, { marketingEmail = false, button = 'Agree and create account' } = {}) {
  await scope.getByRole('checkbox', { name: 'I agree to the Terms of Use.' }).check();
  await scope.getByRole('checkbox', { name: "I've read the Privacy Policy." }).check();
  if (marketingEmail) await scope.getByRole('checkbox', { name: /tips, new features and offers by email/ }).check();
  await scope.getByRole('button', { name: button }).click();
}

/** Fill in the sign-up form and go on to the agreement step. */
export async function fillSignUp(page, { name, email }) {
  await page.goto('/auth/signup');
  await page.getByPlaceholder('Your name').fill(name);
  await page.getByPlaceholder('you@example.com').fill(email);
  await page.getByPlaceholder('••••••••').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(/\/auth\/agree/);
}

/** Sign up through the form and the agreement step, as far as the age check. */
export async function signUp(page, { name, email, marketingEmail = false }) {
  await fillSignUp(page, { name, email });
  await agreeToTerms(page, { marketingEmail });
  await expect(page).toHaveURL(/\/auth\/age-verify/);
}

/** The version of the device's storage the app opens (utils/offlineGame.js DB_VERSION). */
export const OFFLINE_DB_VERSION = 5;

/** The games played offline that this device keeps (utils/offlineGame.js), each with whether it is refused. */
export function offlineGames(page) {
  return page.evaluate((version) => new Promise((resolve, reject) => {
    const open = indexedDB.open('cincin-offline', version);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const all = open.result.transaction('pending-games').objectStore('pending-games').getAll();
      all.onsuccess = () => { open.result.close(); resolve(all.result.map((g) => ({ localId: g.localId, hostId: g.hostId, refused: Boolean(g.refused) }))); };
      all.onerror = () => { open.result.close(); reject(all.error); };
    };
  }), OFFLINE_DB_VERSION);
}

/** Keep `games` on the device as games played offline, waiting to sync unless one says otherwise. */
export function keepOfflineGames(page, games) {
  return page.evaluate(({ games, version }) => new Promise((resolve, reject) => {
    const open = indexedDB.open('cincin-offline', version);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('bottles', { keyPath: 'id' }).createIndex('lastUsed', 'lastUsed');
      open.result.createObjectStore('pending-games', { keyPath: 'localId' });
      open.result.createObjectStore('cached-data', { keyPath: 'key' });
      open.result.createObjectStore('games-in-progress', { keyPath: 'hostId' });
      open.result.createObjectStore('note-keys', { keyPath: 'userId' });
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('pending-games', 'readwrite');
      for (const game of games) {
        tx.objectStore('pending-games').put({
          bottleId: 'b-1', rounds: [{ guesses: [{ guessText: 'cherry' }] }], createdAt: Date.now(), synced: false, ...game,
        });
      }
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => { open.result.close(); reject(tx.error); };
    };
  }), { games, version: OFFLINE_DB_VERSION });
}

/** A promise held until its `release` is called: a route that awaits it answers only then. */
export function hold() {
  let release;
  const promise = new Promise((resolve) => { release = resolve; });
  return { promise, release };
}
