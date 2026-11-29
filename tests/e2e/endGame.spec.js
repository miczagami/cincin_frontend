/**
 * The host ends a game over REST (POST /api/games/:id/end). When that fails, the API leaves the
 * game running, so the host can try again (miczagami/cincin_backend#15): the end-game dialog says
 * so and keeps its End Game button.
 */
import { test, expect } from '@playwright/test';
import { signIn, api, BOTTLE_ID } from './helpers';

/** Start a pass-the-phone game as the host; `beforeOpen(page, game)` runs before it opens at the host's turn. */
async function hostAtTurn(browser, beforeOpen = async () => {}) {
  const page = await signIn(browser, 'host@test.com');
  const game = await api(page, 'POST', '/games', { bottleId: BOTTLE_ID, multiplayerType: 'PASS_THE_PHONE', guestPlayerNames: ['Guesty'] });
  await api(page, 'POST', `/games/${game.id}/start`);
  await beforeOpen(page, game);
  await page.goto(`/game/play/${game.id}`);
  await page.getByRole('button', { name: /i'm ready/i }).click();
  return { page, game };
}

/** Start a pass-the-phone game as the host, with its first end failing; open it at the host's turn. */
function gameWhoseFirstEndFails(browser) {
  return hostAtTurn(browser, async (page) => {
    // The first end fails as the API answers a fault in production
    let ends = 0;
    await page.route('**/api/games/*/end', (route) => {
      ends += 1;
      if (ends === 1) return route.fulfill({ status: 500, json: { error: 'Internal server error' } });
      return route.continue();
    });
  });
}

const FAILED = "The game couldn't be ended. Please try again.";

/** Open the end-game dialog; returns it and its End Game button. */
async function openEndGame(page) {
  await page.getByRole('button', { name: /^end game$/i }).click();
  const dialog = page.getByRole('dialog', { name: 'End Game?' });
  return { dialog, end: dialog.getByRole('button', { name: /^end game$/i }) };
}

test("a game the host can't end says so in the end-game dialog, and ends on a retry", async ({ browser }) => {
  const { page, game } = await gameWhoseFirstEndFails(browser);
  const { dialog, end } = await openEndGame(page);

  await end.click();

  await expect(dialog.getByText(FAILED)).toBeVisible();
  await expect(page).toHaveURL(/\/game\/play\//);
  await end.click();
  await expect(page).toHaveURL(new RegExp(`/game/results/${game.id}`));
});

test('the end-game dialog opened again after a failed end and Cancel starts without the failure', async ({ browser }) => {
  const { page } = await gameWhoseFirstEndFails(browser);
  let { dialog, end } = await openEndGame(page);
  await end.click();
  await expect(dialog.getByText(FAILED)).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  ({ dialog, end } = await openEndGame(page));

  await expect(end).toBeVisible();
  await expect(dialog.getByText(FAILED)).toHaveCount(0);
});

test('Escape closes the end-game dialog, and the game goes on', async ({ browser }) => {
  const { page } = await hostAtTurn(browser);
  const { dialog } = await openEndGame(page);

  await page.keyboard.press('Escape');

  await expect(dialog).toHaveCount(0);
  await expect(page.getByPlaceholder('Type a tasting note...')).toBeVisible();
});

test('Tab keeps focus inside the end-game dialog', async ({ browser }) => {
  const { page } = await hostAtTurn(browser);
  const { dialog } = await openEndGame(page);

  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    await expect(dialog.locator(':focus')).toHaveCount(1);
  }
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.locator(':focus')).toHaveCount(1);
  }
});
