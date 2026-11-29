/**
 * A session the server will no longer renew (the refresh token has expired or been revoked) ends
 * like a logout: on a shared device the next player must never be served the last one's API
 * responses.
 *
 * Runs against the pwa project's production build, which calls the app's own /api.
 */
import { test as base, expect } from '@playwright/test';
import { signIn } from '../e2e/helpers';
import { controllingWorker, fetchAndCache, servedOffline } from './helpers';

// player: the seeded host, signed in, in a page the worker controls
const test = base.extend({
  player: async ({ browser }, use) => {
    const page = await signIn(browser, 'host@test.com');
    await controllingWorker(page);
    await use(page);
    await page.context().close();
  },
});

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

  await expect(page).toHaveURL(/\/auth$/);
  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible();
  await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  expect(await servedOffline(page, theirs)).toEqual([]);
});
