/**
 * How a season's awards read in the app. The API is answered here, so these tests need no backend.
 */
import { test, expect } from '@playwright/test';

test("a season's Steady Palate award shows under its own name and emoji", async ({ page }) => {
  await page.route('**/api/clubs/club-1/seasons', (route) => route.fulfill({
    json: [{ id: 'season-1', status: 'ENDED', finalStandings: [], awards: { steadyPalate: { userId: 'u1', displayName: 'Sam', value: 1.6 } } }],
  }));
  await page.goto('/auth/login');

  const awards = await page.evaluate(async () => {
    const { default: useClubStore } = await import('/src/context/clubStore.js');
    return (await useClubStore.getState().fetchSeasonResults('club-1', 'season-1')).awards;
  });

  expect(awards).toEqual([expect.objectContaining({ emoji: '⚖️', label: 'Steady Palate', winnerName: 'Sam' })]);
});

test('an Iron Stomach award from an API that has not renamed it yet shows as Steady Palate', async ({ page }) => {
  await page.route('**/api/clubs/club-1/seasons', (route) => route.fulfill({
    json: [{ id: 'season-1', status: 'ENDED', finalStandings: [], awards: { ironStomach: { userId: 'u1', displayName: 'Sam', value: 7 } } }],
  }));
  await page.goto('/auth/login');

  const awards = await page.evaluate(async () => {
    const { default: useClubStore } = await import('/src/context/clubStore.js');
    return (await useClubStore.getState().fetchSeasonResults('club-1', 'season-1')).awards;
  });

  expect(awards).toEqual([expect.objectContaining({ emoji: '⚖️', label: 'Steady Palate', winnerName: 'Sam' })]);
});
