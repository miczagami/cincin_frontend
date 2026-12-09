/**
 * The bottle the scan store holds is the one the player last chose (#109): a bottle opened from
 * Discover never stands in for one scanned later, and a slow answer for an earlier bottle never
 * replaces a later one. The scan API is answered here, so no backend is needed.
 */
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { hold } from './helpers';

const FIXTURES = new URL('../fixtures/', import.meta.url);
/** A photo of a label, as scanLabel is called with it in the page (see inStore) */
const LABEL_BASE64 = fs.readFileSync(new URL('small-label-with-gps.jpg', FIXTURES)).toString('base64');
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
    const { confirmedBottle, scanResult, isSourcing } = useScanStore.getState();
    return { confirmed: confirmedBottle?.id ?? null, scanned: scanResult?.topCandidate?.id ?? null, sourcing: isSourcing };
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

  expect(await inStore(page)).toEqual({ confirmed: 'cloudy', scanned: null, sourcing: false });
});

test('a confirm still answering when the store is reset leaves no bottle', async ({ page }) => {
  const penfolds = hold();
  await answerConfirms(page, { penfolds });

  const earlier = inStore(page, 'confirmBottle', 'penfolds');
  await page.waitForRequest('**/api/scan/confirm/penfolds');
  await inStore(page, 'reset');
  penfolds.release();
  await earlier;

  expect(await inStore(page)).toEqual({ confirmed: null, scanned: null, sourcing: false });
});

test('a label scanned after a bottle was opened from Discover is the bottle shown, not the one opened', async ({ page }) => {
  await answerConfirms(page);
  await page.route('**/api/scan/label', (route) => route.fulfill({ json: { scanId: 'scan-1', confidence: 0.93, bottle: PENFOLDS, alternatives: [] } }));
  await inStore(page, 'confirmBottle', 'cloudy');

  const bottles = await inStore(page, 'scanLabel', LABEL_BASE64);

  expect(bottles).toEqual({ confirmed: null, scanned: 'penfolds', sourcing: false });
});

test('a barcode scanned after a bottle was opened from Discover is the bottle shown, not the one opened', async ({ page }) => {
  await answerConfirms(page);
  await page.route('**/api/scan/barcode', (route) => route.fulfill({ json: { scanId: 'scan-1', confidence: 1, bottle: PENFOLDS, alternatives: [] } }));
  await inStore(page, 'confirmBottle', 'cloudy');

  const bottles = await inStore(page, 'scanBarcode', '9300000000000');

  expect(bottles).toEqual({ confirmed: null, scanned: 'penfolds', sourcing: false });
});

// A bottle the player scans or picks while a Discover bottle is still loading is the one kept
for (const [how, method, arg] of [
  ['a label is scanned', 'scanLabel', LABEL_BASE64],
  ['a barcode is scanned', 'scanBarcode', '9300000000000'],
  ['a bottle is picked from search', 'pickBottle', CLOUDY],
]) {
  test(`a confirm still answering when ${how} doesn't replace the bottle scanned or picked`, async ({ page }) => {
    const penfolds = hold();
    await answerConfirms(page, { penfolds });
    await page.route('**/api/scan/label', (route) => route.fulfill({ json: { scanId: 'scan-1', confidence: 0.93, bottle: CLOUDY, alternatives: [] } }));
    await page.route('**/api/scan/barcode', (route) => route.fulfill({ json: { scanId: 'scan-1', confidence: 1, bottle: CLOUDY, alternatives: [] } }));

    const earlier = inStore(page, 'confirmBottle', 'penfolds');
    await page.waitForRequest('**/api/scan/confirm/penfolds');
    const scanned = await inStore(page, method, arg);
    penfolds.release();
    await earlier;

    expect(scanned).toEqual({ confirmed: null, scanned: 'cloudy', sourcing: false });
    expect(await inStore(page)).toEqual({ confirmed: null, scanned: 'cloudy', sourcing: false });
  });
}

test("an earlier bottle's confirm that fails while a later one is still loading leaves it loading", async ({ page }) => {
  const penfolds = hold();
  const cloudy = hold();
  await page.route('**/api/scan/confirm/*', async (route) => {
    const id = route.request().url().split('/').pop();
    if (id === PENFOLDS.id) {
      await penfolds.promise;
      await route.fulfill({ status: 500, json: { error: 'Something went wrong' } });
    } else {
      await cloudy.promise;
      await route.fulfill({ json: { bottle: CLOUDY, noteRange: null } });
    }
  });

  const earlier = inStore(page, 'confirmBottle', 'penfolds');
  await page.waitForRequest('**/api/scan/confirm/penfolds');
  const later = inStore(page, 'confirmBottle', 'cloudy');
  await page.waitForRequest('**/api/scan/confirm/cloudy');
  penfolds.release();
  await earlier;

  expect(await inStore(page)).toEqual({ confirmed: null, scanned: null, sourcing: true });
  cloudy.release();
  await later;
  expect(await inStore(page)).toEqual({ confirmed: 'cloudy', scanned: null, sourcing: false });
});

test("an earlier bottle's tasting notes answering after another bottle was chosen leave that bottle's notes alone", async ({ page }) => {
  const notes = hold();
  await answerConfirms(page);
  await page.route('**/api/scan/source-notes/*', async (route) => {
    await notes.promise;
    await route.fulfill({ json: { bottleId: PENFOLDS.id, totalNotes: 8, noteRange: { low: 6, high: 10 } } });
  });
  await inStore(page, 'confirmBottle', 'penfolds');

  const earlier = inStore(page, 'sourceNotes', 'penfolds');
  await page.waitForRequest('**/api/scan/source-notes/penfolds');
  await inStore(page, 'confirmBottle', 'cloudy');
  notes.release();
  await earlier;

  const bottle = await page.evaluate(async () => {
    const { default: useScanStore } = await import('/src/context/scanStore.js');
    const { confirmedBottle, isSourcing } = useScanStore.getState();
    return { id: confirmedBottle.id, noteCount: confirmedBottle.noteCount ?? null, noteRange: confirmedBottle.noteRange, isSourcing };
  });
  expect(bottle).toEqual({ id: 'cloudy', noteCount: null, noteRange: null, isSourcing: false });
});

// A scan still answering when the player moves on, such as opening a bottle from Discover, is dropped
for (const [what, method, arg, path] of [
  ['label', 'scanLabel', LABEL_BASE64, '**/api/scan/label'],
  ['barcode', 'scanBarcode', '9300000000000', '**/api/scan/barcode'],
]) {
  /** Starts the scan with its answer held, resets the store, then lets the scan `answer` */
  async function scanThenReset(page, answer) {
    const scan = hold();
    await page.route(path, async (route) => { await scan.promise; await answer(route); });
    const earlier = inStore(page, method, arg);
    await page.waitForRequest(path);
    await inStore(page, 'reset');
    scan.release();
    await earlier;
  }

  test(`a ${what} scan answering after the store is reset leaves no bottle`, async ({ page }) => {
    await scanThenReset(page, (route) => route.fulfill({ json: { scanId: 'scan-1', confidence: 0.9, bottle: PENFOLDS, alternatives: [] } }));

    expect(await inStore(page)).toEqual({ confirmed: null, scanned: null, sourcing: false });
  });

  test(`a ${what} scan failing after the store is reset leaves no scan error`, async ({ page }) => {
    await scanThenReset(page, (route) => route.fulfill({ status: 500, json: { error: 'Something went wrong' } }));

    const { scanError, isScanning } = await page.evaluate(async () => {
      const { default: useScanStore } = await import('/src/context/scanStore.js');
      return useScanStore.getState();
    });
    expect({ scanError, isScanning }).toEqual({ scanError: null, isScanning: false });
  });
}

// A scan the player moves on from by choosing a bottle another way leaves the camera ready to scan again
for (const [how, method, arg] of [
  ['a bottle is picked from search', 'pickBottle', CLOUDY],
  ['a bottle is asked for by its id', 'confirmBottle', 'cloudy'],
]) {
  test(`a label scan answering after ${how} leaves the scan screen ready`, async ({ page }) => {
    await answerConfirms(page);
    const scan = hold();
    await page.route('**/api/scan/label', async (route) => {
      await scan.promise;
      await route.fulfill({ json: { scanId: 'scan-1', confidence: 0.9, bottle: PENFOLDS, alternatives: [] } });
    });

    const earlier = inStore(page, 'scanLabel', LABEL_BASE64);
    await page.waitForRequest('**/api/scan/label');
    await inStore(page, method, arg);
    scan.release();
    await earlier;

    const isScanning = await page.evaluate(async () => {
      const { default: useScanStore } = await import('/src/context/scanStore.js');
      return useScanStore.getState().isScanning;
    });
    expect(isScanning).toBe(false);
  });
}
