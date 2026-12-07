/**
 * The Palate Profile's flavour wheel (Priority 11) is lit from the profile's stats by node of the
 * drink shown (nodeAccuracy): each segment as strong as the hit rate on it, and a stat of another
 * drink's tree never lights this one, even where the names are the same.
 */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';

/** What GET /api/palate/profile sends for an active profile: getProfile's shape. */
const PROFILE = {
  status: 'active',
  view: 'all_time',
  user: { displayName: 'Host Player', avatarUrl: null },
  overall: { overallAccuracy: 60, gamesPlayed: 5, averageScore: 4 },
  // By name, "oak" would light wine's Oak: it is beer's
  categoryAccuracy: [{ category: 'oak', accuracy: 100, totalGuesses: 2, correctGuesses: 2, gamesAppearedIn: 2, confidence: 'low' }],
  nodeAccuracy: [
    { drinkType: 'WINE', nodeId: 'wine-d-cherry', category: 'cherry', accuracy: 75, totalGuesses: 4, correctGuesses: 3, gamesAppearedIn: 3, confidence: 'high' },
    { drinkType: 'BEER', nodeId: 'beer-d-oak', category: 'oak', accuracy: 100, totalGuesses: 2, correctGuesses: 2, gamesAppearedIn: 2, confidence: 'low' },
  ],
  strengths: [],
  weaknesses: [],
  drinkTypeAccuracy: [
    { drinkType: 'WINE', accuracy: 75, totalGuesses: 4, correctGuesses: 3 },
    { drinkType: 'BEER', accuracy: 100, totalGuesses: 2, correctGuesses: 2 },
  ],
  trend: [],
  gamesPlayed: 5,
};

const segment = (page, id) => page.locator(`[data-node-id="${id}"]`);

test("the profile wheel lights each node of the drink shown by its own hit rate, and not another drink's", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com'); // a Pro player
  await page.route('**/api/palate/profile*', (route) => route.fulfill({ json: PROFILE }));
  await page.goto('/palate/profile');

  // Wine, the drink guessed most: cherry at 75% (0.2 + 0.8 × 0.75), Oak unlit
  await expect(segment(page, 'wine-d-cherry')).toHaveAttribute('opacity', '0.8');
  await expect(segment(page, 'wine-c-oak')).toHaveAttribute('opacity', '0.2');

  // Beer's oak lights beer's wheel
  await page.getByLabel('Drink').selectOption('BEER');
  await expect(segment(page, 'beer-d-oak')).toHaveAttribute('opacity', '1');
});
