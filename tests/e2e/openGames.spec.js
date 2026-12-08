/**
 * Open games (miczagami/cincin_backend#78): a host lists a multi-device or remote game for their
 * club or for everyone, players find it in Find a Game and join it without its code, and a club's
 * members are told when one opens for their club.
 */
import { test, expect } from '@playwright/test';
import { signIn, api, pickBottle, BOTTLE, BOTTLE_ID } from './helpers';

/** A new club of the host's, with a season running, joined by player3 (Pro, so free to join another club). */
async function clubWithMember(browser, host) {
  const club = await api(host, 'POST', '/clubs', { name: `Open Games Club ${Date.now()}`, seasonType: 'ROLLING' });
  const member = await signIn(browser, 'player3@test.com');
  await api(member, 'POST', '/clubs/join', { inviteCode: club.inviteCode });
  return { club, member };
}

/** A remote game of the seeded Penfolds bottle the host opens, listed as `visibility`. */
function openGame(host, visibility, extra = {}) {
  return api(host, 'POST', '/games', {
    bottleId: BOTTLE_ID, multiplayerType: 'REMOTE', mode: 'PARALLEL', maxRounds: 3, roundTimerSecs: 60, visibility, ...extra,
  });
}

/** The game cards Find a Game lists. */
const cards = (page) => page.getByRole('list').getByRole('listitem');

test("a game set up for the host's club is created listed for it", async ({ browser }) => {
  const host = await signIn(browser, 'host@test.com');
  const { club } = await clubWithMember(browser, host);
  await pickBottle(host);

  await host.getByRole('button', { name: /^Remote/ }).click();
  await host.getByRole('button', { name: club.name }).click();
  await host.getByRole('radio', { name: /My club/ }).click();
  const created = host.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/games');
  await host.getByRole('button', { name: /create game/i }).click();

  expect((await created).postDataJSON()).toMatchObject({ multiplayerType: 'REMOTE', cellarClubId: club.id, visibility: 'CLUB' });
  await expect(host).toHaveURL(/\/game\/lobby\//);
});

test('who can find a game is offered only for one played on own devices, and My club only with a club', async ({ browser }) => {
  const host = await signIn(browser, 'host@test.com');
  await pickBottle(host);
  const choice = host.getByRole('radiogroup', { name: 'Who Can Find This Game' });

  // Pass-the-phone, the default: everyone plays on the host's phone, so no one finds it
  await expect(choice).toHaveCount(0);

  await host.getByRole('button', { name: /^Multi-Device/ }).click();
  await expect(choice.getByRole('radio', { name: /Private/ })).toHaveAttribute('aria-checked', 'true');
  await expect(choice.getByRole('radio', { name: /My club/ })).toHaveAttribute('aria-disabled', 'true');

  await choice.getByRole('radio', { name: /Public/ }).click();
  const created = host.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/games');
  await host.getByRole('button', { name: /create game/i }).click();
  expect((await created).postDataJSON()).toMatchObject({ multiplayerType: 'MULTI_DEVICE', visibility: 'PUBLIC' });
});

test("a club member finds the club's open game and joins it without its code", async ({ browser }) => {
  const host = await signIn(browser, 'host@test.com');
  const { club, member } = await clubWithMember(browser, host);
  const game = await openGame(host, 'CLUB', { cellarClubId: club.id });

  // From the club's screen, its open games
  await member.goto(`/clubs/${club.id}`);
  await member.getByRole('button', { name: 'Open Games' }).click();
  await expect(member).toHaveURL((url) => url.pathname === '/game/open' && url.searchParams.get('club') === club.id);
  await expect(cards(member)).toHaveCount(1);
  const card = cards(member).first();
  await expect(card).toContainText(BOTTLE);
  await expect(card).toContainText(club.name);
  await expect(card).toContainText('1 player');

  await card.getByRole('button', { name: /^Join/ }).click();

  await expect(member).toHaveURL((url) => url.pathname === `/game/lobby/${game.id}`);
});

test("a game a player has joined is listed with the way back to its lobby", async ({ browser }) => {
  const host = await signIn(browser, 'host@test.com');
  const { club, member } = await clubWithMember(browser, host);
  const game = await openGame(host, 'CLUB', { cellarClubId: club.id });
  await api(member, 'POST', '/games/join', { gameCode: game.gameCode });

  await member.goto(`/game/open?club=${club.id}`);

  const card = cards(member).first();
  await expect(card).toContainText('2 players');
  await card.getByRole('button', { name: /^Back to lobby/ }).click();
  await expect(member).toHaveURL((url) => url.pathname === `/game/lobby/${game.id}`);
});

test("a club's members are told its game is open, and the notice opens the game to join", async ({ browser }) => {
  const host = await signIn(browser, 'host@test.com');
  const { club, member } = await clubWithMember(browser, host);
  const game = await openGame(host, 'CLUB', { cellarClubId: club.id });

  await member.goto('/notifications');
  // Sent once the game is created, without holding up its creation
  await expect(async () => {
    await member.reload();
    await expect(member.getByText(`New game in ${club.name}`)).toBeVisible({ timeout: 1000 });
  }).toPass();
  await member.getByText(`New game in ${club.name}`).click();

  await expect(member).toHaveURL((url) => url.pathname === '/game/join' && url.searchParams.get('code') === game.gameCode);
  await member.getByRole('button', { name: 'Join Game' }).click();
  await expect(member).toHaveURL((url) => url.pathname === `/game/lobby/${game.id}`);
});

test('anyone finds a public game by searching for it, from Home', async ({ browser }) => {
  const host = await signIn(browser, 'host@test.com');
  const game = await openGame(host, 'PUBLIC');
  // Not in the host's clubs
  const player = await signIn(browser, 'player4@test.com');

  await player.goto('/');
  await player.getByRole('link', { name: /Find a Game/ }).click();
  await expect(player).toHaveURL((url) => url.pathname === '/game/open' && !url.search);
  await player.getByRole('searchbox', { name: 'Search open games' }).fill('penfolds');
  await expect(player).toHaveURL(/q=penfolds/);

  const card = cards(player).first(); // the newest
  await expect(card).toContainText(BOTTLE);
  await expect(card).toContainText('Public');
  await card.getByRole('button', { name: /^Join/ }).click();
  await expect(player).toHaveURL((url) => url.pathname === `/game/lobby/${game.id}`);
});

test("a drink filter leaves out games of other drinks, and clearing the filters brings them back", async ({ browser }) => {
  const host = await signIn(browser, 'host@test.com');
  await openGame(host, 'PUBLIC');
  const player = await signIn(browser, 'player4@test.com');

  await player.goto('/game/open?q=penfolds');
  await expect(cards(player).first()).toContainText(BOTTLE);

  await player.getByRole('group', { name: 'Drink' }).getByRole('button', { name: 'Beer' }).click();
  await expect(player.getByText('No open games match')).toBeVisible();
  await expect(cards(player)).toHaveCount(0);

  await player.getByRole('button', { name: 'Clear filters' }).click();
  await expect(player).toHaveURL((url) => url.pathname === '/game/open' && !url.search);
  await expect(cards(player).first()).toBeVisible();
});

test("a club's game is not listed for a player outside the club", async ({ browser }) => {
  const host = await signIn(browser, 'host@test.com');
  const { club } = await clubWithMember(browser, host);
  await openGame(host, 'CLUB', { cellarClubId: club.id });
  const outsider = await signIn(browser, 'player4@test.com');

  await outsider.goto(`/game/open?q=${encodeURIComponent(club.name)}`);

  await expect(outsider.getByText('No open games match')).toBeVisible();
});

test('a game that started since the list loaded says so, and leaves the list', async ({ browser }) => {
  const host = await signIn(browser, 'host@test.com');
  const { club, member } = await clubWithMember(browser, host);
  const game = await openGame(host, 'CLUB', { cellarClubId: club.id });
  await member.goto(`/game/open?club=${club.id}`);
  await expect(cards(member)).toHaveCount(1);

  // Closed from the server before the member taps it: its lobby is gone
  await member.route('**/api/games/join', (route) => route.fulfill({ status: 400, json: { error: 'This game has already started.' } }));
  await member.route('**/api/games/open?*', (route) => route.fulfill({ json: { games: [], total: 0, limit: 20, offset: 0 } }));
  await cards(member).first().getByRole('button', { name: /^Join/ }).click();

  await expect(member.getByRole('alert').filter({ hasText: 'This game has already started.' })).toBeVisible();
  await expect(member.getByText('No open games match')).toBeVisible();
  await expect(member).not.toHaveURL((url) => url.pathname === `/game/lobby/${game.id}`);
});

test('the list says when it could not be loaded, and loads again on Try again', async ({ browser }) => {
  const player = await signIn(browser, 'player4@test.com');
  let fail = true;
  await player.route('**/api/games/open?*', (route) => (fail ? route.fulfill({ status: 500, json: { error: 'down' } }) : route.continue()));

  await player.goto('/game/open');
  await expect(player.getByText("Couldn't load open games")).toBeVisible();

  fail = false;
  await player.getByRole('button', { name: 'Try again' }).click();
  await expect(player.getByText("Couldn't load open games")).toHaveCount(0);
});
