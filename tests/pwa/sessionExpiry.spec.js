/**
 * A session the server will no longer renew (the refresh token has expired or been revoked) ends
 * like a logout: on a shared device the next player must never be served the last one's API
 * responses.
 *
 * Runs against the pwa project's production build, which calls the app's own /api.
 */
import { expect } from '@playwright/test';
import { test, fetchAndCache, servedOffline } from './helpers';

/** The player is on the sign-in screen, signed out, with no tokens left on the device. */
async function signedOut(page) {
  await expect(page).toHaveURL(/\/auth$/);
  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible();
  expect(await page.evaluate(() => [sessionStorage.getItem('cin_access_token'), sessionStorage.getItem('cin_refresh_token')])).toEqual([null, null]);
}

/** Open Profile, and return its link to Settings (whose calls go out as it opens). */
async function openProfile(page) {
  await page.goto('/profile');
  const settings = page.getByText('Settings', { exact: true });
  await expect(settings).toBeVisible();
  return settings;
}

/** The access token stops working, as one does when it expires. */
async function expireAccessToken(page) {
  await page.evaluate(() => sessionStorage.setItem('cin_access_token', 'expired'));
}

test("when the session can't be refreshed, the player is signed out and the worker serves none of their API responses offline", async ({ player: page }) => {
  const theirs = ['/api/users/me', '/api/clubs'];
  await fetchAndCache(page, theirs);
  await page.context().route('**/api/auth/refresh', (route) => route.fulfill({ status: 401, json: { error: 'Invalid refresh token' } }));

  await expireAccessToken(page);
  // The app calls the API (/users/me) as it starts
  await page.reload();

  await signedOut(page);
  await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  expect(await servedOffline(page, theirs)).toEqual([]);
});

test('calls that find the session expired at the same time share one refresh, and one trip to the sign-in screen', async ({ player: page }) => {
  const settings = await openProfile(page);
  // Settings makes both calls as it opens
  const atOnce = ['/api/subscription/status', '/api/users/me'];
  // The refresh isn't answered until the app has had both turned away, so both are waiting on it
  const turnedAway = atOnce.map((path) => page.waitForEvent('requestfinished', {
    predicate: async (request) => new URL(request.url()).pathname === path && (await request.response())?.status() === 401,
  }));
  const refreshes = [];
  await page.context().route('**/api/auth/refresh', async (route) => {
    refreshes.push(route.request().url());
    await Promise.all(turnedAway);
    await route.fulfill({ status: 401, json: { error: 'Invalid refresh token' } });
  });
  // Each time the app sends the browser to sign-in (a second one would cancel the first and start over)
  const toSignIn = [];
  page.on('request', (request) => {
    if (request.isNavigationRequest() && new URL(request.url()).pathname === '/auth') toSignIn.push(request.url());
  });

  await expireAccessToken(page);
  await settings.click();

  await signedOut(page);
  expect(refreshes).toHaveLength(1);
  expect(toSignIn).toHaveLength(1);
});

test("a refresh that fails without the server refusing it (a 502 mid-deploy) keeps the player signed in, and their cached responses", async ({ player: page }) => {
  const theirs = ['/api/users/me', '/api/clubs'];
  await fetchAndCache(page, theirs);
  const settings = await openProfile(page);
  let answered;
  const refreshAnswered = new Promise((resolve) => { answered = resolve; });
  await page.context().route('**/api/auth/refresh', async (route) => {
    await route.fulfill({ status: 502, body: 'Bad Gateway' });
    answered();
  });

  await expireAccessToken(page);
  await settings.click();
  await refreshAnswered;
  // Once the server is back, the app's next call (/users/me, as it starts) renews the session:
  // it can only if the 502 left the session in place
  await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  const refreshes = [];
  page.on('response', (response) => { if (new URL(response.url()).pathname === '/api/auth/refresh') refreshes.push(response.status()); });
  // Had the 502 ended the session, the app's own trip to sign-in would cut this reload off: the URL
  // check below is what reports that
  await page.reload().catch(() => {});

  await expect(page).toHaveURL(/\/settings$/);
  await expect.poll(() => refreshes).toEqual([200]);
  await expect(page.getByRole('button', { name: 'Log Out' })).toBeVisible();
  // Settings doesn't fetch /api/clubs: it is served from what was cached before the 502
  expect(await servedOffline(page, theirs)).toEqual(theirs);
});

test('a session with no refresh token left ends the same way, without asking the server to renew it', async ({ player: page }) => {
  const theirs = ['/api/users/me', '/api/clubs'];
  await fetchAndCache(page, theirs);
  const settings = await openProfile(page);
  const refreshes = [];
  page.on('request', (request) => { if (new URL(request.url()).pathname === '/api/auth/refresh') refreshes.push(request.url()); });

  await expireAccessToken(page);
  await page.evaluate(() => sessionStorage.removeItem('cin_refresh_token'));
  await settings.click();

  await signedOut(page);
  expect(refreshes).toEqual([]);
  expect(await servedOffline(page, theirs)).toEqual([]);
});

test("a refresh that fails on its way as the app starts leaves none of the player's API responses on the device", async ({ player: page }) => {
  const theirs = ['/api/users/me', '/api/clubs'];
  await fetchAndCache(page, theirs);
  await page.context().route('**/api/auth/refresh', (route) => route.fulfill({ status: 502, body: 'Bad Gateway' }));

  await expireAccessToken(page);
  await page.reload();

  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible();
  await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  expect(await servedOffline(page, theirs)).toEqual([]);
});
