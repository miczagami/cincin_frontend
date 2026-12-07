/**
 * The game history page behind Recent Games' "See all" (#80): every game Recent Games would list,
 * a page of GET /games/history at a time.
 */
import { test, expect } from '@playwright/test';
import { signIn, api, BOTTLE_ID } from './helpers';

/** The page's list of games. */
const gameList = (page) => page.getByRole('list', { name: 'Game History' });
const loadMore = (page) => page.getByRole('button', { name: 'Load more' });

/** A pass-the-phone game the signed-in player plays to its end; its ID. */
async function playGame(page) {
  const game = await api(page, 'POST', '/games', { bottleId: BOTTLE_ID, multiplayerType: 'PASS_THE_PHONE', guestPlayerNames: ['Guesty'] });
  await api(page, 'POST', `/games/${game.id}/start`);
  await api(page, 'POST', `/games/${game.id}/end`);
  return game.id;
}

/**
 * GET /games/history passes through, with the games in `names` (game ID → bottle name) renamed: the
 * player has many earlier games of the same bottle, so only a renamed game can show its name.
 */
function renameInHistory(page, names) {
  return page.route('**/api/games/history*', async (route) => {
    const response = await route.fetch();
    const history = await response.json();
    await route.fulfill({
      response,
      json: history.map((g) => (names[g.gameId] ? { ...g, bottle: { ...g.bottle, name: names[g.gameId] } } : g)),
    });
  });
}

test('a Pro player pages past the first page of their history, and focus moves to the first game loaded', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // One more than a page: the first game played this run is the newest on the second page
  const played = [];
  for (let i = 0; i < 21; i++) played.push(await playGame(page));
  await renameInHistory(page, { [played[0]]: 'First of this run', [played[20]]: 'Last of this run' });
  await page.goto('/game/history');

  await expect(gameList(page).getByRole('listitem')).toHaveCount(20);
  await expect(gameList(page).getByRole('listitem').first()).toContainText('Last of this run');
  await expect(page.getByText('First of this run')).toHaveCount(0);

  await loadMore(page).click();

  const first = gameList(page).getByRole('link', { name: /First of this run/ });
  await expect(first).toBeFocused();
  await expect(gameList(page).getByRole('listitem').nth(20)).toContainText('First of this run');
});

/** One game as GET /games/history sends it (cincin_backend gameService.getGameHistory). */
const PLAYED = {
  gameId: 'g-1',
  bottle: { id: 'b-1', name: 'Coastal Shiraz', vintage: 2021, category: 'RED_WINE', imageUrl: null },
  yourScore: 12,
  yourRank: 1,
  totalPlayers: 2,
  topScore: 12,
  status: 'COMPLETED',
  mode: 'PASS_THE_PHONE',
  playedAt: '2026-03-14T10:00:00.000Z',
};

/**
 * The page of `games` that GET /games/history at `url` answers, as the server does
 * (miczagami/cincin_backend#56): those in the statuses asked, after the game whose cursor is `before`.
 */
function historyPage(url, games) {
  const params = new URL(url).searchParams;
  const statuses = params.getAll('status');
  const kept = games.filter((g) => !statuses.length || statuses.includes(g.status)).map((g) => ({ cursor: `cursor-${g.gameId}`, ...g }));
  const before = params.get('before');
  const from = before ? kept.findIndex((g) => g.cursor === before) + 1 : 0;
  return kept.slice(from, from + Number(params.get('limit')));
}

/** GET /games/history pages `games` as the server does. */
function serveHistory(page, games) {
  return page.route('**/api/games/history*', (route) => route.fulfill({ json: historyPage(route.request().url(), games) }));
}

test('once the last page is loaded, the list says so and offers no more', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const games = Array.from({ length: 25 }, (_, i) => ({ ...PLAYED, gameId: `g-${i}`, bottle: { ...PLAYED.bottle, name: `Bottle ${i}` } }));
  await serveHistory(page, games);
  await page.goto('/game/history');

  await expect(gameList(page).getByRole('listitem')).toHaveCount(20);
  await expect(page.getByText("That's all your games.")).toHaveCount(0);
  await loadMore(page).click();

  await expect(gameList(page).getByRole('listitem')).toHaveCount(25);
  await expect(gameList(page).getByRole('link', { name: /Bottle 20/ })).toBeFocused();
  await expect(page.getByText("That's all your games.")).toBeVisible();
  await expect(loadMore(page)).toHaveCount(0);
});

// History also holds games in the lobby, in play or cancelled, which Recent Games never lists: the
// page asks only for the others
test('the history lists the games Recent Games would, with no "Load more" when one page holds them all', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const games = [
    { ...PLAYED, gameId: 'g-lobby', status: 'LOBBY', bottle: { ...PLAYED.bottle, name: 'Still in the lobby' } },
    { ...PLAYED, gameId: 'g-live', status: 'IN_PROGRESS', bottle: { ...PLAYED.bottle, name: 'Still being played' } },
    { ...PLAYED, gameId: 'g-cancelled', status: 'CANCELLED', bottle: { ...PLAYED.bottle, name: 'Called off' } },
    { ...PLAYED, gameId: 'g-done', bottle: { ...PLAYED.bottle, name: 'Played out' } },
  ];
  await serveHistory(page, games);
  await page.goto('/game/history');

  await expect(gameList(page).getByRole('listitem')).toHaveText([/Played out/]);
  await expect(page.getByText("That's all your games.")).toBeVisible();
  await expect(loadMore(page)).toHaveCount(0);
});

test('a Pro player with no finished games yet is told so', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await serveHistory(page, [{ ...PLAYED, status: 'LOBBY' }]);
  await page.goto('/game/history');

  await expect(page.getByText('No games yet')).toBeVisible();
  await expect(gameList(page)).toHaveCount(0);
  await expect(loadMore(page)).toHaveCount(0);
});

test('when a page fails to load, the games already listed stay and "Load more" tries again', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const games = Array.from({ length: 21 }, (_, i) => ({ ...PLAYED, gameId: `g-${i}`, bottle: { ...PLAYED.bottle, name: `Bottle ${i}` } }));
  let failNext = false;
  await page.route('**/api/games/history*', (route) => {
    const url = route.request().url();
    if (new URL(url).searchParams.has('before') && failNext) {
      failNext = false;
      return route.fulfill({ status: 500, json: { error: 'boom' } });
    }
    return route.fulfill({ json: historyPage(url, games) });
  });
  await page.goto('/game/history');
  await expect(gameList(page).getByRole('listitem')).toHaveCount(20);

  failNext = true;
  await loadMore(page).click();
  await expect(page.getByRole('alert').filter({ hasText: "Your games couldn't be loaded" })).toBeVisible();
  await expect(gameList(page).getByRole('listitem')).toHaveCount(20);

  await loadMore(page).click();
  await expect(gameList(page).getByRole('link', { name: /Bottle 20/ })).toBeFocused();
  await expect(page.getByRole('alert').filter({ hasText: "Your games couldn't be loaded" })).toHaveCount(0);
});

test('when the first page fails to load, the page says so and "Try again" loads it', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // Fail the history page's own first request. Home's Recent Games asks for the same history and
  // can still be loading after sign-in, so a request made from Home must not take the failure (#99).
  let failFirst = true;
  await page.route('**/api/games/history*', (route) => {
    if (failFirst && new URL(page.url()).pathname === '/game/history') {
      failFirst = false;
      return route.fulfill({ status: 500, json: { error: 'boom' } });
    }
    return route.fulfill({ json: [PLAYED] });
  });
  await page.goto('/game/history');

  await expect(page.getByRole('alert').filter({ hasText: "Your games couldn't be loaded" })).toBeVisible();
  await expect(gameList(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Try again' }).click();

  await expect(gameList(page).getByRole('listitem')).toHaveText([/Coastal Shiraz/]);
  await expect(page.getByRole('alert').filter({ hasText: "Your games couldn't be loaded" })).toHaveCount(0);
});

// The rest of the history holds only games Recent Games doesn't list: "Load more" finds none to add
test('when "Load more" finds no more games to list, focus moves to the note that the list has ended', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const games = [
    ...Array.from({ length: 20 }, (_, i) => ({ ...PLAYED, gameId: `g-${i}`, bottle: { ...PLAYED.bottle, name: `Bottle ${i}` } })),
    { ...PLAYED, gameId: 'g-lobby', status: 'LOBBY' },
    { ...PLAYED, gameId: 'g-cancelled', status: 'CANCELLED' },
  ];
  await serveHistory(page, games);
  await page.goto('/game/history');
  await expect(gameList(page).getByRole('listitem')).toHaveCount(20);

  await loadMore(page).click();

  await expect(page.getByText("That's all your games.")).toBeFocused();
  await expect(gameList(page).getByRole('listitem')).toHaveCount(20);
});

/** The API reports the game expired, in its state and its results (as expiredGame.spec.js does). */
async function reportExpired(page, gameId) {
  await page.route(new RegExp(`/api/games/${gameId}/(state|results)$`), async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, game: { ...body.game, status: 'EXPIRED', endReason: null } } });
  });
}

// A game the server expired (miczagami/cincin_backend#36) is listed as Recent Games lists it
test('an expired game is listed as expired, and opens to its results, which say it expired', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const game = await api(page, 'POST', '/games', { bottleId: BOTTLE_ID, multiplayerType: 'PASS_THE_PHONE', guestPlayerNames: ['Guesty'] });
  await api(page, 'POST', `/games/${game.id}/start`);
  // The server still has the game in play. To answer as it would once it expired the game, the
  // history asked for is fetched with games in play too, and only this one of those is kept, as expired
  await page.route('**/api/games/history*', async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.has('status')) url.searchParams.append('status', 'IN_PROGRESS');
    const response = await route.fetch({ url: url.toString() });
    const history = await response.json();
    await route.fulfill({
      response,
      json: history
        .filter((g) => g.gameId === game.id || g.status !== 'IN_PROGRESS')
        .map((g) => (g.gameId === game.id ? { ...g, status: 'EXPIRED', bottle: { ...g.bottle, name: 'Left idle' } } : g)),
    });
  });
  await reportExpired(page, game.id);
  await page.goto('/game/history');

  const expired = gameList(page).getByRole('link', { name: /Left idle/ });
  await expect(expired).toHaveAccessibleName(/Expired/);
  // It ended without results, so it shows no score (its date, e.g. "Dec 10", may hold digits)
  await expect(expired.getByText(/^[+-]?\d+$/)).toHaveCount(0);
  await expired.click();

  await expect(page).toHaveURL(new RegExp(`/game/results/${game.id}$`));
  await expect(page.getByRole('status').filter({ hasText: 'This game expired' })).toBeVisible();
});

// History is Pro-only (the server answers 403): the player is sent to upgrade as from the app's
// other Pro features (Palate Profile, clubs), to /subscription
test('a free player is told game history is a Pro feature, and offered the upgrade', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  const history = page.waitForResponse('**/api/games/history*');
  await page.goto('/game/history');

  expect((await history).status()).toBe(403);
  await expect(page.getByText('Game history is a Pro feature')).toBeVisible();
  await expect(gameList(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Load more|Try again/ })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.getByRole('button', { name: 'Upgrade to Pro' }).click();
  await expect(page).toHaveURL(/\/subscription$/);
});
