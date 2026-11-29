/**
 * What a label scan uploads. The scan API is answered here, so only the camera test, which signs in,
 * needs the backend.
 * The fixtures are JPEGs with GPS EXIF data. Each shows a gold label on a merlot ground, and the label
 * spans one sixth to five sixths of the width and of the height as the photo is shown:
 * label-with-gps.jpg is 2400×3200, small-label-with-gps.jpg is 600×800, and
 * sideways-label-with-gps.jpg is stored as 800×600 with an EXIF orientation that shows it upright at 600×800,
 * with a small gold mark in its top-left corner.
 */
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { signIn, BOTTLE, BOTTLE_ID } from './helpers';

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

const GOLD = [200, 160, 60];
const MERLOT = [110, 30, 40];

/** Whether each point of the uploaded photo, given as fractions of its width and height, has its colour. */
async function hasColours(page, imageBase64, points) {
  const colours = await page.evaluate(async ({ imageBase64, positions }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${imageBase64}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    return positions.map(([x, y]) => [...context.getImageData(Math.round(bitmap.width * x), Math.round(bitmap.height * y), 1, 1).data.slice(0, 3)]);
  }, { imageBase64, positions: points.map(([x, y]) => [x, y]) });
  const near = ([r, g, b], [R, G, B]) => Math.abs(r - R) < 30 && Math.abs(g - G) < 30 && Math.abs(b - B) < 30;
  return colours.every((colour, i) => near(colour, points[i][2]));
}

// The label spans one sixth to five sixths of each side, so along the middle row and the middle column
// it is gold just inside its edges and merlot just outside them. A crop of more than a few percent from
// any side moves an edge past its probe.
const WHOLE_LABEL = [
  [0.5, 0.5, GOLD],
  ...[[0.15, MERLOT], [0.185, GOLD], [0.815, GOLD], [0.85, MERLOT]].flatMap(([at, colour]) => [[at, 0.5, colour], [0.5, at, colour]]),
];

// The sideways fixture's mark covers 20–80 px of both sides of its upright 600×800 image. Gold at the
// mark's centre and merlot in the other three corners means the photo isn't upside down or mirrored.
const CORNER_MARK_TOP_LEFT_ONLY = [[50 / 600, 50 / 800, GOLD], [550 / 600, 50 / 800, MERLOT], [50 / 600, 750 / 800, MERLOT], [550 / 600, 750 / 800, MERLOT]];

/** Whether the uploaded photo shows the whole label, scaled down rather than cropped or blank. */
function showsWholeLabel(page, imageBase64) {
  return hasColours(page, imageBase64, WHOLE_LABEL);
}

/** What reached POST /scan/label: its type, pixel size, whether it carries EXIF, and whether it shows the whole label. */
async function describeUpload(page, upload) {
  return {
    mimeType: upload.mimeType,
    ...inspectJpeg(Buffer.from(upload.imageBase64, 'base64')),
    showsWholeLabel: await showsWholeLabel(page, upload.imageBase64),
  };
}

/** Scan the fixture through the scan store: the request body that reached POST /scan/label, and its description. */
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

  return { upload, description: await describeUpload(page, upload) };
}

test('a large photo is uploaded as a JPEG at most 1568 px on its long edge, without its EXIF data', async ({ page }) => {
  expect((await scanFixture(page, 'label-with-gps.jpg')).description).toEqual({ mimeType: 'image/jpeg', width: 1176, height: 1568, hasExif: false, showsWholeLabel: true });
});

test('a small photo is uploaded at its own size, without its EXIF data', async ({ page }) => {
  expect((await scanFixture(page, 'small-label-with-gps.jpg')).description).toEqual({ mimeType: 'image/jpeg', width: 600, height: 800, hasExif: false, showsWholeLabel: true });
});

test('a photo stored sideways is uploaded upright', async ({ page }) => {
  const { upload, description } = await scanFixture(page, 'sideways-label-with-gps.jpg');

  expect(description).toEqual({ mimeType: 'image/jpeg', width: 600, height: 800, hasExif: false, showsWholeLabel: true });
  // Its mark is in the top-left corner and no other, so it isn't upside down or mirrored either
  expect(await hasColours(page, upload.imageBase64, CORNER_MARK_TOP_LEFT_ONLY)).toBe(true);
});

test('a label photographed with the camera is uploaded resized and without EXIF data, then confirmed', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // The camera is a 2400×1350 stream of a gold label across the middle two thirds of a merlot ground
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 2400, height: 1350 });
      const context = canvas.getContext('2d');
      const paint = () => {
        context.fillStyle = 'rgb(110, 30, 40)';
        context.fillRect(0, 0, 2400, 1350);
        context.fillStyle = 'rgb(200, 160, 60)';
        context.fillRect(400, 225, 1600, 900);
      };
      paint();
      setInterval(paint, 100);
      return canvas.captureStream(10);
    };
  });
  let upload;
  await page.route('**/api/scan/label', async (route) => {
    upload = route.request().postDataJSON();
    await route.fulfill({ json: { scanId: BOTTLE_ID, confidence: 0.9, bottle: { id: BOTTLE_ID, name: BOTTLE }, alternatives: [] } });
  });

  await page.goto('/scan');
  await expect.poll(() => page.locator('video').evaluate((v) => v.videoWidth)).toBe(2400);
  await page.locator('button:has(> div.rounded-full.bg-white)').click();

  await expect(page).toHaveURL(/\/scan\/confirm/);
  await expect(page.getByText(BOTTLE).first()).toBeVisible();
  expect(await describeUpload(page, upload)).toEqual({ mimeType: 'image/jpeg', width: 1568, height: 882, hasExif: false, showsWholeLabel: true });
});
