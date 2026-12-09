/**
 * Leaving a scan: however the player found the bottle (the camera, a photo from the device or a search),
 * and however often they went back to the camera, Close returns them to where they started the scan.
 * The label scan is answered here, so no AI is called; signing in and the catalogue search use the backend.
 */
import { test, expect } from '@playwright/test';
import { signIn, BOTTLE } from './helpers';

const LARK = { id: 'web-lark-12', name: 'Single Malt 12 Year Old', producer: 'Lark', vintage: null, category: 'SPIRITS', region: 'Tasmania', country: 'Australia' };

const labelFile = {
  name: 'label.png',
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGOYJqcBRAwoFAA4zQUptOdJ3QAAAABJRU5ErkJggg==', 'base64'),
};

/** Home's Scan a Bottle card, as the player starts a scan */
async function startScanFromHome(page) {
  await page.goto('/');
  await page.locator('main').getByText('Scan a Bottle').first().click();
  await expect(page).toHaveURL(/\/scan$/);
}

async function uploadLabel(page) {
  await page.route('**/api/scan/label', (route) => route.fulfill({ json: { scanId: 's1', confidence: 0.9, bottle: LARK, alternatives: [] } }));
  await page.locator('[data-testid="scan-upload"]').setInputFiles(labelFile);
  await expect(page).toHaveURL(/\/scan\/confirm/);
}

async function closeScan(page) {
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('main').getByText('Scan a Bottle').first()).toBeVisible();
}

test('after an uploaded photo is identified and the player scans again, Close goes back Home', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await startScanFromHome(page);
  await uploadLabel(page);

  await page.getByRole('button', { name: 'Scan again' }).click();
  await expect(page).toHaveURL(/\/scan$/);
  await closeScan(page);
});

test('after a bottle is picked from search and the player scans again, Close goes back Home', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await startScanFromHome(page);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.locator('input').first().fill('Penfolds');
  await page.getByText(BOTTLE).first().click();
  await expect(page).toHaveURL(/\/scan\/confirm/);

  await page.getByRole('button', { name: 'Scan again' }).click();
  await expect(page).toHaveURL(/\/scan$/);
  await closeScan(page);
});

test('back from search to the camera, then Close, goes back Home', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await startScanFromHome(page);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(/\/scan\/search/);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page).toHaveURL(/\/scan$/);
  await closeScan(page);
});

test('the bottle found can be put aside without scanning again', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await startScanFromHome(page);
  await uploadLabel(page);
  await closeScan(page);
});

test("the device's Back from the bottle found leaves the scan", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await startScanFromHome(page);
  await uploadLabel(page);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
});

test('a scan opened directly closes to Home', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // A page load, as from a link or an installed shortcut: the app has no screen before it
  await page.goto('/scan');
  await closeScan(page);
});
