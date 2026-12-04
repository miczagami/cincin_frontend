/**
 * Signing out from Profile: Log Out ends at the splash screen, Switch account at the login form,
 * so another player at the table can sign in on the same phone. The next sign-in ends at Home,
 * not on the screen the last player left from.
 */
import { test, expect } from '@playwright/test';
import { signIn, fillLogin, deviceTokens } from './helpers';

test('Switch account on Profile signs out to the login form, and the next player lands on Home', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/profile');
  await expect(page.getByText('host@test.com')).toBeVisible();

  await page.getByRole('button', { name: 'Switch account' }).click();

  await expect(page).toHaveURL(/\/auth\/login$/);
  expect(await deviceTokens(page)).toEqual([null, null]);

  await fillLogin(page, 'player2@test.com');
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/profile');
  await expect(page.getByText('player2@test.com')).toBeVisible();
});

test('Log Out on Profile signs out to the splash screen', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/profile');

  await page.getByRole('button', { name: 'Log Out' }).click();

  await expect(page).toHaveURL(/\/auth$/);
  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible();
  expect(await deviceTokens(page)).toEqual([null, null]);
});

test('Switch account on Settings ends at the login form, and the next sign-in at Home, not Settings', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/settings');

  await page.getByRole('button', { name: 'Switch account' }).click();

  await expect(page).toHaveURL(/\/auth\/login$/);
  await fillLogin(page, 'player2@test.com');
  await expect(page).toHaveURL(/\/$/);
});
