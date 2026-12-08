/**
 * Bottle photos: the player's own photo of a label, kept by the API, and the public picture of a
 * bottle a web lookup found. A catalogue picture is linked where it's published, so it can stop
 * loading: then the next photo, or the placeholder, shows instead. The API's answers and the
 * pictures are stood in for here.
 */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';

const LARK = { id: 'web-lark-12', name: 'Single Malt 12 Year Old', producer: 'Lark', vintage: null, category: 'SPIRITS', region: 'Tasmania', country: 'Australia' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const PICTURE = 'https://pictures.example/lark-12.png';
const GONE = 'https://pictures.example/gone.png';
const MY_PHOTO = 'https://photos.example/scans/u1/s1.jpg?X-Amz-Signature=abc';

/** Pictures on the web: PICTURE and MY_PHOTO load, GONE doesn't. Records whether a referrer was sent. */
async function servePictures(page) {
  const referrers = [];
  await page.route(/https:\/\/(pictures|photos)\.example\//, (route) => {
    referrers.push(route.request().headers().referer ?? null);
    return route.request().url() === GONE
      ? route.fulfill({ status: 404, body: '' })
      : route.fulfill({ contentType: 'image/png', body: PNG });
  });
  return referrers;
}

async function pickFromSearch(page, bottle) {
  await page.route('**/api/scan/lookup', (route) => route.fulfill({ json: [bottle] }));
  await page.goto('/scan/search');
  await page.locator('input').first().fill('Qwzx Distillery');
  await page.getByRole('button', { name: 'Search online for "Qwzx Distillery"' }).click();
  await page.getByText(bottle.name).click();
  await expect(page).toHaveURL(/\/scan\/confirm/);
}

test('a bottle picture is loaded without telling its site which CinCin page it is on', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const referrers = await servePictures(page);

  await pickFromSearch(page, { ...LARK, imageUrl: PICTURE });

  const picture = page.getByRole('img', { name: `${LARK.name} label` });
  await expect.poll(() => picture.evaluate((img) => img.naturalWidth)).toBe(1);
  expect(referrers).toEqual([null]);
});

test("a bottle picture that won't load leaves the placeholder on the confirm screen", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await servePictures(page);

  await pickFromSearch(page, { ...LARK, imageUrl: GONE });

  await expect(page.getByText('Label photo')).toBeVisible();
  await expect(page.getByRole('img', { name: `${LARK.name} label` })).toHaveCount(0);
});

test("the Cellar shows the player's photo of each bottle, else its picture, else an icon", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await servePictures(page);
  const cellar = (bottles) => ({ bottles, total: bottles.length });
  const row = (id, name, more) => ({
    bottleId: id, name, category: 'WINE', subcategory: 'Shiraz', style: 'RED', rating: null, notes: null,
    tableNotes: [], lastPlayed: null, lastScannedAt: '2026-12-01T10:00:00Z', lastActivityAt: '2026-12-01T10:00:00Z',
    featuredLink: null, ...more,
  });
  await page.route('**/api/cellar', (route) => route.fulfill({ json: cellar([
    row('b1', 'Mine', { labelPhotoUrl: MY_PHOTO, imageUrl: PICTURE }),
    row('b2', 'Photo gone', { labelPhotoUrl: GONE, imageUrl: PICTURE }),
    row('b3', 'Nothing loads', { labelPhotoUrl: null, imageUrl: GONE }),
  ]) }));

  await page.goto('/cellar');

  await expect(page.getByRole('img', { name: 'Your photo of Mine' })).toHaveAttribute('src', MY_PHOTO);
  await expect(page.getByRole('img', { name: 'Photo gone', exact: true })).toHaveAttribute('src', PICTURE);
  await expect(page.getByRole('heading', { name: 'Nothing loads' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Nothing loads' })).toHaveCount(0);
});

test("game setup shows the bottle's picture, and nothing when it won't load", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await servePictures(page);
  await page.route(`**/api/scan/confirm/${LARK.id}`, (route) => route.fulfill({ json: { bottle: { ...LARK, imageUrl: GONE }, noteRange: null } }));
  await page.route(`**/api/scan/source-notes/${LARK.id}`, (route) => route.fulfill({ json: { bottleId: LARK.id, totalNotes: 6 } }));

  await pickFromSearch(page, { ...LARK, imageUrl: GONE });
  await page.getByRole('button', { name: /confirm|play|start/i }).first().click();

  await expect(page).toHaveURL(/\/game\/setup/);
  await expect(page.getByText(LARK.name).first()).toBeVisible();
  await expect(page.getByRole('img', { name: LARK.name })).toHaveCount(0);
});
