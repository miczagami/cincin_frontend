/**
 * The bottle the scan store holds is the one the player last chose (#109): a bottle opened from
 * Discover never stands in for one scanned later, and a slow answer for an earlier bottle never
 * replaces a later one. The scan API is answered here, so no backend is needed.
 */
import fs from 'node:fs';
import { test, expect } from '@playwright/test';

const FIXTURES = new URL('../fixtures/', import.meta.url);
const PENFOLDS = { id: 'penfolds', name: 'Penfolds Bin 389' };
const CLOUDY = { id: 'cloudy', name: 'Cloudy Bay Sauvignon Blanc' };

/** Answers the confirm of each bottle when its `release` is called, or at once if it has none. */
async function answerConfirms(page, held = {}) {
  await page.route('**/api/scan/confirm/*', async (route) => {
    const id = route.request().url().split('/').pop();
    await held[id]?.promise;
    await route.fulfill({ json: { bottle: id === CLOUDY.id ? CLOUDY : PENFOLDS, noteRange: null } });
  });
}

function hold() {
  let release;
  const promise = new Promise((resolve) => { release = resolve; });
  return { promise, release };
}

/**
 * Calls the scan store's `method` in the page with `arg` (for scanLabel, a JPEG's base64), and gives
 * back the bottles the store then holds.
 */
async function inStore(page, method, arg) {
  return page.evaluate(async ({ method, arg }) => {
    const { default: useScanStore } = await import('/src/context/scanStore.js');
    const store = useScanStore.getState();
    if (method === 'scanLabel') {
      const bytes = Uint8Array.from(atob(arg), (c) => c.charCodeAt(0));
      await store.scanLabel(new File([bytes], 'label.jpg', { type: 'image/jpeg' }));
    } else if (method) {
      await store[method](arg);
    }
    const { confirmedBottle, scanResult } = useScanStore.getState();
    return { confirmed: confirmedBottle?.id ?? null, scanned: scanResult?.topCandidate?.id ?? null };
  }, { method, arg });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/auth/login');
});

test("an earlier bottle's confirm that answers last doesn't replace the bottle confirmed after it", async ({ page }) => {
  const penfolds = hold();
  await answerConfirms(page, { penfolds });

  const earlier = inStore(page, 'confirmBottle', 'penfolds');
  await page.waitForRequest('**/api/scan/confirm/penfolds');
  await inStore(page, 'confirmBottle', 'cloudy');
  penfolds.release();
  await earlier;

  expect(await inStore(page)).toEqual({ confirmed: 'cloudy', scanned: null });
});

test('a confirm still answering when the store is reset leaves no bottle', async ({ page }) => {
  const penfolds = hold();
  await answerConfirms(page, { penfolds });

  const earlier = inStore(page, 'confirmBottle', 'penfolds');
  await page.waitForRequest('**/api/scan/confirm/penfolds');
  await inStore(page, 'reset');
  penfolds.release();
  await earlier;

  expect(await inStore(page)).toEqual({ confirmed: null, scanned: null });
});

test('a label scanned after a bottle was opened from Discover is the bottle shown, not the one opened', async ({ page }) => {
  await answerConfirms(page);
  await page.route('**/api/scan/label', (route) => route.fulfill({ json: { scanId: 'scan-1', confidence: 0.93, bottle: PENFOLDS, alternatives: [] } }));
  await inStore(page, 'confirmBottle', 'cloudy');

  const imageBase64 = fs.readFileSync(new URL('small-label-with-gps.jpg', FIXTURES)).toString('base64');
  const bottles = await inStore(page, 'scanLabel', imageBase64);

  expect(bottles).toEqual({ confirmed: null, scanned: 'penfolds' });
});

test('a barcode scanned after a bottle was opened from Discover is the bottle shown, not the one opened', async ({ page }) => {
  await answerConfirms(page);
  await page.route('**/api/scan/barcode', (route) => route.fulfill({ json: { scanId: 'scan-1', confidence: 1, bottle: PENFOLDS, alternatives: [] } }));
  await inStore(page, 'confirmBottle', 'cloudy');

  const bottles = await inStore(page, 'scanBarcode', '9300000000000');

  expect(bottles).toEqual({ confirmed: null, scanned: 'penfolds' });
});
