/**
 * Discover shows a sponsored tasting's flat bonus from the field the API sends (cincin_backend#15),
 * and its Play Now opens the scan confirm screen with the tasting's bottle (#109).
 */
import { test, expect } from '@playwright/test';
import { signIn, BOTTLE, BOTTLE_ID } from './helpers';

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

test('a sponsored tasting with a bonus shows how many points, never a multiplier or a time window', async ({ browser }) => {
  const page = await openDiscover(browser, [SPONSORED]);

  await expect(page.getByText('Featured · +10 bonus points', { exact: true })).toBeVisible();
  await expect(page.getByText(/multiplier|×|\b\d+x\b|double|weekend|today only|limited time/i)).toHaveCount(0);
});

test('a sponsored tasting whose bonus the player has already earned shows no bonus pill', async ({ browser }) => {
  const page = await openDiscover(browser, [{ ...SPONSORED, bonusPoints: 0 }]);

  await expect(page.getByText('Sponsored', { exact: true })).toBeVisible();
  await expect(page.getByText(/bonus points/i)).toHaveCount(0);
});

// Play Now starts a game with the tasting's bottle: the scan confirm screen, as after a scan (#109)
const SPONSORED_SEEDED = { ...SPONSORED, bottle: { ...SPONSORED.bottle, id: BOTTLE_ID, name: BOTTLE } };

test("a sponsored tasting's Play Now opens the scan confirm screen with its bottle", async ({ browser }) => {
  const page = await openDiscover(browser, [SPONSORED_SEEDED]);

  await page.getByRole('button', { name: 'Play Now' }).click();

  await expect(page).toHaveURL(/\/scan\/confirm$/);
  await expect(page.getByText(BOTTLE).first()).toBeVisible();
});

test("a bottle opened from Discover shows no scan confidence, as nothing was scanned", async ({ browser }) => {
  const page = await openDiscover(browser, [SPONSORED_SEEDED]);

  await page.getByRole('button', { name: 'Play Now' }).click();

  await expect(page.getByText(BOTTLE).first()).toBeVisible();
  await expect(page.getByText(/^\d+%$/)).toHaveCount(0);
});

test("a Discover bottle that can't be loaded tells the player and goes back to Discover, not the camera", async ({ browser }) => {
  const page = await openDiscover(browser, [SPONSORED_SEEDED]);
  await page.route('**/api/scan/confirm/**', (route) => route.fulfill({ status: 404, json: { error: 'Bottle not found' } }));

  await page.getByRole('button', { name: 'Play Now' }).click();

  await expect(page.getByText(/couldn.t open this bottle/i)).toBeVisible();
  await expect(page).toHaveURL(/\/discover$/);
});

test("while a Discover bottle loads, the confirm screen says so rather than showing nothing", async ({ browser }) => {
  const page = await openDiscover(browser, [SPONSORED_SEEDED]);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/scan/confirm/**', async (route) => { await held; await route.continue(); });

  await page.getByRole('button', { name: 'Play Now' }).click();

  await expect(page.getByRole('status')).toContainText(/opening/i);
  release();
  await expect(page.getByText(BOTTLE).first()).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
});

test("Confirm on a bottle opened from Discover sets up a game with it", async ({ browser }) => {
  const page = await openDiscover(browser, [SPONSORED_SEEDED]);
  await page.getByRole('button', { name: 'Play Now' }).click();
  await expect(page.getByText(BOTTLE).first()).toBeVisible();

  await page.getByRole('button', { name: /confirm/i }).click();

  await expect(page).toHaveURL(/\/game\/setup$/);
  await expect(page.getByText(BOTTLE).first()).toBeVisible();
});

test('the scan confirm screen opened with no scan and no bottle goes to the camera', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');

  await page.goto('/scan/confirm');

  await expect(page).toHaveURL(/\/scan$/);
});
