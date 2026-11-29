/**
 * Every share action links to the app on playcincin.com (one constant, SHARE_URL in
 * src/services/shareLinks.js, overridable with VITE_SHARE_URL), never to cincin.app.
 */
import { test, expect } from '@playwright/test';
import { signIn, api, BOTTLE_ID } from './helpers';

const APP_LINK = 'https://app.playcincin.com';
/** A share card as drawn: a 9:16 PNG at 1080×1920 (#15). */
const STORY_PNG = { type: 'image/png', width: 1080, height: 1920 };

/** Play one finished pass-the-phone game as the signed-in player; returns its ID. */
async function playGame(page) {
  const game = await api(page, 'POST', '/games', { bottleId: BOTTLE_ID, multiplayerType: 'PASS_THE_PHONE', guestPlayerNames: ['Guesty'] });
  await api(page, 'POST', `/games/${game.id}/start`);
  await api(page, 'POST', `/games/${game.id}/guess`, { guessText: 'vanilla' });
  await api(page, 'POST', `/games/${game.id}/end`);
  return game.id;
}

/**
 * Record what the page shares: as most phones do, sharing the image file (`files: true`), or as
 * one that can't share files, text and link only. Returns a reader for what was shared.
 */
async function recordShares(page, { files }) {
  await page.evaluate((canShareFiles) => {
    window.shared = [];
    navigator.canShare = () => canShareFiles;
    navigator.share = async ({ files: shared, ...data }) => {
      // What the shared image is: its type and the size it was drawn at
      const image = shared?.[0] && await createImageBitmap(shared[0]).then(
        (bitmap) => ({ type: shared[0].type, width: bitmap.width, height: bitmap.height }),
        () => ({ type: shared[0].type, unreadable: true }),
      );
      window.shared.push({ ...data, files: shared?.length ?? 0, ...(image && { image }) });
    };
  }, files);
  return () => page.evaluate(() => window.shared);
}

/** What a share puts in front of the person it reaches: its text and link together. */
const sharedWords = (share) => `${share.text ?? ''} ${share.url ?? ''}`;

test('Palate Wrapped shares and copies a playcincin.com link', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com'); // a Pro player
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await playGame(page); // Wrapped needs a game this month
  await page.goto('/palate/wrapped');
  const share = page.getByRole('button', { name: 'Share as Image' });
  await expect(share).toBeEnabled();

  // Image share, as on most phones: the image goes with a caption that carries the link
  let shared = await recordShares(page, { files: true });
  await share.click();
  await expect.poll(shared).toHaveLength(1);
  expect((await shared())[0].files).toBe(1);
  expect((await shared())[0].image).toEqual(STORY_PNG);
  expect(sharedWords((await shared())[0])).toContain(APP_LINK);
  expect(sharedWords((await shared())[0])).not.toContain('undefined');
  // It counts the notes found, never the games played (#34, J4)
  expect(sharedWords((await shared())[0])).toMatch(/% accuracy, \d+ notes? found\./);
  expect(sharedWords((await shared())[0])).not.toMatch(/\bgames?\b/i);

  // Without file sharing: text and link
  shared = await recordShares(page, { files: false });
  await share.click();
  await expect.poll(shared).toEqual([expect.objectContaining({ url: APP_LINK, files: 0 })]);

  await page.getByRole('button', { name: 'Copy Link' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(APP_LINK);
  expect(copied).not.toContain('cincin.app');
  expect(copied).not.toContain('undefined');
  expect(copied).not.toMatch(/\bgames?\b/i);
});

test('season results share a playcincin.com link', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // A club whose season ended with standings: one game played, tagged and approved
  const club = await api(page, 'POST', '/clubs', { name: `Share Club ${Date.now()}`, seasonType: 'ROLLING' });
  const gameId = await playGame(page);
  await api(page, 'POST', `/clubs/${club.id}/games/${gameId}/tag`);
  await api(page, 'POST', `/clubs/${club.id}/games/${gameId}/approve`);
  await api(page, 'POST', `/clubs/${club.id}/seasons/${club.seasons[0].id}/end`);
  await page.goto(`/clubs/${club.id}/season-end/${club.seasons[0].id}`);
  await expect(page.getByText('Final Standings')).toBeVisible();
  const shareResults = page.getByRole('button', { name: 'Share Results as Image' });

  let shared = await recordShares(page, { files: true });
  await shareResults.click();
  await expect.poll(shared).toHaveLength(1);
  expect((await shared())[0].files).toBe(1);
  expect((await shared())[0].image).toEqual(STORY_PNG);
  expect(sharedWords((await shared())[0])).toContain(APP_LINK);
  expect(sharedWords((await shared())[0])).not.toMatch(/points|undefined/);

  shared = await recordShares(page, { files: false });
  await shareResults.click();
  await expect.poll(shared).toEqual([expect.objectContaining({ url: APP_LINK, files: 0 })]);
});

test("a Wrapped card the browser can't draw is reported, and Share still sends the text and link", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // A canvas that can't be read back as a PNG, as when toBlob fails
  await page.addInitScript(() => { HTMLCanvasElement.prototype.toBlob = function toBlob(done) { setTimeout(() => done(null)); }; });
  const reported = [];
  page.on('console', (message) => { if (message.text().startsWith('[reportError]')) reported.push(message.text()); });
  await playGame(page);
  await page.goto('/palate/wrapped');
  const share = page.getByRole('button', { name: 'Share as Image' });
  await expect(share).toBeEnabled();

  const shared = await recordShares(page, { files: true });
  await share.click();

  await expect.poll(shared).toEqual([expect.objectContaining({ url: APP_LINK, files: 0 })]);
  expect(sharedWords((await shared())[0])).toMatch(/% accuracy/);
  expect(reported).toEqual([expect.stringContaining('The card could not be drawn')]);
});

test('on a browser without roundRect (Safari before 16), the season card is still drawn and shared as an image', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.addInitScript(() => { delete CanvasRenderingContext2D.prototype.roundRect; });
  const club = await api(page, 'POST', '/clubs', { name: `Old Safari Club ${Date.now()}`, seasonType: 'ROLLING' });
  await api(page, 'POST', `/clubs/${club.id}/seasons/${club.seasons[0].id}/end`);
  await page.goto(`/clubs/${club.id}/season-end/${club.seasons[0].id}`);
  const shareResults = page.getByRole('button', { name: 'Share Results as Image' });
  await expect(shareResults).toBeEnabled();

  const shared = await recordShares(page, { files: true });
  await shareResults.click();

  await expect.poll(shared).toHaveLength(1);
  expect((await shared())[0].image).toEqual(STORY_PNG);
});

// ── The season card's number (#44, decided in #15) ──

/**
 * Record the text each share card draws, as the canvas is asked to draw it. Returns a reader for
 * the texts drawn so far.
 */
async function recordCardTexts(page) {
  await page.addInitScript(() => {
    window.cardTexts = [];
    const { fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillText = function recordedFillText(text, ...rest) {
      window.cardTexts.push(text);
      return fillText.call(this, text, ...rest);
    };
  });
  return () => page.evaluate(() => window.cardTexts);
}

/** A new club of the host's whose first season has ended and whose second, "Harvest", is running. */
async function clubInItsSecondSeason(page) {
  const club = await api(page, 'POST', '/clubs', { name: `Numbered Club ${Date.now()}`, seasonType: 'ROLLING' });
  await api(page, 'POST', `/clubs/${club.id}/seasons/${club.seasons[0].id}/end`);
  const season = await api(page, 'POST', `/clubs/${club.id}/seasons`, { name: 'Harvest', seasonType: 'ROLLING' });
  return { club, seasonId: season.id };
}

test("the card of a season ended on its screen is headed by the season's name and number", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const cardTexts = await recordCardTexts(page);
  const { club } = await clubInItsSecondSeason(page);
  await page.goto(`/clubs/${club.id}/season-end`);

  await page.getByRole('button', { name: 'End Season' }).click();

  await expect.poll(cardTexts).toContain('Harvest · Season 2');
});

test("the card of a season opened from its link is headed by the season's name and number", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const cardTexts = await recordCardTexts(page);
  const { club, seasonId } = await clubInItsSecondSeason(page);
  await api(page, 'POST', `/clubs/${club.id}/seasons/${seasonId}/end`);

  await page.goto(`/clubs/${club.id}/season-end/${seasonId}`);

  await expect.poll(cardTexts).toContain('Harvest · Season 2');
});

test('the results screen is headed by the season as its card is', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const { club } = await clubInItsSecondSeason(page);
  await page.goto(`/clubs/${club.id}/season-end`);

  await page.getByRole('button', { name: 'End Season' }).click();

  await expect(page.getByText(`${club.name} · Harvest · Season 2`, { exact: true })).toBeVisible();
});

test("a season ended while the club's season history can't be read is headed by its name alone", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const cardTexts = await recordCardTexts(page);
  const { club } = await clubInItsSecondSeason(page);
  await page.route('**/api/clubs/*/seasons', (route) => (route.request().method() === 'GET'
    ? route.fulfill({ status: 500, json: { error: 'Internal server error' } })
    : route.continue()));
  await page.goto(`/clubs/${club.id}/season-end`);

  await page.getByRole('button', { name: 'End Season' }).click();

  await expect(page.getByRole('button', { name: 'Share Results as Image' })).toBeEnabled();
  expect(await cardTexts()).toContain('Harvest');
  expect((await cardTexts()).filter((text) => /Season \d/.test(text))).toEqual([]);
});
