/**
 * Bottles the catalogue doesn't have yet: the search screen offers to look one up online, and a
 * scan that identifies nothing says so instead of going quietly back to the camera.
 * The web lookup and the label scan are answered here, so no AI is called; signing in and the
 * catalogue search use the backend.
 */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';

const LARK = { id: 'web-lark-12', name: 'Single Malt 12 Year Old', producer: 'Lark', vintage: null, category: 'SPIRITS', region: 'Tasmania', country: 'Australia' };

/** A query no seeded bottle matches */
const UNKNOWN = 'Qwzx Distillery';

test('a search the catalogue has nothing for can be looked up online, and a bottle found picked', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  let lookedUp;
  await page.route('**/api/scan/lookup', async (route) => {
    lookedUp = route.request().postDataJSON();
    await route.fulfill({ json: [LARK] });
  });
  await page.route(`**/api/scan/confirm/${LARK.id}`, (route) => route.fulfill({ json: { bottle: LARK, noteRange: null } }));
  await page.route(`**/api/scan/source-notes/${LARK.id}`, (route) => route.fulfill({ json: { bottleId: LARK.id, totalNotes: 6 } }));

  await page.goto('/scan/search');
  await page.locator('input').first().fill(UNKNOWN);
  await expect(page.getByText(`No bottles in CinCin yet for "${UNKNOWN}"`)).toBeVisible();
  await page.getByRole('button', { name: `Search online for "${UNKNOWN}"` }).click();

  await expect(page.getByText(LARK.name)).toBeVisible();
  expect(lookedUp).toEqual({ q: UNKNOWN });

  await page.getByText(LARK.name).click();
  await expect(page).toHaveURL(/\/scan\/confirm/);
  await expect(page.getByText(LARK.name).first()).toBeVisible();
});

test('a search with catalogue results can still be looked up online', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.route('**/api/scan/lookup', (route) => route.fulfill({ json: [LARK] }));

  await page.goto('/scan/search');
  await page.locator('input').first().fill('Penfolds');
  await expect(page.getByText('Penfolds Bin 389').first()).toBeVisible();
  await page.getByRole('button', { name: 'Not here? Search online' }).click();

  await expect(page.getByText(LARK.name)).toBeVisible();
});

test('an online lookup that fails says why', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const limit = 'Monthly scan limit reached (5 scans). Upgrade to Pro for unlimited scans.';
  await page.route('**/api/scan/lookup', (route) => route.fulfill({ status: 429, json: { error: limit } }));

  await page.goto('/scan/search');
  await page.locator('input').first().fill(UNKNOWN);
  await page.getByRole('button', { name: `Search online for "${UNKNOWN}"` }).click();

  await expect(page.getByText(limit)).toBeVisible();
});

test('an online lookup that finds nothing says so', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.route('**/api/scan/lookup', (route) => route.fulfill({ json: [] }));

  await page.goto('/scan/search');
  await page.locator('input').first().fill(UNKNOWN);
  await page.getByRole('button', { name: `Search online for "${UNKNOWN}"` }).click();

  await expect(page.getByText(`Couldn't find "${UNKNOWN}" online either`)).toBeVisible();
});

test('a scan that identifies no bottle says so, and offers another try or a search by name', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 480 });
      const context = canvas.getContext('2d');
      const paint = () => { context.fillStyle = 'rgb(110, 30, 40)'; context.fillRect(0, 0, 640, 480); };
      paint();
      setInterval(paint, 100);
      return canvas.captureStream(10);
    };
  });
  await page.route('**/api/scan/label', (route) => route.fulfill({ json: { scanId: 's1', confidence: 0, bottle: null, alternatives: [] } }));
  const shutter = page.locator('button:has(> div.rounded-full.bg-white)');

  await page.goto('/scan');
  await expect.poll(() => page.locator('video').evaluate((v) => v.videoWidth)).toBe(640);
  await shutter.click();

  await expect(page.getByText("We couldn't identify this bottle")).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText("We couldn't identify this bottle")).toBeHidden();

  await shutter.click();
  await page.getByRole('button', { name: 'Search by name' }).click();
  await expect(page).toHaveURL(/\/scan\/search/);
});

test('a scan the server turns away shows its reason', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 480 });
      canvas.getContext('2d').fillRect(0, 0, 640, 480);
      return canvas.captureStream(10);
    };
  });
  const limit = 'Monthly scan limit reached (5 scans). Upgrade to Pro for unlimited scans.';
  await page.route('**/api/scan/label', (route) => route.fulfill({ status: 429, json: { error: limit } }));

  await page.goto('/scan');
  await expect.poll(() => page.locator('video').evaluate((v) => v.videoWidth)).toBe(640);
  await page.locator('button:has(> div.rounded-full.bg-white)').click();

  await expect(page.getByText(limit)).toBeVisible();
});

test('a bottle found online shows its note range at game setup once its notes are written', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.route('**/api/scan/lookup', (route) => route.fulfill({ json: [LARK] }));
  // Just found: no notes yet, so no range when it's confirmed
  await page.route(`**/api/scan/confirm/${LARK.id}`, (route) => route.fulfill({ json: { bottle: LARK, noteRange: null } }));
  await page.route(`**/api/scan/source-notes/${LARK.id}`, (route) =>
    route.fulfill({ json: { bottleId: LARK.id, totalNotes: 6, noteRange: { low: 4, high: 8 } } }));

  await page.goto('/scan/search');
  await page.locator('input').first().fill(UNKNOWN);
  await page.getByRole('button', { name: `Search online for "${UNKNOWN}"` }).click();
  await page.getByText(LARK.name).click();
  await page.getByRole('button', { name: /confirm|play|start/i }).first().click();

  await expect(page).toHaveURL(/\/game\/setup/);
  await expect(page.getByText('4–8 tasting notes to find')).toBeVisible();
});

test('the confirm screen shows the photo of the label that was scanned, to check against the bottle found', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 480 });
      const context = canvas.getContext('2d');
      const paint = () => { context.fillStyle = 'rgb(110, 30, 40)'; context.fillRect(0, 0, 640, 480); };
      paint();
      setInterval(paint, 100);
      return canvas.captureStream(10);
    };
  });
  await page.route('**/api/scan/label', (route) => route.fulfill({ json: { scanId: 's1', confidence: 0.9, bottle: LARK, alternatives: [] } }));

  await page.goto('/scan');
  await expect.poll(() => page.locator('video').evaluate((v) => v.videoWidth)).toBe(640);
  await page.locator('button:has(> div.rounded-full.bg-white)').click();

  await expect(page).toHaveURL(/\/scan\/confirm/);
  const photo = page.getByRole('img', { name: 'The label you scanned' });
  await expect(photo).toBeVisible();
  expect(await photo.getAttribute('src')).toMatch(/^blob:/);
  await expect.poll(() => photo.evaluate((img) => img.naturalWidth)).toBe(640);
});

test('a bottle picked from search shows its catalogue picture, not an earlier scan', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const picture = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="80"/>');
  await page.route('**/api/scan/lookup', (route) => route.fulfill({ json: [{ ...LARK, imageUrl: picture }] }));

  await page.goto('/scan/search');
  await page.locator('input').first().fill(UNKNOWN);
  await page.getByRole('button', { name: `Search online for "${UNKNOWN}"` }).click();
  await page.getByText(LARK.name).click();

  await expect(page).toHaveURL(/\/scan\/confirm/);
  await expect(page.getByRole('img', { name: `${LARK.name} label` })).toHaveAttribute('src', picture);
  await expect(page.getByRole('img', { name: 'The label you scanned' })).toHaveCount(0);
});

/** A small PNG of a label, as a file the player picks */
const labelFile = (name = 'label.png') => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGOYJqcBRAwoFAA4zQUptOdJ3QAAAABJRU5ErkJggg==', 'base64'),
});

test('a photo of a label chosen from the device is scanned like one taken with the camera', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  let sent;
  await page.route('**/api/scan/label', (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ json: { scanId: 's1', confidence: 0.9, bottle: LARK, alternatives: [] } });
  });

  await page.goto('/scan');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload a photo of the label' }).click();
  await (await chooser).setFiles(labelFile());

  await expect(page).toHaveURL(/\/scan\/confirm/);
  // Sent as a JPEG, as a camera photo is, with the photo the player chose
  expect(sent.mimeType).toBe('image/jpeg');
  const photo = page.getByRole('img', { name: 'The label you scanned' });
  await expect.poll(() => photo.evaluate((img) => [img.naturalWidth, img.naturalHeight])).toEqual([2, 3]);
});

test('with no camera, a photo can be uploaded instead, and a scan that finds nothing says so', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('denied', 'NotAllowedError'); };
  });
  await page.route('**/api/scan/label', (route) => route.fulfill({ json: { scanId: 's1', confidence: 0, bottle: null, alternatives: [] } }));

  await page.goto('/scan');
  await expect(page.getByText('Camera access denied')).toBeVisible();
  await page.locator('[data-testid="scan-upload"]').setInputFiles(labelFile());
  // The same as the button, which opens the device's photo picker
  await expect(page.getByRole('button', { name: 'Upload a photo instead' })).toBeVisible();

  await expect(page.getByText("We couldn't identify this bottle")).toBeVisible();
});

test("a file that isn't a photo this browser can open says so, and isn't sent", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  let sent = false;
  await page.route('**/api/scan/label', (route) => { sent = true; return route.fulfill({ json: {} }); });

  await page.goto('/scan');
  await page.locator('[data-testid="scan-upload"]').setInputFiles({ name: 'label.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a photo') });

  await expect(page.getByText("We couldn't open that photo. Try a JPEG or PNG, or take one with the camera.")).toBeVisible();
  expect(sent).toBe(false);
});
