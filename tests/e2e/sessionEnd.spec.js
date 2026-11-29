/**
 * A session the server won't renew ends with a fresh page load of the sign-in screen, never an
 * in-app route there: only the fresh load wipes what the page still holds of the player (#58).
 */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';

test('a session that ends as the app starts goes to sign-in on a fresh page, not in-page', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/profile');
  await page.route('**/api/auth/refresh', (route) => route.fulfill({ status: 401, json: { error: 'Invalid refresh token' } }));
  // Hold the fresh sign-in page, so the page that asked for it is still the one showing
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  let asked;
  const leaving = new Promise((resolve) => { asked = resolve; });
  await page.route((url) => url.pathname === '/auth', async (route) => {
    if (route.request().isNavigationRequest()) { asked(); await held; }
    await route.continue();
  });

  await page.evaluate(() => sessionStorage.setItem('cin_access_token', 'expired'));
  // The app calls the API (/users/me) as it starts
  await page.reload({ waitUntil: 'commit' });
  await leaving;
  // An in-app route would follow within moments of the request; give it far longer than that
  await page.waitForTimeout(500);

  // page.url() follows in-app routes too, and doesn't wait for the held load as evaluate would
  expect(new URL(page.url()).pathname).toBe('/profile');
  release();
  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible();
});
