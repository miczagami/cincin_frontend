/**
 * Solo games (#97): a player plays a bottle on their own, as training. A solo game is a
 * pass-the-phone game with only its host, no guests and no club, which the server plays in
 * COMPETITIVE mode (miczagami/cincin_backend#77). Played offline, see offlinePlay.spec.js.
 */
import { test, expect } from '@playwright/test';
import { signIn as signInAs, pickBottle } from './helpers';

/** These games are guessed by typing (the flavour wheel, the default, has its own spec). */
const signIn = (browser, email) => signInAs(browser, email, { guessBy: 'type' });

/** Pick Solo on game setup and create the game, returning what was sent to create it. */
async function createSolo(page) {
  await page.getByRole('button', { name: /^Solo/ }).click();
  const created = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/games');
  await page.getByRole('button', { name: /create game/i }).click();
  return (await created).postDataJSON();
}

/** Guess `note` on the guessing screen, see its result (`outcome`), and go on to the next round. */
async function guess(page, note, outcome, score) {
  await page.getByPlaceholder('Type a tasting note...').fill(note);
  await page.getByRole('button', { name: /submit guess/i }).click();
  await expect(page.getByText(outcome, { exact: true })).toBeVisible();
  await expect(page.getByText(`Your score: ${score}`)).toBeVisible();
  // Alone, the player has no rank
  await expect(page.getByText('Scoreboard')).toHaveCount(0);
  await page.getByRole('button', { name: 'Next Round' }).click();
}

test('a Free player picks Solo, starts without adding anyone, and lands straight in play, with no lobby', async ({ browser }) => {
  // A member of the seeded club, so the club picker would show for any other game
  const page = await signIn(browser, 'player2@test.com');
  await pickBottle(page);
  await expect(page.getByText('Tag to Cellar Club')).toBeVisible();

  await page.getByRole('button', { name: /^Solo/ }).click();

  await expect(page.getByRole('button', { name: /^Solo/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByPlaceholder('Add player name')).toHaveCount(0);
  await expect(page.getByText('Tag to Cellar Club')).toHaveCount(0);
  await expect(page.getByText('Scoreboard Visibility')).toHaveCount(0);
  await expect(page.getByText('Opt-Out Timing')).toHaveCount(0);
  await expect(page.getByText('Round Timer')).toBeVisible();
  await expect(page.getByText('Rounds', { exact: true })).toBeVisible();

  const sent = await createSolo(page);

  expect(sent.multiplayerType).toBe('PASS_THE_PHONE');
  expect(sent).not.toHaveProperty('guestPlayerNames');
  expect(sent).not.toHaveProperty('cellarClubId');
  await expect(page).toHaveURL(/\/game\/play\//);
  await expect(page.getByPlaceholder('Type a tasting note...')).toBeVisible();
  await expect(page.getByText('Pass the phone to')).toHaveCount(0);
});

test('a solo game goes from guess to result to the next round, and a note found is a wrong guess (-1) when guessed again', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await pickBottle(page);
  await createSolo(page);
  await expect(page).toHaveURL(/\/game\/play\//);

  await guess(page, 'Rainier cherry', 'Correct!', 3); // a producer's specific note: 3

  // The notes found so far stay on screen
  await expect(page.getByText('Found (1)')).toBeVisible();
  await expect(page.getByText('Rainier cherry', { exact: true })).toBeVisible();
  await expect(page.getByText('Pass the phone to')).toHaveCount(0);
  await expect(page.getByText('Round 2')).toBeVisible();
  await guess(page, 'Rainier cherry', 'Wrong', 2);
  await expect(page.getByText('Pass the phone to')).toHaveCount(0);
  // No one else to opt out for: the player ends the game
  await expect(page.getByRole('button', { name: /opt out/i })).toHaveCount(0);
});

test('a solo game ended shows how many notes were found and which were missed, with no leaderboard or club tagging', async ({ browser }) => {
  const page = await signIn(browser, 'player2@test.com');
  await pickBottle(page);
  await createSolo(page);
  await guess(page, 'Rainier cherry', 'Correct!', 3);
  await guess(page, 'vanilla', 'Correct!', 5); // a critic's specific note: 2

  await page.getByRole('button', { name: /^end game$/i }).click();
  await page.getByRole('dialog', { name: 'End Game?' }).getByRole('button', { name: /^end game$/i }).click();

  await expect(page).toHaveURL(/\/game\/results\//);
  // The seeded Penfolds has 8 notes
  await expect(page.getByRole('heading', { name: 'You found 2 of 8 notes' })).toBeVisible();
  await expect(page.getByText('5 points')).toBeVisible();
  const missed = page.getByRole('list', { name: 'Notes you missed' }).getByRole('listitem');
  await expect(missed).toHaveCount(6);
  await expect(missed).toContainText(['French oak', 'dark chocolate', 'tobacco', 'blackberry', 'cedar', 'plum']);
  await expect(page.getByRole('button', { name: 'Leaderboard' })).toHaveCount(0);
  await expect(page.getByText('🏆')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tasting Notes' })).toBeVisible();
  await expect(page.getByText('Tag this game to a club')).toHaveCount(0);
});

test('Pass the Phone still needs another player, and a game with guests still goes to the lobby', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await pickBottle(page);
  await page.getByRole('button', { name: /^Solo/ }).click();
  await page.getByRole('button', { name: /^Pass the Phone/ }).click();

  await expect(page.getByRole('button', { name: /create game/i })).toBeDisabled();
  await expect(page.getByText('Add at least 1 other player')).toBeVisible();

  await page.getByPlaceholder('Add player name').fill('Sam');
  await page.getByRole('button', { name: 'Add' }).click();
  await page.getByRole('button', { name: /create game/i }).click();
  await expect(page).toHaveURL(/\/game\/lobby\//);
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
  mode: 'PARALLEL',
  playedAt: '2026-03-14T10:00:00.000Z',
};

test('a solo game shows as Solo in the game history, and a game with others does not', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.route('**/api/games/history*', (route) => route.fulfill({
    json: [
      { ...PLAYED, gameId: 'g-solo', totalPlayers: 1, mode: 'COMPETITIVE', bottle: { ...PLAYED.bottle, name: 'Practised alone' } },
      { ...PLAYED, gameId: 'g-table', bottle: { ...PLAYED.bottle, name: 'Played with friends' } },
    ],
  }));
  await page.goto('/game/history');

  const games = page.getByRole('list', { name: 'Game History' });
  await expect(games.getByRole('link', { name: /Practised alone/ })).toContainText('Solo');
  await expect(games.getByRole('link', { name: /Played with friends/ })).not.toContainText('Solo');
});
