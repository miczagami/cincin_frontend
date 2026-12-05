/**
 * Home shows only what the API sends: no hard-coded brands or offers (ABAC copy audit, #39).
 */
import { test, expect } from '@playwright/test';
import { signIn, api, BOTTLE, BOTTLE_ID } from './helpers';

const discover = (page) => page.getByRole('region', { name: 'Discover' });
const recentGames = (page) => page.getByRole('region', { name: 'Recent Games' });

test('with nothing in the discovery feed, Discover shows a neutral empty state', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.goto('/');

  await expect(discover(page).getByText('Nothing to discover right now. Check back soon.')).toBeVisible();
  await expect(discover(page).getByText('Sponsored')).toHaveCount(0);
});

/** An organic discovery item as GET /commerce/feed sends it. */
const organic = (title, fields = {}) => ({
  id: `org-${title}`, type: 'trending', isSponsored: false, title, subtitle: null, imageUrl: null, bottle: null, linkUrl: null, data: null,
  ...fields,
});

/** A sponsored tasting as GET /commerce/feed sends it (cincin_backend commerceService). */
const SPONSORED = {
  id: 'sp-1',
  type: 'sponsored',
  isSponsored: true,
  title: 'Taste the Coastal Shiraz',
  subtitle: 'Can you pick the pepper and plum?',
  imageUrl: null,
  bottle: { id: 'b-1', name: 'Coastal Shiraz', producer: 'Example Estate', imageUrl: null, category: 'RED_WINE' },
  // A row written before sponsor copy review (cincin_backend#15) could carry this badge: Home never shows it
  badgeText: 'Double Points',
  bonusPoints: 10,
  brandName: 'Example Estate',
};

test('sponsored tastings come from the API, labelled Sponsored, with no double-points wording', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.route('**/api/commerce/feed*', (route) => route.fulfill({ json: { items: [SPONSORED], total: 1 } }));
  await page.goto('/');

  await expect(discover(page).getByText('Taste the Coastal Shiraz')).toBeVisible();
  await expect(discover(page).getByText('Can you pick the pepper and plum?')).toBeVisible();
  await expect(discover(page).getByText('Sponsored', { exact: true })).toBeVisible();
  await expect(discover(page).getByText(/double|points/i)).toHaveCount(0);
  await expect(discover(page).getByText('Nothing to discover right now. Check back soon.')).toHaveCount(0);
});

test('while the feed is loading, Discover does not claim there is nothing to discover', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  let requested;
  const feedRequested = new Promise((resolve) => { requested = resolve; });
  await page.route('**/api/commerce/feed*', async (route) => {
    requested();
    await held;
    await route.fulfill({ json: { items: [SPONSORED], total: 1 } });
  });
  await page.goto('/');
  await feedRequested;

  await expect(page.getByRole('heading', { name: 'Discover' })).toBeVisible();
  await expect(discover(page).getByText('Nothing to discover right now. Check back soon.')).toHaveCount(0);
  release();
  await expect(discover(page).getByText('Taste the Coastal Shiraz')).toBeVisible();
});

test('when the feed request fails, Discover falls back to the empty state', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.route('**/api/commerce/feed*', (route) => route.fulfill({ status: 500, json: { error: 'boom' } }));
  await page.goto('/');

  await expect(discover(page).getByText('Nothing to discover right now. Check back soon.')).toBeVisible();
});

test('Discover previews at most two feed items', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  const items = ['First', 'Second', 'Third'].map((title) => organic(title));
  await page.route('**/api/commerce/feed*', (route) => route.fulfill({ json: { items, total: 3 } }));
  await page.goto('/');

  await expect(discover(page).getByText('Second', { exact: true })).toBeVisible();
  await expect(discover(page).getByText('First', { exact: true })).toBeVisible();
  await expect(discover(page).getByText('Third', { exact: true })).toHaveCount(0);
});

test('Recent Games lists the games a Pro player has played, from their history', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const game = await api(page, 'POST', '/games', { bottleId: BOTTLE_ID, multiplayerType: 'PASS_THE_PHONE', guestPlayerNames: ['Guesty'] });
  await api(page, 'POST', `/games/${game.id}/start`);
  await api(page, 'POST', `/games/${game.id}/end`);
  // The player has many earlier Penfolds games, so pass the real history through but rename
  // this run's game: only that row can then show the name
  await page.route('**/api/games/history*', async (route) => {
    const response = await route.fetch();
    const history = await response.json();
    await route.fulfill({
      response,
      json: history.map((g) => (g.gameId === game.id ? { ...g, bottle: { ...g.bottle, name: `This run's ${BOTTLE}` } } : g)),
    });
  });
  await page.goto('/');

  const newest = recentGames(page).getByRole('listitem').first();
  await expect(newest).toContainText(`This run's ${BOTTLE}`);
  // It ended with no guesses
  await expect(newest.getByText('0', { exact: true })).toBeVisible();
});

test("Recent Games' 'See all' opens the full game history", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const game = await api(page, 'POST', '/games', { bottleId: BOTTLE_ID, multiplayerType: 'PASS_THE_PHONE', guestPlayerNames: ['Guesty'] });
  await api(page, 'POST', `/games/${game.id}/start`);
  await api(page, 'POST', `/games/${game.id}/end`);
  await page.goto('/');

  await recentGames(page).getByRole('link', { name: /See all/ }).click();

  await expect(page).toHaveURL(/\/game\/history$/);
  await expect(page.getByRole('heading', { name: 'Game History' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Game History' }).getByRole('listitem').first()).toBeVisible();
});

test('a free player, whose game history is Pro-only, sees no Recent Games section and no error', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const history = page.waitForResponse('**/api/games/history*');
  await page.goto('/');

  expect((await history).status()).toBe(403);
  await expect(discover(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recent Games' })).toHaveCount(0);
  expect(errors).toEqual([]);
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

test('each recent game shows the player\'s score and the day it was played', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.route('**/api/games/history*', (route) => route.fulfill({ json: [PLAYED] }));
  await page.goto('/');

  const card = recentGames(page).getByRole('listitem').filter({ hasText: 'Coastal Shiraz' });
  await expect(card.getByText('+12')).toBeVisible();
  await expect(card.getByText(/Mar 14|14 Mar/)).toBeVisible();
});

test('a Pro player with no games yet sees no Recent Games section', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.route('**/api/games/history*', (route) => route.fulfill({ json: [] }));
  await page.goto('/');

  await expect(discover(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recent Games' })).toHaveCount(0);
});

test('a game the player scored nothing in shows 0, not +0', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.route('**/api/games/history*', (route) => route.fulfill({ json: [{ ...PLAYED, yourScore: 0 }] }));
  await page.goto('/');

  const card = recentGames(page).getByRole('listitem').filter({ hasText: 'Coastal Shiraz' });
  await expect(card.getByText('0', { exact: true })).toBeVisible();
});

test('Recent Games lists at most the three latest games', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const played = ['One', 'Two', 'Three', 'Four'].map((name, i) => ({ ...PLAYED, gameId: `g-${i}`, bottle: { ...PLAYED.bottle, name } }));
  await page.route('**/api/games/history*', (route) => route.fulfill({ json: played }));
  await page.goto('/');

  await expect(recentGames(page).getByRole('listitem')).toHaveCount(3);
  await expect(recentGames(page).getByText('Four')).toHaveCount(0);
});

test('a sponsored tasting shows on Home even when organic items come first in the feed', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  // The backend puts a sponsored tasting at every 4th place and then cuts the list to `limit`
  const organicItems = ['Trending One', 'Trending Two', 'Trending Three', 'Trending Four'].map((title) => organic(title));
  const feedRequest = page.waitForRequest('**/api/commerce/feed*');
  await page.route('**/api/commerce/feed*', (route) => route.fulfill({
    json: { items: [...organicItems, SPONSORED], total: 5 },
  }));
  await page.goto('/');

  // Asking for fewer than 5 would cut the sponsored slot off a feed with 4 organic items
  const limit = new URL((await feedRequest).url()).searchParams.get('limit');
  expect(limit === null || Number(limit) >= 5).toBe(true);
  await expect(discover(page).getByText('Taste the Coastal Shiraz')).toBeVisible();
});

test('organic discovery items show on Home without a Sponsored label', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  const trending = organic('Trending this week', { subtitle: 'What players are tasting' });
  await page.route('**/api/commerce/feed*', (route) => route.fulfill({ json: { items: [trending], total: 1 } }));
  await page.goto('/');

  await expect(discover(page).getByText('Trending this week')).toBeVisible();
  await expect(discover(page).getByText('Sponsored', { exact: true })).toHaveCount(0);
});

// A game the server expired (miczagami/cincin_backend#36) is listed too, marked as expired; a
// cancelled one never was a game
test('Recent Games lists finished and expired games, never one in the lobby, being played or cancelled', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const games = [
    { ...PLAYED, gameId: 'g-lobby', status: 'LOBBY', yourScore: 0, bottle: { ...PLAYED.bottle, name: 'Still in the lobby' } },
    { ...PLAYED, gameId: 'g-live', status: 'IN_PROGRESS', yourScore: 0, bottle: { ...PLAYED.bottle, name: 'Still being played' } },
    { ...PLAYED, gameId: 'g-expired', status: 'EXPIRED', yourScore: 0, bottle: { ...PLAYED.bottle, name: 'Left idle' } },
    { ...PLAYED, gameId: 'g-cancelled', status: 'CANCELLED', yourScore: 0, bottle: { ...PLAYED.bottle, name: 'Called off' } },
    ...['One', 'Two', 'Three'].map((name, i) => ({ ...PLAYED, gameId: `g-${i}`, bottle: { ...PLAYED.bottle, name } })),
  ];
  await page.route('**/api/games/history*', (route) => route.fulfill({ json: games }));
  const historyRequest = page.waitForRequest('**/api/games/history*');
  await page.goto('/');

  // Asking for only 3 would leave gaps whenever unfinished games are among the latest
  expect(Number(new URL((await historyRequest).url()).searchParams.get('limit'))).toBeGreaterThan(3);
  await expect(recentGames(page).getByRole('listitem')).toHaveText([/Left idle/, /One/, /Two/]);
  // Marked as expired, with no score: it ended without results
  const expired = recentGames(page).getByRole('link', { name: /Left idle/ });
  await expect(expired).toHaveAccessibleName(/Expired/);
  await expect(expired).not.toContainText('0');
  await expect(recentGames(page).getByRole('link', { name: /One/ })).not.toHaveAccessibleName(/Expired/);
  await expect(recentGames(page).getByText(/Still in the lobby|Still being played|Called off/)).toHaveCount(0);
});

test('a recent game opens to its results', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.route('**/api/games/history*', (route) => route.fulfill({ json: [PLAYED] }));
  await page.goto('/');

  await recentGames(page).getByRole('link', { name: /Coastal Shiraz/ }).click();

  await expect(page).toHaveURL(/\/game\/results\/g-1$/);
});

test('Discover previews at most one sponsored tasting, then organic items', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  const items = [organic('Trending One'), { ...SPONSORED, id: 'sp-a', title: 'Ad A' }, { ...SPONSORED, id: 'sp-b', title: 'Ad B' }, organic('Trending Two')];
  await page.route('**/api/commerce/feed*', (route) => route.fulfill({ json: { items, total: 4 } }));
  await page.goto('/');

  await expect(discover(page).getByText('Ad A', { exact: true })).toBeVisible();
  await expect(discover(page).getByText('Trending One', { exact: true })).toBeVisible();
  // The sponsored tasting leads the preview, though the feed lists an organic item first
  await expect(discover(page).getByText(/^(Ad A|Trending One)$/).first()).toHaveText('Ad A');
  await expect(discover(page).getByText('Ad B', { exact: true })).toHaveCount(0);
  await expect(discover(page).getByText('Sponsored', { exact: true })).toHaveCount(1);
});

test('with only sponsored tastings in the feed, Discover still previews just one', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  const items = ['Ad A', 'Ad B'].map((title, i) => ({ ...SPONSORED, id: `sp-${i}`, title }));
  await page.route('**/api/commerce/feed*', (route) => route.fulfill({ json: { items, total: 2 } }));
  await page.goto('/');

  await expect(discover(page).getByText('Ad A', { exact: true })).toBeVisible();
  await expect(discover(page).getByText('Ad B', { exact: true })).toHaveCount(0);
});

test('a Free player with extra scans sees them beside the month\'s free scans', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  // Extra scans an admin granted (cincin_backend users.bonusScans), added to the real profile
  await page.route('**/api/users/me', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    const profile = await response.json();
    await route.fulfill({ response, json: { ...profile, subscriptionTier: 'FREE', bonusScans: 4 } });
  });
  await page.goto('/');

  await expect(page.getByText(/free scans remaining \+ 4 extra/)).toBeVisible();
});

const myClub = (page) => page.getByRole('region', { name: 'My Cellar Club' });

/** One club as GET /api/clubs lists it (cincin_backend cellarClubService.listUserClubs). */
const listedClub = (name, fields = {}) => ({
  id: 'club-1', clubId: 'club-1', name, inviteCode: 'ABC123', role: 'MEMBER', adminName: 'Host',
  memberCount: 2, hasActiveSeason: true, myRank: null, rankedPlayers: 0, joinedAt: '2026-11-01T00:00:00.000Z', archivedAt: null,
  currentSeason: { id: `season-${name}`, name: 'Season 1', endDate: new Date(Date.now() + 25.5 * 86400000).toISOString() },
  ...fields,
});

test("My Cellar Club shows the player's own club and its season, and opens it", async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.route('**/api/clubs', (route) => route.fulfill({ json: [listedClub('Ashbury Drink champs')] }));
  await page.goto('/');

  await expect(myClub(page).getByText('Ashbury Drink champs')).toBeVisible();
  await expect(myClub(page).getByText('Season 1 · 26 days left')).toBeVisible();
  await expect(page.getByText('Friday Night Vino')).toHaveCount(0);
  // Not ranked until they have an approved game in the season
  await expect(myClub(page).getByText(/^\d+(st|nd|rd|th)$/)).toHaveCount(0);

  await myClub(page).getByRole('link', { name: /Ashbury Drink champs/ }).click();
  await expect(page).toHaveURL(/\/clubs\/club-1$/);
});

test('My Cellar Club shows where the player stands among the players ranked this season', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.route('**/api/clubs', (route) => route.fulfill({ json: [listedClub('Ashbury Drink champs', { memberCount: 8, myRank: 2, rankedPlayers: 6 })] }));
  await page.goto('/');

  await expect(myClub(page).getByText('2nd', { exact: true })).toBeVisible();
  await expect(myClub(page).getByText('of 6', { exact: true })).toBeVisible();
});

test('a club with no season under way shows its members, and no days left', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.route('**/api/clubs', (route) => route.fulfill({ json: [listedClub('Quiet Club', { currentSeason: null, hasActiveSeason: false, memberCount: 3 })] }));
  await page.goto('/');

  await expect(myClub(page).getByText('Quiet Club')).toBeVisible();
  await expect(myClub(page).getByText('3 members')).toBeVisible();
  await expect(myClub(page).getByText(/days? left/)).toHaveCount(0);
});

test('a player in no Cellar Club is invited to start or join one', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.route('**/api/clubs', (route) => route.fulfill({ json: [] }));
  await page.goto('/');

  await myClub(page).getByRole('link', { name: /Start a Cellar Club/ }).click();
  await expect(page).toHaveURL(/\/clubs$/);
});

test("when the player's clubs can't be read, Home shows no club rather than a made-up one", async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.route('**/api/clubs', (route) => route.fulfill({ status: 500, json: { error: 'boom' } }));
  await page.goto('/');

  await expect(discover(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'My Cellar Club' })).toHaveCount(0);
});

test("Discover's Browse opens the discovery feed", async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await page.goto('/');

  await discover(page).getByRole('link', { name: /Browse/ }).click();
  await expect(page).toHaveURL(/\/discover$/);
});
