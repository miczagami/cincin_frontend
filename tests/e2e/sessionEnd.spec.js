/**
 * A session the server won't renew ends with a fresh page load of the sign-in screen, never an
 * in-app route there: only the fresh load wipes what the page still holds of the player (#58).
 */
import { test, expect } from '@playwright/test';
import { signIn, openProfile, expireAccessToken } from './helpers';

test('a session that ends as the app starts goes to sign-in on a fresh page, not in-page', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/profile');
  await page.route('**/api/auth/refresh', (route) => route.fulfill({ status: 401, json: { error: 'Invalid refresh token' } }));
  // Hold the fresh sign-in page, so the page that asked for it is still the one showing
  let releaseSignIn;
  const signInReleased = new Promise((resolve) => { releaseSignIn = resolve; });
  let signInAsked;
  const signInRequested = new Promise((resolve) => { signInAsked = resolve; });
  await page.route((url) => url.pathname === '/auth', async (route) => {
    if (route.request().isNavigationRequest()) { signInAsked(); await signInReleased; }
    await route.continue();
  });

  await expireAccessToken(page);
  // The app calls the API (/users/me) as it starts
  await page.reload({ waitUntil: 'commit' });
  await signInRequested;
  // An in-app route would follow within moments of the request; give it far longer than that
  await page.waitForTimeout(500);

  // page.url() follows in-app routes too, and doesn't wait for the held load as evaluate would
  expect(new URL(page.url()).pathname).toBe('/profile');
  releaseSignIn();
  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible();
});

test('going Back while the sign-in screen loads after the session ended still lands on sign-in', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const settings = await openProfile(page);
  await page.route('**/api/auth/refresh', (route) => route.fulfill({ status: 401, json: { error: 'Invalid refresh token' } }));
  // Hold the first load of the sign-in page, so Back can cut it off
  let signInAsked;
  const signInRequested = new Promise((resolve) => { signInAsked = resolve; });
  let firstLoadHeld = false;
  await page.route((url) => url.pathname === '/auth', async (route) => {
    if (route.request().isNavigationRequest() && !firstLoadHeld) {
      firstLoadHeld = true;
      signInAsked();
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    await route.continue().catch(() => {});
  });

  await expireAccessToken(page);
  await settings.click();
  await signInRequested;
  // Back cuts the held load off, which Playwright reports as the back navigation failing
  await page.goBack({ waitUntil: 'commit' }).catch(() => {});

  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible();
});

test('every call that shared a refused renewal waits for the fresh sign-in page, none is turned away in-page', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await openProfile(page);
  await page.route('**/api/auth/refresh', (route) => route.fulfill({ status: 401, json: { error: 'Invalid refresh token' } }));
  const turnedAway = [];
  page.on('console', (message) => { if (message.text().startsWith('turned away')) turnedAway.push(message.text()); });

  await expireAccessToken(page);
  await page.evaluate(() => import('/src/services/api.js').then(({ default: api }) => {
    for (const path of ['/users/me', '/clubs']) api.get(path).catch(() => console.log(`turned away: ${path}`));
  }));

  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible();
  expect(turnedAway).toEqual([]);
});
