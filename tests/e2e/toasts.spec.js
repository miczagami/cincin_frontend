/**
 * Toasts show on every screen, once: on the full-screen routes as well as the bottom-nav ones, and
 * the ones Settings shows as it signs the player out (#57).
 */
import { test, expect } from '@playwright/test';
import { signIn, signUp, toast } from './helpers';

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
  await signUp(page, { name: 'Leaving User', email: `leaving${Date.now()}@test.com` });
  await page.goto('/settings');
  // A server slow to log the player out: the app must wait for it before going to sign-in
  await page.route('**/api/auth/logout', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });

  await page.getByText('Delete account', { exact: true }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible();
  await expect(toast(page, 'Account deleted.')).toHaveCount(1);
});
