/**
 * Toasts show on every screen, once: on the full-screen routes as well as the bottom-nav ones (#57).
 */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';

const toast = (page, message) => page.getByRole('alert').filter({ hasText: message });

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
