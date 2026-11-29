/**
 * Renewing a session: a renewal the server has made counts, however long its answer takes, since
 * the server has already replaced the refresh token the device holds (#58).
 */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';

test('a renewal whose answer is slow to arrive keeps the player signed in', async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/profile');
  const settings = page.getByText('Settings', { exact: true });
  await expect(settings).toBeVisible();
  // The server renews the session at once (replacing the refresh token); its answer reaches the
  // app 16s later
  let answered;
  const slowAnswer = new Promise((resolve) => { answered = resolve; });
  await page.route('**/api/auth/refresh', async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 16_000));
    await route.fulfill({ response });
    answered();
  }, { times: 1 });

  await page.evaluate(() => sessionStorage.setItem('cin_access_token', 'expired'));
  await settings.click();
  await slowAnswer;
  // The next renewal must use the token the slow answer brought
  await page.evaluate(() => sessionStorage.setItem('cin_access_token', 'expired'));
  await page.goBack();

  await expect(page.getByRole('button', { name: 'Edit Profile' })).toBeVisible();
  const renewed = await page.request.post('/api/auth/refresh', {
    data: { refreshToken: await page.evaluate(() => sessionStorage.getItem('cin_refresh_token')) },
  });
  expect(renewed.status()).toBe(200);
});

test('a renewal that answers after Log Out has finished leaves no tokens on the device', async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/settings');
  // The access token has expired; the renewal it needs answers only once Log Out has given up on it
  let logouts = 0;
  let retried;
  const logoutRetried = new Promise((resolve) => { retried = resolve; });
  await page.route('**/api/auth/logout', async (route) => {
    logouts += 1;
    if (logouts === 1) return route.fulfill({ status: 401, json: { error: 'Token expired' } });
    await route.continue();
    retried();
  });
  await page.route('**/api/auth/refresh', async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 17_000));
    await route.fulfill({ response });
  });

  await page.getByRole('button', { name: 'Log Out' }).click();
  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible({ timeout: 17_000 });
  // The late renewal is handled before the logout it was for goes out again
  await logoutRetried;

  expect(await page.evaluate(() => [sessionStorage.getItem('cin_access_token'), sessionStorage.getItem('cin_refresh_token')])).toEqual([null, null]);
});
