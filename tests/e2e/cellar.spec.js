// The Cellar (#115, backend#97): the tab that was Buy. Each test signs up a new player and puts
// bottles in their Cellar by playing one-round solo games of the seeded bottles through the API.
import { test, expect } from '@playwright/test';
import { api, signUp, declareAge, BOTTLE_ID } from './helpers.js';

const PENFOLDS = { id: BOTTLE_ID, name: 'Penfolds Bin 389 Cabernet Shiraz' };
const CLOUDY_BAY = { id: 'seed-cloudy-bay-sauvignon-blanc', name: 'Cloudy Bay Sauvignon Blanc' };

let players = 0;
async function newPlayer(page) {
  players += 1;
  await signUp(page, { name: 'Cellar Player', email: `cellar${Date.now()}${players}@test.com` });
  await declareAge(page);
  await expect(page).toHaveURL(/\/auth\/notifications/);
}

/** A one-round solo game of `bottleId`, guessing `guessText`, played to its end. */
async function playSolo(page, bottleId, guessText) {
  const game = await api(page, 'POST', '/games', { bottleId, multiplayerType: 'PASS_THE_PHONE', maxRounds: 1 });
  expect(game.id).toBeTruthy();
  await api(page, 'POST', `/games/${game.id}/start`);
  await api(page, 'POST', `/games/${game.id}/guess`, { guessText });
  await api(page, 'POST', `/games/${game.id}/advance`);
}

const card = (page, bottle) => page.getByRole('article', { name: bottle.name });
const pressedGlasses = (scope) => scope.getByRole('group', { name: /Your rating of/ }).getByRole('button', { pressed: true });

test('a new player is told how bottles land in their Cellar', async ({ page }) => {
  await newPlayer(page);
  await page.goto('/cellar');
  await expect(page.getByRole('heading', { name: 'Cellar', level: 1 })).toBeVisible();
  await expect(page.getByText('No bottles yet')).toBeVisible();
  await page.getByRole('button', { name: 'Scan a Bottle' }).click();
  // A scan from the Cellar is to look the bottle up: it ends in Add to Cellar (researchScan.spec.js)
  await expect(page).toHaveURL(/\/scan\?for=cellar$/);
});

test('a played bottle shows its game, the notes found, and a rating and note that persist', async ({ page }) => {
  await newPlayer(page);
  await playSolo(page, PENFOLDS.id, 'vanilla');
  await page.goto('/cellar');

  const penfolds = card(page, PENFOLDS);
  await expect(penfolds.getByText(/^Played .+ · Solo session$/)).toBeVisible();
  await expect(penfolds.getByText('2 pts')).toBeVisible();
  await expect(penfolds.getByRole('list', { name: 'Notes your table found' })).toHaveText('vanilla');
  await expect(page.getByText('Bottles you\'ve scanned & played · 1 bottle')).toBeVisible();

  // Rate it 4, and it's still 4 after a reload
  await penfolds.getByRole('button', { name: 'Rate 4 out of 5' }).click();
  await expect(pressedGlasses(penfolds)).toHaveCount(4);
  await page.reload();
  await expect(pressedGlasses(card(page, PENFOLDS))).toHaveCount(4);

  // Tapping 4 again clears it
  await card(page, PENFOLDS).getByRole('button', { name: 'Clear your rating of 4 out of 5' }).click();
  await expect(pressedGlasses(card(page, PENFOLDS))).toHaveCount(0);
  await page.reload();
  await expect(pressedGlasses(card(page, PENFOLDS))).toHaveCount(0);

  // Write a note, and it's kept
  await card(page, PENFOLDS).getByRole('button', { name: `Add your note on ${PENFOLDS.name}` }).click();
  await card(page, PENFOLDS).getByLabel(`Your note on ${PENFOLDS.name}`).fill('Dark plum, cassis and cedar. Decant it.');
  await card(page, PENFOLDS).getByRole('button', { name: 'Save note' }).click();
  await expect(card(page, PENFOLDS).getByText('“Dark plum, cassis and cedar. Decant it.”')).toBeVisible();
  await page.reload();
  await expect(card(page, PENFOLDS).getByText('“Dark plum, cassis and cedar. Decant it.”')).toBeVisible();

  // Change it, then clear it: an empty note is no note
  await card(page, PENFOLDS).getByRole('button', { name: `Edit your note on ${PENFOLDS.name}` }).click();
  await card(page, PENFOLDS).getByLabel(`Your note on ${PENFOLDS.name}`).fill('Better with lamb.');
  await card(page, PENFOLDS).getByRole('button', { name: 'Save note' }).click();
  await expect(card(page, PENFOLDS).getByText('“Better with lamb.”')).toBeVisible();
  await card(page, PENFOLDS).getByRole('button', { name: `Edit your note on ${PENFOLDS.name}` }).click();
  await card(page, PENFOLDS).getByLabel(`Your note on ${PENFOLDS.name}`).fill('');
  await card(page, PENFOLDS).getByRole('button', { name: 'Save note' }).click();
  await page.reload();
  await expect(card(page, PENFOLDS).getByRole('button', { name: `Add your note on ${PENFOLDS.name}` })).toBeVisible();
  await expect(card(page, PENFOLDS).getByText('Better with lamb.')).toHaveCount(0);
});

test('a rating the server refuses goes back, and the player is told', async ({ page }) => {
  await newPlayer(page);
  await playSolo(page, PENFOLDS.id, 'vanilla');
  await page.goto('/cellar');
  await page.route('**/api/cellar/*', (route) => route.fulfill({ status: 500, json: { error: 'down' } }));

  await card(page, PENFOLDS).getByRole('button', { name: 'Rate 5 out of 5' }).click();

  await expect(page.getByRole('alert').filter({ hasText: "Couldn't save that" })).toBeVisible();
  await expect(pressedGlasses(card(page, PENFOLDS))).toHaveCount(0);
});

test('the chips and the search narrow the Cellar, and say when nothing matches', async ({ page }) => {
  await newPlayer(page);
  await playSolo(page, PENFOLDS.id, 'vanilla');
  await playSolo(page, CLOUDY_BAY.id, 'passionfruit');
  await api(page, 'PUT', `/cellar/${PENFOLDS.id}`, { rating: 5 });
  await page.goto('/cellar');

  const chips = page.getByRole('group', { name: 'Show' });
  await expect(chips.getByRole('button')).toHaveText(['All (2)', '4+ Rated (1)', 'Reds (1)', 'Whites (1)']);

  await chips.getByRole('button', { name: 'Reds (1)' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(card(page, PENFOLDS)).toBeVisible();

  await chips.getByRole('button', { name: 'Whites (1)' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(card(page, CLOUDY_BAY)).toBeVisible();

  await chips.getByRole('button', { name: '4+ Rated (1)' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(card(page, PENFOLDS)).toBeVisible();

  // The search looks through the table's notes, and works with the chip
  await chips.getByRole('button', { name: 'All (2)' }).click();
  const search = page.getByRole('searchbox', { name: 'Search your Cellar' });
  await search.fill('passionfruit');
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(card(page, CLOUDY_BAY)).toBeVisible();
  await search.fill('shiraz');
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(card(page, PENFOLDS)).toBeVisible();

  await search.fill('riesling');
  await expect(page.getByText('Nothing in your Cellar matches')).toBeVisible();
  await page.getByRole('button', { name: 'Show everything' }).click();
  await expect(page.getByRole('article')).toHaveCount(2);
  await expect(search).toHaveValue('');
});

test('Buy opens the featured seller and records the click; a bottle without one offers Find a Stockist', async ({ page }) => {
  await newPlayer(page);
  await playSolo(page, PENFOLDS.id, 'vanilla');
  await playSolo(page, CLOUDY_BAY.id, 'passionfruit');

  // The seed has no retailer links: the real Cellar, with a featured seller for the Penfolds
  const featuredLink = { id: 'link-1', partner: 'Top Bidder Cellars', url: 'https://retailer.example/penfolds-389', price: 98, currency: 'AUD' };
  await page.route('**/api/cellar', async (route) => {
    const json = await (await route.fetch()).json();
    json.bottles = json.bottles.map((b) => (b.bottleId === PENFOLDS.id ? { ...b, featuredLink } : b));
    await route.fulfill({ json });
  });
  const clicks = [];
  await page.route('**/api/commerce/affiliate/click', (route) => {
    clicks.push(route.request().postDataJSON());
    route.fulfill({ json: { url: featuredLink.url } });
  });
  await page.context().route('https://retailer.example/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Retailer</h1>' }));
  await page.goto('/cellar');

  const popup = page.waitForEvent('popup');
  await card(page, PENFOLDS).getByRole('button', { name: 'Buy · $98 from Top Bidder Cellars (opens in a new tab)' }).click();
  await (await popup).waitForURL(featuredLink.url);
  await expect.poll(() => clicks).toEqual([{ affiliateLinkId: 'link-1', source: 'cellar' }]);

  const stockist = card(page, CLOUDY_BAY).getByRole('link', { name: `Find a stockist of ${CLOUDY_BAY.name} (opens in a new tab)` });
  await expect(stockist).toHaveAttribute('href', /^https:\/\/www\.google\.com\/search\?q=buy%20Cloudy%20Bay%20Sauvignon%20Blanc/);
  await expect(stockist).toHaveAttribute('target', '_blank');
});

test('the bottom nav has the Cellar, and the old Buy address lands on it', async ({ page }) => {
  await newPlayer(page);
  await page.goto('/buy');
  await expect(page).toHaveURL(/\/cellar$/);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'Cellar' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('button', { name: 'Buy' })).toHaveCount(0);
});
