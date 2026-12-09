/**
 * A scan to look a bottle up, not to play it: Scan / Log in the Cellar ends in Add to Cellar, which
 * puts the bottle in the Cellar (POST /cellar/:bottleId) and goes back there with it marked; Play this
 * bottle is still there. A scan from Home stays game-first, with a quieter Just save it to my Cellar.
 * The label scan and the sourcing of tasting notes are answered here, so no AI is called; signing in,
 * the catalogue search and the Cellar use the backend.
 */
import { test, expect } from '@playwright/test';
import { signIn, toast, BOTTLE, BOTTLE_ID } from './helpers';

const labelFile = {
  name: 'label.png',
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGOYJqcBRAwoFAA4zQUptOdJ3QAAAABJRU5ErkJggg==', 'base64'),
};

/** The label scan finds the seeded bottle; the notes sourced for it are counted, not fetched */
async function answerScans(page) {
  const sourced = [];
  await page.route('**/api/scan/label', (route) => route.fulfill({
    json: { scanId: 's1', confidence: 0.92, bottle: { id: BOTTLE_ID, name: BOTTLE, producer: 'Penfolds', category: 'WINE' }, alternatives: [] },
  }));
  await page.route('**/api/scan/source-notes/**', (route) => {
    sourced.push(route.request().url().split('/').pop());
    return route.fulfill({ json: { bottleId: BOTTLE_ID, totalNotes: 6, noteRange: { low: 4, high: 8 } } });
  });
  return sourced;
}

async function scanFromCellar(page) {
  await page.goto('/cellar');
  await page.getByRole('button', { name: 'Scan / Log' }).click();
  await expect(page).toHaveURL(/\/scan\?for=cellar$/);
}

const card = (page, name) => page.getByRole('article').filter({ has: page.getByRole('heading', { name }) });

test('a label scanned from the Cellar is added to it, not played, and marked there', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const sourced = await answerScans(page);
  await scanFromCellar(page);
  await page.locator('[data-testid="scan-upload"]').setInputFiles(labelFile);

  await expect(page).toHaveURL(/\/scan\/confirm\?for=cellar$/);
  await expect(page.getByRole('button', { name: 'Confirm & Setup Game' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Play this bottle' })).toBeVisible();
  await page.getByRole('button', { name: 'Add to Cellar' }).click();

  await expect(page).toHaveURL(/\/cellar$/);
  await expect(toast(page, 'Added to your Cellar')).toBeVisible();
  await expect(card(page, BOTTLE).getByText('Just added')).toBeVisible();
  // Its tasting notes made ready for a game, without showing them
  expect(sourced).toEqual([BOTTLE_ID]);
  // Back from the Cellar leaves it, not back into the scan
  await page.goBack();
  await expect(page).not.toHaveURL(/\/scan/);
});

test('a bottle picked from search in a Cellar scan is added to the Cellar', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await answerScans(page);
  await scanFromCellar(page);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(/\/scan\/search\?for=cellar$/);
  await page.locator('input').first().fill('Penfolds');
  await page.getByText(BOTTLE).first().click();

  await expect(page).toHaveURL(/\/scan\/confirm\?for=cellar$/);
  await page.getByRole('button', { name: 'Add to Cellar' }).click();
  await expect(page).toHaveURL(/\/cellar$/);
  await expect(card(page, BOTTLE).getByText('Just added')).toBeVisible();
});

test('a Cellar scan can still be played', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await answerScans(page);
  await scanFromCellar(page);
  await page.locator('[data-testid="scan-upload"]').setInputFiles(labelFile);
  await page.getByRole('button', { name: 'Play this bottle' }).click();
  await expect(page).toHaveURL(/\/game\/setup/);
});

test('closing a Cellar scan goes back to the Cellar', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await scanFromCellar(page);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(/\/cellar$/);
  await expect(page.getByRole('heading', { name: 'Cellar' })).toBeVisible();
});

test('a scan from Home is for playing, and can just be saved to the Cellar instead', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await answerScans(page);
  await page.goto('/');
  await page.locator('main').getByText('Scan a Bottle').first().click();
  await page.locator('[data-testid="scan-upload"]').setInputFiles(labelFile);

  await expect(page).toHaveURL(/\/scan\/confirm$/);
  await expect(page.getByRole('button', { name: 'Confirm & Setup Game' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add to Cellar' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Just save it to my Cellar' }).click();

  await expect(page).toHaveURL(/\/cellar$/);
  await expect(card(page, BOTTLE).getByText('Just added')).toBeVisible();
  // The Cellar took the scan's place: Back goes Home
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
});

test("a bottle the Cellar couldn't take says so, and the player stays on it", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await answerScans(page);
  await page.route(`**/api/cellar/${BOTTLE_ID}`, (route) => (route.request().method() === 'POST' ? route.abort() : route.fallback()));
  await scanFromCellar(page);
  await page.locator('[data-testid="scan-upload"]').setInputFiles(labelFile);
  await page.getByRole('button', { name: 'Add to Cellar' }).click();

  await expect(toast(page, "Couldn't add it to your Cellar")).toBeVisible();
  await expect(page).toHaveURL(/\/scan\/confirm\?for=cellar$/);
  await expect(page.getByRole('button', { name: 'Add to Cellar' })).toBeEnabled();
});
