/**
 * The Palate Wrapped screen shows the numbers POST /api/palate/wrapped sends (#52). The screen is
 * the player's own, so it keeps the games count; what they share counts notes found (#34, J4).
 */
import { test, expect } from '@playwright/test';
import { signIn, api, BOTTLE_ID } from './helpers';

/** What the API sends for a player with four games in October: generateWrappedCard's shape. */
const OCTOBER = {
  periodLabel: 'October 2026',
  periodStart: '2026-09-30T14:00:00.000Z',
  periodEnd: '2026-10-31T12:59:59.000Z',
  displayName: 'Host Player',
  avatarUrl: null,
  gamesPlayed: 4,
  notesFound: 7,
  overallAccuracy: 62.5,
  topFlavourHit: { category: 'cherry', count: 3 },
  biggestMiss: { category: 'oak', count: 2 },
  mostScannedDrinkType: { type: 'WINE', count: 3 },
  improvementTrend: 12.5,
};

/** The Wrapped card on screen. */
const wrappedCard = (page) => page.getByTestId('wrapped-preview');

test('Wrapped shows the accuracy, top flavour and the rest of what the API sends', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com'); // a Pro player
  await page.route('**/api/palate/wrapped', (route) => route.fulfill({ json: OCTOBER }));
  await page.goto('/palate/wrapped');

  const card = wrappedCard(page);
  await expect(card).toBeVisible();
  await expect(card).toContainText('Palate Wrapped · October 2026');
  await expect(card.getByTestId('stat-games')).toHaveText('4Games');
  await expect(card.getByTestId('stat-accuracy')).toHaveText('62.5%Accuracy');
  await expect(card.getByTestId('stat-best')).toHaveText('cherryBest');
  await expect(card).toContainText('Top flavour: cherry (found 3 times)');
  await expect(card).toContainText('Biggest miss: oak (missed 2 times)');
  await expect(card).toContainText('Most played: Wine');
  await expect(card).toContainText('Accuracy trend: +12.5 pts');
  await expect(card).not.toContainText('undefined');
});

test('what Wrapped shares counts the notes found, not the games played', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.route('**/api/palate/wrapped', (route) => route.fulfill({ json: OCTOBER }));
  await page.goto('/palate/wrapped');
  await expect(wrappedCard(page).getByTestId('stat-games')).toHaveText('4Games'); // the screen keeps them

  await page.getByRole('button', { name: 'Copy Link' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('62.5% accuracy, 7 notes found. Top flavour: cherry.');
  expect(copied).not.toMatch(/\bgames?\b/i);
});

test("Wrapped for a player who has played this month shows the API's own numbers", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const game = await api(page, 'POST', '/games', { bottleId: BOTTLE_ID, multiplayerType: 'PASS_THE_PHONE', guestPlayerNames: ['Guesty'] });
  await api(page, 'POST', `/games/${game.id}/start`);
  await api(page, 'POST', `/games/${game.id}/guess`, { guessText: 'vanilla' });
  await api(page, 'POST', `/games/${game.id}/end`);

  const sent = page.waitForResponse((r) => r.url().endsWith('/api/palate/wrapped') && r.ok());
  await page.goto('/palate/wrapped');
  const wrapped = await (await sent).json();

  expect(wrapped.notesFound).toEqual(expect.any(Number)); // what the share card counts

  const card = wrappedCard(page);
  await expect(card.getByTestId('stat-games')).toHaveText(`${wrapped.gamesPlayed}Games`);
  await expect(card.getByTestId('stat-accuracy')).toHaveText(`${wrapped.overallAccuracy}%Accuracy`);
  await expect(card).toContainText(`Palate Wrapped · ${wrapped.periodLabel}`);
  await expect(card).not.toContainText('undefined');
});
