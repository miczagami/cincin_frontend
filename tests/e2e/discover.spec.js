/**
 * Discover shows a sponsored tasting's flat bonus from the field the API sends (cincin_backend#15),
 * and its Play Now opens the scan confirm screen with the tasting's bottle (#109).
 */
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { signIn, toast, hold, BOTTLE, BOTTLE_ID } from './helpers';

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

test("Back from Discover after a bottle couldn't be loaded doesn't try to open that bottle again", async ({ browser }) => {
  const page = await openDiscover(browser, [SPONSORED_SEEDED]);
  let tries = 0;
  await page.route('**/api/scan/confirm/**', (route) => { tries += 1; return route.fulfill({ status: 404, json: { error: 'Bottle not found' } }); });
  await page.getByRole('button', { name: 'Play Now' }).click();
  await expect(page.getByText(/couldn.t open this bottle/i)).toBeVisible();
  await expect(page).toHaveURL(/\/discover$/);
  const triesBeforeBack = tries;

  await page.goBack();
  // Back to a failed confirm screen would load the bottle again as it opens: give it time to
  await page.waitForTimeout(1000);

  expect(tries).toBe(triesBeforeBack);
});

test("after a Discover bottle that couldn't be loaded, one Back leaves Discover", async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.route('**/api/commerce/feed*', (route) => route.fulfill({ json: { items: [SPONSORED_SEEDED], total: 1 } }));
  await page.route('**/api/scan/confirm/**', (route) => route.fulfill({ status: 404, json: { error: 'Bottle not found' } }));
  await page.goto('/');
  await page.locator('a[href="/discover"]').click();
  await page.getByRole('button', { name: 'Play Now' }).click();
  await expect(page.getByText(/couldn.t open this bottle/i)).toBeVisible();
  await expect(page).toHaveURL(/\/discover$/);

  await page.goBack();

  await expect(page).toHaveURL(/\/$/);
});

test("a Discover bottle reopened with nothing before it that can't be loaded goes to Discover", async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.route('**/api/commerce/feed*', (route) => route.fulfill({ json: { items: [SPONSORED_SEEDED], total: 1 } }));
  await page.route('**/api/scan/confirm/**', (route) => route.fulfill({ status: 404, json: { error: 'Bottle not found' } }));
  // A page just loaded is the first place in the app's history: the confirm screen of a Discover
  // bottle put there, as a browser restoring a closed tab might
  await page.goto('/');
  await expect(page.locator('nav a[href="/scan"]')).toBeVisible();
  await page.evaluate((bottleId) => {
    const state = { usr: { bottleId, fromDiscovery: true }, key: 'first', idx: 0 };
    window.history.replaceState(state, '', '/scan/confirm');
    window.dispatchEvent(new PopStateEvent('popstate', { state }));
  }, BOTTLE_ID);

  await expect(page.getByText(/couldn.t open this bottle/i)).toBeVisible();
  await expect(page).toHaveURL(/\/discover$/);

  // Discover took the failed screen's place: Back doesn't open the failed bottle again
  let tries = 0;
  page.on('request', (request) => { if (request.url().includes('/api/scan/confirm/')) tries += 1; });
  await page.goBack();
  await page.waitForTimeout(1000);
  expect(tries).toBe(0);
});

test("while a Discover bottle loads, the confirm screen says so rather than showing nothing", async ({ browser }) => {
  const page = await openDiscover(browser, [SPONSORED_SEEDED]);
  const held = hold();
  await page.route('**/api/scan/confirm/**', async (route) => { await held.promise; await route.continue(); });

  await page.getByRole('button', { name: 'Play Now' }).click();

  await expect(page.getByRole('status')).toContainText(/opening/i);
  held.release();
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

// A bottle confirmed or scanned earlier in the session never stands in for the tasting's (#109)
const CLOUDY = 'Cloudy Bay Sauvignon Blanc';
const SPONSORED_CLOUDY = {
  ...SPONSORED, id: 'sp-2', title: 'Taste the Cloudy Bay',
  bottle: { ...SPONSORED.bottle, id: 'seed-cloudy-bay-sauvignon-blanc', name: CLOUDY },
};
/** The Play Now of the feed's `index`th tasting */
const playNow = (page, index) => page.getByRole('button', { name: 'Play Now' }).nth(index);

test("Play Now after setting up a game with another Discover bottle opens the tasting's bottle", async ({ browser }) => {
  const page = await openDiscover(browser, [SPONSORED_SEEDED, SPONSORED_CLOUDY]);
  await playNow(page, 0).click();
  await expect(page.getByText(BOTTLE).first()).toBeVisible();
  await page.getByRole('button', { name: /confirm/i }).click();
  await expect(page).toHaveURL(/\/game\/setup$/);
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(/\/discover$/);

  await playNow(page, 1).click();

  await expect(page.getByText(CLOUDY).first()).toBeVisible();
  await expect(page.getByText(BOTTLE)).toHaveCount(0);
});

test("Play Now after a bottle was picked from search opens the tasting's bottle, with no scan confidence", async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.route('**/api/commerce/feed*', (route) => route.fulfill({ json: { items: [SPONSORED_CLOUDY], total: 1 } }));
  await page.goto('/');
  await page.locator('nav a[href="/scan"]').click();
  await page.getByRole('button', { name: /^search$/i }).click();
  await page.locator('input').first().fill('Penfolds');
  await page.getByText(BOTTLE).first().click();
  await expect(page).toHaveURL(/\/scan\/confirm$/);
  await expect(page.getByText(/^\d+%$/)).toHaveCount(1);
  // The scan flow takes one place in history: one Back leaves it for where it began
  await page.goBack();
  await page.locator('a[href="/discover"]').click();

  await playNow(page, 0).click();

  await expect(page.getByText(CLOUDY).first()).toBeVisible();
  await expect(page.getByText(BOTTLE)).toHaveCount(0);
  await expect(page.getByText(/^\d+%$/)).toHaveCount(0);
});

test("a label photo still being read when a Discover bottle is opened doesn't replace that bottle", async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('denied', 'NotAllowedError'); };
  });
  await page.route('**/api/commerce/feed*', (route) => route.fulfill({ json: { items: [SPONSORED_CLOUDY], total: 1 } }));
  const scan = hold();
  await page.route('**/api/scan/label', async (route) => {
    await scan.promise;
    await route.fulfill({ json: { scanId: 'scan-1', confidence: 0.9, bottle: { id: BOTTLE_ID, name: BOTTLE }, alternatives: [] } });
  });
  await page.goto('/');
  await page.locator('nav a[href="/scan"]').click();
  const reading = page.waitForRequest('**/api/scan/label');
  await page.locator('[data-testid="scan-upload"]').setInputFiles(fileURLToPath(new URL('../fixtures/small-label-with-gps.jpg', import.meta.url)));
  await reading;
  await page.goBack();
  await page.locator('a[href="/discover"]').click();
  await playNow(page, 0).click();
  await expect(page.getByText(CLOUDY).first()).toBeVisible();

  const answered = page.waitForResponse('**/api/scan/label');
  scan.release();
  await answered;
  // The scan's answer is handled as it lands: give it time to show
  await page.waitForTimeout(1000);

  await expect(page).toHaveURL(/\/scan\/confirm$/);
  await expect(page.getByText(CLOUDY).first()).toBeVisible();
  expect(await page.getByText(BOTTLE).count()).toBe(0);
  expect(await page.getByText(/^\d+%$/).count()).toBe(0);
});

test("a bottle picked from search after one was opened from Discover is the one shown, with its scan confidence", async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.route('**/api/commerce/feed*', (route) => route.fulfill({ json: { items: [SPONSORED_CLOUDY], total: 1 } }));
  await page.goto('/');
  await page.locator('a[href="/discover"]').click();
  await playNow(page, 0).click();
  await expect(page.getByText(CLOUDY).first()).toBeVisible();
  await page.goBack();
  await page.goBack();
  await page.locator('nav a[href="/scan"]').click();
  await page.getByRole('button', { name: /^search$/i }).click();
  await page.locator('input').first().fill('Penfolds');

  await page.getByText(BOTTLE).first().click();

  await expect(page).toHaveURL(/\/scan\/confirm$/);
  await expect(page.getByText(BOTTLE).first()).toBeVisible();
  await expect(page.getByText(CLOUDY)).toHaveCount(0);
  await expect(page.getByText(/^\d+%$/)).toHaveCount(1);
});

test("leaving a Confirm still answering for another Discover bottle shows no error on the one opened after", async ({ browser }) => {
  const page = await openDiscover(browser, [SPONSORED_SEEDED, SPONSORED_CLOUDY]);
  await playNow(page, 0).click();
  await expect(page.getByText(BOTTLE).first()).toBeVisible();
  const held = hold();
  await page.route(`**/api/scan/confirm/${BOTTLE_ID}`, async (route) => { await held.promise; await route.continue(); });
  const answered = page.waitForResponse(`**/api/scan/confirm/${BOTTLE_ID}`);
  await page.getByRole('button', { name: /confirm/i }).click();
  await page.goBack();
  await playNow(page, 1).click();
  await expect(page.getByText(CLOUDY).first()).toBeVisible();

  held.release();
  await answered;
  // The old Confirm's answer is handled as it lands: give any toast it raises time to show
  await page.waitForTimeout(1000);

  await expect(page).toHaveURL(/\/scan\/confirm$/);
  await expect(page.getByText(CLOUDY).first()).toBeVisible();
  // Counted now: a toast closes itself, so waiting for none would pass once it had
  expect(await toast(page, /could not confirm/i).count()).toBe(0);
});

for (const [ends, answer] of [
  ['answer', (route) => route.continue()],
  ['fail', (route) => route.fulfill({ status: 500, json: { error: 'Something went wrong' } })],
]) {
  test(`leaving a Confirm whose tasting notes ${ends} late keeps the player on the Discover bottle opened after`, async ({ browser }) => {
    const page = await openDiscover(browser, [SPONSORED_SEEDED, SPONSORED_CLOUDY]);
    await playNow(page, 0).click();
    await expect(page.getByText(BOTTLE).first()).toBeVisible();
    const held = hold();
    await page.route(`**/api/scan/source-notes/${BOTTLE_ID}`, async (route) => { await held.promise; await answer(route); });
    const sourcing = page.waitForRequest(`**/api/scan/source-notes/${BOTTLE_ID}`);
    const answered = page.waitForResponse(`**/api/scan/source-notes/${BOTTLE_ID}`);
    await page.getByRole('button', { name: /confirm/i }).click();
    await sourcing;
    await page.goBack();
    await playNow(page, 1).click();
    await expect(page.getByText(CLOUDY).first()).toBeVisible();

    held.release();
    await answered;
    // The old Confirm carries on as its answer lands: give it time to move the player or warn if it would
    await page.waitForTimeout(1000);

    await expect(page).toHaveURL(/\/scan\/confirm$/);
    await expect(page.getByText(CLOUDY).first()).toBeVisible();
    // Counted now: a toast closes itself
    expect(await toast(page, /tasting notes/i).count()).toBe(0);
  });
}

test('the scan confirm screen opened with no scan and no bottle goes to the camera', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');

  await page.goto('/scan/confirm');

  await expect(page).toHaveURL(/\/scan$/);
});
