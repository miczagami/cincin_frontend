/**
 * What a label scan uploads. The API is answered here, so these tests need no backend.
 * The fixtures are JPEGs with GPS EXIF data, each a gold square centred on a merlot ground (the square spans
 * the middle two thirds of the width):
 * label-with-gps.jpg is 2400×3200, small-label-with-gps.jpg is 600×800, and
 * sideways-label-with-gps.jpg is stored as 800×600 with an EXIF orientation that shows it upright at 600×800.
 */
import fs from 'node:fs';
import { test, expect } from '@playwright/test';

const FIXTURES = new URL('../fixtures/', import.meta.url);

/** The JPEG's pixel size, and whether it carries an EXIF block. */
function inspectJpeg(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return { notAJpeg: true };
  let hasExif = false;
  let i = 2; // after SOI
  while (i < bytes.length) {
    const marker = bytes[i + 1];
    const length = bytes.readUInt16BE(i + 2);
    if (marker === 0xe1 && bytes.toString('latin1', i + 4, i + 10) === 'Exif\0\0') hasExif = true;
    // SOF0–SOF15, except DHT (C4), JPG (C8) and DAC (CC)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7), hasExif };
    }
    i += 2 + length;
  }
  throw new Error('No frame header in the uploaded JPEG');
}

/** Scan the fixture through the scan store and return what reached POST /scan/label. */
async function scanFixture(page, fixture) {
  let upload;
  await page.route('**/api/scan/label', async (route) => {
    upload = route.request().postDataJSON();
    await route.fulfill({ json: { scanId: 'scan-1', confidence: 0.9, bottle: { id: 'b1', name: 'Test Shiraz' }, alternatives: [] } });
  });
  await page.goto('/auth/login');

  const imageBase64 = fs.readFileSync(new URL(fixture, FIXTURES)).toString('base64');
  const result = await page.evaluate(async (imageBase64) => {
    const { default: useScanStore } = await import('/src/context/scanStore.js');
    const bytes = Uint8Array.from(atob(imageBase64), (c) => c.charCodeAt(0));
    return useScanStore.getState().scanLabel(new File([bytes], 'label.jpg', { type: 'image/jpeg' }));
  }, imageBase64);
  expect(result.success).toBe(true);

  // The uploaded photo shows the whole label, scaled down rather than cropped: its centre is the
  // gold square, and a point a tenth of the way in from the left is still the merlot ground
  const [centre, side] = await page.evaluate(async (imageBase64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${imageBase64}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const pixel = (x, y) => [...context.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)];
    return [pixel(bitmap.width / 2, bitmap.height / 2), pixel(bitmap.width / 10, bitmap.height / 2)];
  }, upload.imageBase64);
  const near = ([r, g, b], [R, G, B]) => Math.abs(r - R) < 30 && Math.abs(g - G) < 30 && Math.abs(b - B) < 30;
  const looksScaled = near(centre, [200, 160, 60]) && near(side, [110, 30, 40]);

  return { mimeType: upload.mimeType, ...inspectJpeg(Buffer.from(upload.imageBase64, 'base64')), looksScaled };
}

test('a large photo is uploaded as a JPEG at most 1568 px on its long edge, without its EXIF data', async ({ page }) => {
  expect(await scanFixture(page, 'label-with-gps.jpg')).toEqual({ mimeType: 'image/jpeg', width: 1176, height: 1568, hasExif: false, looksScaled: true });
});

test('a small photo is uploaded at its own size, without its EXIF data', async ({ page }) => {
  expect(await scanFixture(page, 'small-label-with-gps.jpg')).toEqual({ mimeType: 'image/jpeg', width: 600, height: 800, hasExif: false, looksScaled: true });
});

test('a photo stored sideways is uploaded upright', async ({ page }) => {
  expect(await scanFixture(page, 'sideways-label-with-gps.jpg')).toEqual({ mimeType: 'image/jpeg', width: 600, height: 800, hasExif: false, looksScaled: true });
});
