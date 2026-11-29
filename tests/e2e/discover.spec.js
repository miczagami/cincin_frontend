/**
 * Discover shows a sponsored tasting's flat bonus from the field the API sends (cincin_backend#15).
 */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';

/** A sponsored tasting as GET /commerce/feed sends it (cincin_backend commerceService). */
const SPONSORED = {
  id: 'sp-1',
  type: 'sponsored',
  isSponsored: true,
  title: 'Taste the Coastal Shiraz',
  subtitle: 'Can you pick the pepper and plum?',
  imageUrl: null,
  bottle: { id: 'b-1', name: 'Coastal Shiraz', producer: 'Example Estate', imageUrl: null, category: 'RED_WINE' },
  badgeText: 'Sponsored',
  bonusPoints: 10,
  brandName: 'Example Estate',
};

async function openDiscover(browser, items) {
  const page = await signIn(browser, 'player2@test.com');
  await page.route('**/api/commerce/feed*', (route) => route.fulfill({ json: { items, total: items.length } }));
  await page.goto('/discover');
  await expect(page.getByText('Taste the Coastal Shiraz')).toBeVisible();
  return page;
}

test('a sponsored tasting with a bonus shows "Featured · Bonus points", never a multiplier or a time window', async ({ browser }) => {
  const page = await openDiscover(browser, [SPONSORED]);

  await expect(page.getByText('Featured · Bonus points', { exact: true })).toBeVisible();
  await expect(page.getByText(/multiplier|×|\b\d+x\b|double|weekend|today only|limited time/i)).toHaveCount(0);
});

test('a sponsored tasting whose bonus the player has already earned shows no bonus pill', async ({ browser }) => {
  const page = await openDiscover(browser, [{ ...SPONSORED, bonusPoints: 0 }]);

  await expect(page.getByText('Sponsored', { exact: true })).toBeVisible();
  await expect(page.getByText(/bonus points/i)).toHaveCount(0);
});
