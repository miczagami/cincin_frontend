/**
 * A game the server expired, as it does a multi-device game left idle in progress
 * (miczagami/cincin_backend#36). The API is made to report the game expired.
 */
import { test, expect } from '@playwright/test';
import { signIn, api, BOTTLE_ID } from './helpers';

/** The API reports the game expired, in its state and its results. */
async function reportExpired(page, gameId) {
  await page.route(new RegExp(`/api/games/${gameId}/(state|results)$`), async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, game: { ...body.game, status: 'EXPIRED', endReason: null } } });
  });
}

test('a player who reopens an expired game is taken to its results, which say it expired', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const game = await api(page, 'POST', '/games', { bottleId: BOTTLE_ID, multiplayerType: 'PASS_THE_PHONE', guestPlayerNames: ['Guesty'] });
  await api(page, 'POST', `/games/${game.id}/start`);
  await reportExpired(page, game.id);

  await page.goto(`/game/play/${game.id}`);

  await expect(page).toHaveURL(new RegExp(`/game/results/${game.id}`));
  await expect(page.getByRole('status').filter({ hasText: 'This game expired' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share' })).toHaveCount(0);
});
