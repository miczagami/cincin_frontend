/**
 * Guest players on game setup: the ✕ beside a guest takes them out of the game.
 */
import { test, expect } from '@playwright/test';
import { signIn, pickBottle } from './helpers';

test('a guest removed on setup is left out of the created game', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await pickBottle(page);

  for (const name of ['Ada', 'Bea']) {
    await page.getByPlaceholder('Add player name').fill(name);
    await page.getByRole('button', { name: 'Add' }).click();
  }
  const guestRow = (name) => page.getByText(name, { exact: true }).locator('..');
  await guestRow('Ada').getByRole('button', { name: '✕' }).click();
  await expect(guestRow('Ada')).toHaveCount(0);
  await expect(guestRow('Bea')).toBeVisible();

  await page.getByRole('button', { name: /create game/i }).click();
  await expect(page).toHaveURL(/\/game\/lobby\//);
  await expect(page.getByText('Bea', { exact: true })).toBeVisible();
  await expect(page.getByText('Ada', { exact: true })).toHaveCount(0);
});
