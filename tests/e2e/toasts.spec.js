/**
 * Toasts show on every screen, once: on the full-screen routes as well as the bottom-nav ones, and
 * the ones Settings shows as it signs the player out (#57).
 */
import { test, expect } from '@playwright/test';
import { signIn, signUp, toast } from './helpers';

/** A newly signed-up player, on Settings: one whose account a test may delete. */
async function newPlayerOnSettings(page, name) {
  await signUp(page, { name, email: `${name.replace(/\W/g, '').toLowerCase()}${Date.now()}@test.com` });
  await page.goto('/settings');
}

/** Ask to delete the account, and return the confirmation's Delete button. */
async function askToDelete(page) {
  await page.getByText('Delete account', { exact: true }).click();
  return page.getByRole('button', { name: 'Delete', exact: true });
}

test('a toast on a full-screen screen shows, once', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/settings');

  await page.getByText('Clear cache', { exact: true }).click();

  await expect(toast(page, 'Cache cleared.')).toHaveCount(1);
});

test('a toast on a bottom-nav screen shows, once', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/profile');

  await page.getByRole('button', { name: 'Edit Profile' }).click();
  await page.getByPlaceholder('Your name').fill('');
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(toast(page, 'Display name is required.')).toHaveCount(1);
});

test('logging out from Settings says so on the sign-in screen', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/settings');

  await page.getByRole('button', { name: 'Log Out' }).click();

  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible();
  await expect(toast(page, 'Logged out.')).toHaveCount(1);
});

test('logging out once the access token has expired still ends the session on the server', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/settings');
  // The access token expires just as the player logs out: the first logout gets the server's
  // answer to an expired token
  let logouts = 0;
  await page.route('**/api/auth/logout', async (route) => {
    logouts += 1;
    if (logouts === 1) await route.fulfill({ status: 401, json: { error: 'Token expired' } });
    else await route.continue();
  });
  // The session's newest refresh token: each renewal replaces it (and spends the one before, which
  // the server would refuse whatever logout did)
  let refreshToken = await page.evaluate(() => sessionStorage.getItem('cin_refresh_token'));
  page.on('response', async (response) => {
    if (new URL(response.url()).pathname === '/api/auth/refresh' && response.ok()) ({ refreshToken } = await response.json());
  });

  await page.getByRole('button', { name: 'Log Out' }).click();

  await expect(toast(page, 'Logged out.')).toHaveCount(1);
  const renewed = await page.request.post('/api/auth/refresh', { data: { refreshToken } });
  expect(renewed.status()).toBe(401);
});

test('a Log Out whose session renewal never answers still signs the player out, in time', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/settings');
  // The access token has expired, the server is slow to say so, and the renewal then stalls
  await page.route('**/api/auth/logout', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    await route.fulfill({ status: 401, json: { error: 'Token expired' } });
  });
  await page.route('**/api/auth/refresh', () => {});

  await page.getByRole('button', { name: 'Log Out' }).click();

  // The API's usual 15s from the tap, not 15s for each of the two calls
  await expect(toast(page, 'Logged out.')).toHaveCount(1, { timeout: 17_000 });
  expect(await page.evaluate(() => [sessionStorage.getItem('cin_access_token'), sessionStorage.getItem('cin_refresh_token')])).toEqual([null, null]);
});

test('while the server is logging the player out, Log Out shows it is working and takes no second tap', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/settings');
  let answer;
  await page.route('**/api/auth/logout', (route) => { answer = () => route.continue(); });
  const logOut = page.getByRole('button', { name: 'Log Out' });

  await logOut.click();

  await expect(logOut).toBeDisabled();
  await expect.poll(() => typeof answer).toBe('function');
  answer();
  await expect(toast(page, 'Logged out.')).toHaveCount(1);
});

test('deleting the account from Settings says so on the sign-in screen', async ({ page }) => {
  await newPlayerOnSettings(page, 'Leaving User');
  // A server slow to log the player out: the app must wait for it before going to sign-in
  await page.route('**/api/auth/logout', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });

  await (await askToDelete(page)).click();

  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible();
  await expect(toast(page, 'Account deleted.')).toHaveCount(1);
});

test('a second tap on Delete while the account is being deleted sends no second delete', async ({ page }) => {
  await newPlayerOnSettings(page, 'Twice User');
  const deletes = [];
  await page.route('**/api/users/me', async (route) => {
    if (route.request().method() !== 'DELETE') return route.continue();
    deletes.push(route.request().url());
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });

  const confirm = await askToDelete(page);
  await confirm.click();
  await confirm.click({ force: true, timeout: 1000 }).catch(() => {});

  await expect(toast(page, 'Account deleted.')).toHaveCount(1);
  expect(deletes).toHaveLength(1);
  await expect(toast(page, 'Failed to delete account.')).toHaveCount(0);
});

test('after a delete that fails, the player can tap Delete again', async ({ page }) => {
  await newPlayerOnSettings(page, 'Retry User');
  let deletes = 0;
  await page.route('**/api/users/me', async (route) => {
    if (route.request().method() !== 'DELETE') return route.continue();
    deletes += 1;
    if (deletes === 1) await route.fulfill({ status: 500, json: { error: 'Internal server error' } });
    else await route.continue();
  });

  const confirm = await askToDelete(page);
  await confirm.click();
  await expect(toast(page, 'Failed to delete account.')).toHaveCount(1);
  await confirm.click();

  await expect(toast(page, 'Account deleted.')).toHaveCount(1);
});
