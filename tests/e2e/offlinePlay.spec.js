/**
 * A pass-the-phone game played with no connection (#68): game setup saves the bottle on the device
 * while online, the host plays the game on the device, and it syncs to the server once the device is
 * back online (POST /api/games/offline-sync, miczagami/cincin_backend#32).
 */
import { test, expect } from '@playwright/test';
import {
  rememberGuessBy, signIn as signInAs, fillLogin, pickBottle, api, toast, currentUserId, expireAccessToken, offlineGames, keepOfflineGames,
  BOTTLE, BOTTLE_ID, OFFLINE_DB_VERSION,
} from './helpers';

/** These games are guessed by typing (the flavour wheel, the default, has its own spec). */
const signIn = (browser, email) => signInAs(browser, email, { guessBy: 'type' });

/** Wait until game setup has saved the bottle `id`, with its tasting notes (sealed, #76), for offline play. */
async function savedForOffline(page, id) {
  await expect.poll(() => page.evaluate((id) => new Promise((resolve) => {
    const open = indexedDB.open('cincin-offline');
    open.onerror = () => resolve(0);
    open.onsuccess = () => {
      // Closed once read: an open connection would hold up the app deleting the database (#84)
      const db = open.result;
      const done = (n) => { db.close(); resolve(n); };
      if (!db.objectStoreNames.contains('bottles')) return done(0);
      const get = db.transaction('bottles').objectStore('bottles').get(id);
      get.onsuccess = () => done(get.result?.sealedNotes ? 1 : 0);
      get.onerror = () => done(0);
    };
  }), id)).toBeGreaterThan(0);
}

/** Set up a pass-the-phone game of the seeded bottle (unless `bottlePicked` already) with `guests`, online, then lose the connection and create it. */
async function createWithNoConnection(page, guests, { bottlePicked = false } = {}) {
  if (!bottlePicked) await pickBottle(page);
  await savedForOffline(page, BOTTLE_ID);
  for (const name of guests) {
    await page.getByPlaceholder('Add player name').fill(name);
    await page.getByRole('button', { name: 'Add' }).click();
  }
  await page.context().setOffline(true);
  await page.getByRole('button', { name: /create game/i }).click();
}

/** The player whose turn it is, handed the phone, guesses `note`. */
async function guess(page, player, note) {
  await expect(page.getByText('Pass the phone to')).toBeVisible();
  await expect(page.getByText(player, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /i'm ready/i }).click();
  await page.getByPlaceholder('Type a tasting note...').fill(note);
  await page.getByRole('button', { name: /submit guess/i }).click();
  await expect(page.getByText(/Correct!|Wrong/)).toBeVisible();
  await page.getByRole('button', { name: /next turn/i }).click();
}

/** The player whose turn it is, handed the phone, opts out. */
async function optOut(page, player) {
  await expect(page.getByText(player, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /i'm ready/i }).click();
  await page.getByRole('button', { name: /opt out \(lock score\)/i }).click();
  await page.getByRole('button', { name: /^opt out$/i }).click();
}

/** The host ends the game from their turn, and is told whether it was kept on the device. */
async function endGame(page) {
  await expect(page.getByText('Pass the phone to')).toBeVisible();
  await page.getByRole('button', { name: /i'm ready/i }).click();
  await page.getByRole('button', { name: /^end game$/i }).click();
  await page.getByRole('dialog', { name: 'End Game?' }).getByRole('button', { name: /^end game$/i }).click();
  await expect(page.getByRole('status')).toHaveText(/on this device|nothing to add/i);
}

test("a pass-the-phone game played offline, with guests and an opt-out, syncs once online into the host's history with each player's score", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await createWithNoConnection(page, ['Sam', 'Alex']);

  await guess(page, 'Test Host', 'Rainier cherry'); // a producer's specific note: 3
  await guess(page, 'Sam', 'vanilla'); // a critic's specific note: 2
  await optOut(page, 'Alex');
  await endGame(page);

  await expect(page.getByText(/saved on this device/i)).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveText([/Test Host\s*3/, /Sam\s*2/, /Alex\s*0/]);

  await page.context().setOffline(false);

  await expect(toast(page, 'now in your history')).toHaveCount(1);
  const [synced] = (await api(page, 'GET', '/games/history?limit=1'));
  expect(synced).toMatchObject({ status: 'COMPLETED', bottle: { id: BOTTLE_ID }, yourScore: 3, totalPlayers: 3 });
  const results = await api(page, 'GET', `/games/${synced.gameId}/results`);
  expect(results.leaderboard.map((p) => [p.displayName, p.totalScore])).toEqual([['Test Host', 3], ['Sam', 2], ['Alex', 0]]);

  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page).toHaveURL(/\/$/);
});

/** Wait until game setup has saved the flavour wheel for `drink` at `mode` for offline play. */
async function wheelSavedForOffline(page, drink, mode = 'CASUAL') {
  await expect.poll(() => page.evaluate((key) => new Promise((resolve) => {
    const open = indexedDB.open('cincin-offline');
    open.onerror = () => resolve(false);
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains('cached-data')) return resolve(false);
      const get = db.transaction('cached-data').objectStore('cached-data').get(key);
      get.onsuccess = () => resolve(Boolean(get.result));
      get.onerror = () => resolve(false);
    };
  }), `wheel:${drink}:${mode}`)).toBe(true);
}

// Priority 14: game setup saves the bottle's flavour wheel with it, so with no connection the
// wheel still draws, a pick is scored on the device by its node, and the game syncs with it
test('with no connection the flavour wheel still draws from the device, and a pick on it is scored and synced', async ({ browser }) => {
  const page = await signInAs(browser, 'host@test.com');
  await pickBottle(page);
  await savedForOffline(page, BOTTLE_ID);
  await wheelSavedForOffline(page, 'WINE');
  await page.getByRole('button', { name: /^Solo/ }).click();
  await page.context().setOffline(true);
  await page.getByRole('button', { name: /create game/i }).click();

  await expect(page.getByRole('group', { name: 'Wine flavour wheel' })).toBeVisible();
  // A critic's specific note: 2
  await page.locator('[aria-label="Oak, flavour group, 1 point"]').click();
  await page.locator('[aria-label="vanilla, Oak, 2 points"]').click();
  await expect(page.getByText('vanilla · 2 pts')).toBeVisible();
  await page.getByRole('button', { name: /submit guess/i }).click();
  await expect(page.getByText('Correct!', { exact: true })).toBeVisible();
  await expect(page.getByText('Your score: 2')).toBeVisible();
  await page.getByRole('button', { name: 'Next Round' }).click();
  await page.getByRole('button', { name: /^end game$/i }).click();
  await page.getByRole('dialog', { name: 'End Game?' }).getByRole('button', { name: /^end game$/i }).click();
  await expect(page.getByText(/saved on this device/i)).toBeVisible();

  await page.context().setOffline(false);
  await expect(toast(page, 'now in your history')).toHaveCount(1);
  const [synced] = (await api(page, 'GET', '/games/history?limit=1'));
  expect(synced).toMatchObject({ bottle: { id: BOTTLE_ID }, yourScore: 2 });
});

// A solo game (#97) is replayed by the server in COMPETITIVE mode: played so on the device, a note
// found is off the table, so guessed again it is a wrong guess (-1), and the game syncs with the
// score the player saw
test('a solo game played offline skips the pass of the phone, and syncs with the score the player saw', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await pickBottle(page);
  await savedForOffline(page, BOTTLE_ID);
  await page.getByRole('button', { name: /^Solo/ }).click();
  await page.context().setOffline(true);
  await page.getByRole('button', { name: /create game/i }).click();

  const soloGuess = async (note, outcome, score) => {
    await expect(page.getByText('Pass the phone to')).toHaveCount(0);
    await page.getByPlaceholder('Type a tasting note...').fill(note);
    await page.getByRole('button', { name: /submit guess/i }).click();
    await expect(page.getByText(outcome, { exact: true })).toBeVisible();
    await expect(page.getByText(`Your score: ${score}`)).toBeVisible();
    await expect(page.getByText('Scoreboard')).toHaveCount(0);
    await page.getByRole('button', { name: 'Next Round' }).click();
  };
  await soloGuess('Rainier cherry', 'Correct!', 3);
  await expect(page.getByText('Found (1)')).toBeVisible();
  await expect(page.getByText('Round 2 · Offline')).toBeVisible();
  await soloGuess('Rainier cherry', 'Wrong', 2);
  await expect(page.getByRole('button', { name: /opt out/i })).toHaveCount(0);
  await page.getByRole('button', { name: /^end game$/i }).click();
  await page.getByRole('dialog', { name: 'End Game?' }).getByRole('button', { name: /^end game$/i }).click();

  await expect(page.getByText(/saved on this device/i)).toBeVisible();
  await expect(page.getByText('You found 1 of 8 notes')).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveText([/Test Host\s*2/]);

  await page.context().setOffline(false);

  await expect(toast(page, 'now in your history')).toHaveCount(1);
  const [synced] = (await api(page, 'GET', '/games/history?limit=1'));
  expect(synced).toMatchObject({ status: 'COMPLETED', bottle: { id: BOTTLE_ID }, yourScore: 2, totalPlayers: 1, mode: 'COMPETITIVE' });
});

test('an offline game keeps the scoreboard hidden when the host set it so', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await pickBottle(page);
  await page.getByText('Scoreboard Visibility').locator('xpath=../..').getByRole('switch').click();
  await createWithNoConnection(page, ['Sam'], { bottlePicked: true });

  await page.getByRole('button', { name: /i'm ready/i }).click();
  await page.getByPlaceholder('Type a tasting note...').fill('Rainier cherry');
  await page.getByRole('button', { name: /submit guess/i }).click();

  await expect(page.getByText('Correct!')).toBeVisible();
  await expect(page.getByText('Scoreboard')).toHaveCount(0);
});

test('a game played offline that the server refuses is shown as not synced, and is not sent again', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const sent = [];
  await page.route('**/api/games/offline-sync', (route) => {
    const { localId } = route.request().postDataJSON();
    sent.push(localId);
    return localId === 'still-waiting'
      ? route.fulfill({ status: 500, json: { status: 'FAILED', error: 'The game could not be synced' } })
      : route.fulfill({ status: 422, json: { status: 'FAILED', error: 'Guest player not found' } });
  });
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'Rainier cherry');
  await guess(page, 'Sam', 'vanilla');
  await endGame(page);

  await page.context().setOffline(false);

  await expect(toast(page, "couldn't be added to your history")).toHaveCount(1);
  expect(sent).toHaveLength(1);
  const [refused] = sent;
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Not synced' }).getByText(BOTTLE)).toBeVisible();

  // Back online again, and the app opened afresh: each syncs the games still waiting. Another game
  // waits, failing each time it is sent: once it is sent, the sync has passed the refused game by.
  await keepOfflineGames(page, [{ localId: 'still-waiting', hostId: await currentUserId(page), bottleName: 'Another bottle' }]);
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  await expect.poll(() => sent).toEqual([refused, 'still-waiting']);
  await page.reload();
  await expect.poll(() => sent).toEqual([refused, 'still-waiting', 'still-waiting']);
  await expect(page.getByRole('region', { name: 'Not synced' }).getByText(BOTTLE)).toBeVisible();
});

test("with no connection, a game of a bottle that isn't saved on the device can't be played, and the host is told", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.route('**/api/bottles/*/cache', (route) => route.abort());
  await pickBottle(page);
  await page.getByPlaceholder('Add player name').fill('Sam');
  await page.getByRole('button', { name: 'Add' }).click();
  await page.context().setOffline(true);

  await page.getByRole('button', { name: /create game/i }).click();

  await expect(toast(page, "isn't saved on this device")).toHaveCount(1);
  await expect(page.getByText('Pass the phone to')).toHaveCount(0);
});

test('an offline game ends once every player has opted out, and is kept to sync', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await createWithNoConnection(page, ['Sam']);

  await optOut(page, 'Test Host');
  await optOut(page, 'Sam');

  await expect(page.getByText(/saved on this device/i)).toBeVisible();
  expect(await offlineGames(page)).toHaveLength(1);
});

test('an offline game the host ends before anyone took a turn is not kept', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await createWithNoConnection(page, ['Sam']);

  await endGame(page);

  await expect(page.getByText(/nothing to add to your history/i)).toBeVisible();
  expect(await offlineGames(page)).toEqual([]);
});

test('a game played offline whose sync failed is sent again once the device is back online', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  let syncs = 0;
  await page.route('**/api/games/offline-sync', (route) => {
    syncs += 1;
    return route.fulfill({ status: 500, json: { status: 'FAILED', error: 'The game could not be synced' } });
  });
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'Rainier cherry');
  await endGame(page);
  await page.context().setOffline(false);
  await expect.poll(() => syncs).toBe(1);

  await page.context().setOffline(true);
  await page.context().setOffline(false);

  await expect.poll(() => syncs).toBe(2);
});

// On a shared device, the server would make another player's game the signed-in player's
test("only the signed-in player's games played offline are sent, and only those refused are listed as not synced", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const sent = [];
  await page.route('**/api/games/offline-sync', (route) => {
    sent.push(route.request().postDataJSON().localId);
    return route.abort(); // no answer: the game waits for the next sync
  });
  const me = await currentUserId(page);
  await keepOfflineGames(page, [
    { localId: 'mine-waiting', hostId: me, bottleName: 'My waiting bottle' },
    { localId: 'mine-refused', hostId: me, bottleName: 'My refused bottle', refused: true },
    { localId: 'theirs-waiting', hostId: 'another-player', bottleName: 'Their waiting bottle' },
    { localId: 'theirs-refused', hostId: 'another-player', bottleName: 'Their refused bottle', refused: true },
  ]);

  await page.reload();

  const notSynced = page.getByRole('region', { name: 'Not synced' });
  await expect(notSynced.getByRole('listitem')).toHaveText([/My refused bottle/]);
  await expect.poll(() => sent).toEqual(['mine-waiting']);
});

test('a guest the host removes on game setup does not play the game', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await pickBottle(page);
  await savedForOffline(page, BOTTLE_ID);
  for (const name of ['Sam', 'Alex']) {
    await page.getByPlaceholder('Add player name').fill(name);
    await page.getByRole('button', { name: 'Add' }).click();
  }

  await page.getByText('Sam', { exact: true }).locator('..').getByRole('button', { name: '✕' }).click();

  await expect(page.getByText('Sam', { exact: true })).toHaveCount(0);
  await page.context().setOffline(true);
  await page.getByRole('button', { name: /create game/i }).click();
  await guess(page, 'Test Host', 'Rainier cherry');
  await expect(page.getByText('Alex', { exact: true })).toBeVisible();
});

// The server takes a guess of up to 200 characters: a longer one would get the whole game refused
test('a game played offline with a guess longer than the server takes still syncs', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'cherry '.repeat(40));
  await endGame(page);

  await page.context().setOffline(false);

  await expect(toast(page, 'now in your history')).toHaveCount(1);
});

test("an offline game the device couldn't save tells the host it won't be added to their history", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // The device takes the game, then the write fails as it is committed (the disk full, say)
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function failingPut(...args) {
      const request = put.apply(this, args);
      if (this.name === 'pending-games') this.transaction.abort();
      return request;
    };
  });
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'Rainier cherry');

  await endGame(page);

  await expect(page.getByText(/couldn't be saved on this device/i)).toBeVisible();
  await expect(page.getByText(/saved on this device\. /i)).toHaveCount(0);
});

// The device is online, but creating the game got no answer (the server can't be reached): the game
// is played on the device, and once it ends there is no coming back online to sync it
test('a game played on the device while it is online syncs as soon as it ends', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.route('**/api/games', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  await pickBottle(page);
  await savedForOffline(page, BOTTLE_ID);
  await page.getByPlaceholder('Add player name').fill('Sam');
  await page.getByRole('button', { name: 'Add' }).click();
  await page.getByRole('button', { name: /create game/i }).click();
  await guess(page, 'Test Host', 'Rainier cherry');

  await endGame(page);

  await expect(toast(page, 'now in your history')).toHaveCount(1);
});

// Home lists the games the server refused; one refused by a sync while Home is open is listed then
test('Home lists a game the server refuses as not synced once the sync ends', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  let answer;
  const answered = new Promise((resolve) => { answer = resolve; });
  await page.route('**/api/games/offline-sync', async (route) => {
    await answered;
    return route.fulfill({ status: 422, json: { status: 'FAILED', error: 'Guest player not found' } });
  });
  await keepOfflineGames(page, [{ localId: 'mine-waiting', hostId: await currentUserId(page), bottleName: 'My waiting bottle' }]);
  await page.reload();
  await expect(page.getByText('Welcome back')).toBeVisible(); // Home has looked for games not synced

  answer();

  await expect(toast(page, "couldn't be added to your history")).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Not synced' }).getByRole('listitem')).toHaveText([/My waiting bottle/]);
});

// A game the server refused never syncs, so the player can remove it from the device (#75); the
// list would otherwise only grow
test('a game listed as not synced can be dismissed, and is gone from the device for good', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const sent = [];
  await page.route('**/api/games/offline-sync', (route) => {
    sent.push(route.request().postDataJSON().localId);
    return route.abort(); // no answer: the game waits for the next sync
  });
  const me = await currentUserId(page);
  await keepOfflineGames(page, [
    { localId: 'first-refused', hostId: me, bottleName: 'First refused bottle', refused: true, createdAt: 2 },
    { localId: 'second-refused', hostId: me, bottleName: 'Second refused bottle', refused: true, createdAt: 1 },
    { localId: 'mine-waiting', hostId: me, bottleName: 'My waiting bottle' },
  ]);
  await page.reload();
  const notSynced = page.getByRole('region', { name: 'Not synced' });

  await notSynced.getByRole('button', { name: 'Dismiss First refused bottle' }).click();
  const confirm = page.getByRole('dialog', { name: 'Remove this game?' });
  await expect(confirm).toContainText("This game wasn't saved to your history. Remove it from this device?");
  await confirm.getByRole('button', { name: 'Remove' }).click();

  await expect(notSynced.getByRole('listitem')).toHaveText([/Second refused bottle/]);
  await notSynced.getByRole('button', { name: 'Dismiss Second refused bottle' }).click();
  await confirm.getByRole('button', { name: 'Remove' }).click();
  await expect(notSynced).toHaveCount(0);

  // The game waiting to sync is kept, and sent at each sync, the app opened afresh too
  await page.reload();
  await expect.poll(() => sent).toEqual(['mine-waiting', 'mine-waiting']);
  expect(await offlineGames(page)).toEqual([{ localId: 'mine-waiting', hostId: me, refused: false }]);
  await expect(notSynced).toHaveCount(0);
});

test('dismissing a game listed as not synced can be called off from the keyboard, and the game is kept', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const me = await currentUserId(page);
  await keepOfflineGames(page, [{ localId: 'mine-refused', hostId: me, bottleName: 'My refused bottle', refused: true }]);
  await page.reload();
  const dismiss = page.getByRole('region', { name: 'Not synced' }).getByRole('button', { name: 'Dismiss My refused bottle' });

  await dismiss.focus();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', { name: 'Remove this game?' });
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');

  await expect(confirm).toHaveCount(0);
  await expect(dismiss).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(confirm).toHaveCount(0);
  await expect(dismiss).toBeFocused();
  expect(await offlineGames(page)).toEqual([{ localId: 'mine-refused', hostId: me, refused: true }]);
});

// The Dismiss button that opened the confirmation is gone with its game, so focus is put where the
// player can carry on: the list, or once it is empty and gone, the top of Home
test("dismissing a game listed as not synced moves focus to the list's heading, and dismissing the last to Home's heading", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const me = await currentUserId(page);
  await keepOfflineGames(page, [
    { localId: 'first-refused', hostId: me, bottleName: 'First refused bottle', refused: true, createdAt: 2 },
    { localId: 'second-refused', hostId: me, bottleName: 'Second refused bottle', refused: true, createdAt: 1 },
  ]);
  await page.reload();
  const notSynced = page.getByRole('region', { name: 'Not synced' });
  const removeFromKeyboard = async (bottle) => {
    await notSynced.getByRole('button', { name: `Dismiss ${bottle}` }).focus();
    await page.keyboard.press('Enter');
    const confirm = page.getByRole('dialog', { name: 'Remove this game?' });
    await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(confirm.getByRole('button', { name: 'Remove' })).toBeFocused();
    await page.keyboard.press('Enter');
  };

  await removeFromKeyboard('First refused bottle');
  await expect(notSynced.getByRole('listitem')).toHaveText([/Second refused bottle/]);
  await expect(page.getByRole('heading', { name: 'Not synced' })).toBeFocused();

  await removeFromKeyboard('Second refused bottle');
  await expect(notSynced).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

test("a game listed as not synced that the device couldn't remove stays listed, and the player is told", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // The device takes the removal, then fails it as it is committed
  await page.addInitScript(() => {
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function failingDelete(...args) {
      const request = remove.apply(this, args);
      if (this.name === 'pending-games') this.transaction.abort();
      return request;
    };
  });
  const me = await currentUserId(page);
  await keepOfflineGames(page, [{ localId: 'mine-refused', hostId: me, bottleName: 'My refused bottle', refused: true }]);
  await page.reload();
  const notSynced = page.getByRole('region', { name: 'Not synced' });

  await notSynced.getByRole('button', { name: 'Dismiss My refused bottle' }).click();
  await page.getByRole('dialog', { name: 'Remove this game?' }).getByRole('button', { name: 'Remove' }).click();

  await expect(toast(page, "couldn't be removed from this device")).toHaveCount(1);
  await expect(notSynced.getByRole('listitem')).toHaveText([/My refused bottle/]);
});

// ── A game in progress kept on the device (#74) ──

/** The offer, once the app opens, to carry on the offline game the signed-in player left in progress. */
const inProgress = (page) => page.getByRole('region', { name: 'Offline game in progress' });

/** The offline game the signed-in player has in progress on this device, as the app reads it, or null. */
function gameInProgressOf(page) {
  return page.evaluate(async () => {
    const [{ default: useAuthStore }, { getGameInProgress }] = await Promise.all([
      import('/src/context/authStore.js'), import('/src/utils/offlineGame.js'),
    ]);
    return getGameInProgress(useAuthStore.getState().user.id);
  });
}

/**
 * Wait until the device has kept the game in progress at `player`'s turn, as the app would resume it.
 * Kept as each turn ends, a turn the app is closed on within moments of its end may not be: the game
 * is then offered at the turn before.
 */
async function keptAtTurnOf(page, player) {
  await expect.poll(() => page.evaluate(async () => {
    const [{ default: useAuthStore }, { getGameInProgress, noteKeyFor }, { resumeOfflineGame }] = await Promise.all([
      import('/src/context/authStore.js'), import('/src/utils/offlineGame.js'), import('/src/utils/offlinePlay.js'),
    ]);
    const host = useAuthStore.getState().user.id;
    const kept = await getGameInProgress(host);
    return kept && (await resumeOfflineGame(kept, await noteKeyFor(host))).currentPlayer.name;
  })).toBe(player);
}

test('an offline game reloaded mid-game is offered to resume, carries on where it was, and syncs once ended with each player\'s score', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  let syncs = 0;
  await page.route('**/api/games/offline-sync', (route) => { syncs += 1; return route.continue(); });
  await createWithNoConnection(page, ['Sam', 'Alex']);
  await guess(page, 'Test Host', 'Rainier cherry'); // a producer's specific note: 3
  await guess(page, 'Sam', 'vanilla'); // a critic's specific note: 2
  await optOut(page, 'Alex');
  await keptAtTurnOf(page, 'Test Host');

  await page.context().setOffline(false);
  await page.reload();
  await inProgress(page).getByRole('button', { name: 'Resume' }).click();

  await expect(page.getByText(/Round 2/)).toBeVisible();
  await guess(page, 'Test Host', 'vanilla'); // 2 more
  await endGame(page);
  await expect(page.getByRole('listitem')).toHaveText([/Test Host\s*5/, /Sam\s*2/, /Alex\s*0/]);
  await expect(toast(page, 'now in your history')).toHaveCount(1);
  const [synced] = (await api(page, 'GET', '/games/history?limit=1'));
  const results = await api(page, 'GET', `/games/${synced.gameId}/results`);
  expect(results.leaderboard.map((p) => [p.displayName, p.totalScore])).toEqual([['Test Host', 5], ['Sam', 2], ['Alex', 0]]);
  expect(syncs).toBe(1);
  expect(await gameInProgressOf(page)).toBeNull();
});

test('a resumed offline game keeps the scoreboard hidden when the host set it so', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await pickBottle(page);
  await page.getByText('Scoreboard Visibility').locator('xpath=../..').getByRole('switch').click();
  await createWithNoConnection(page, ['Sam'], { bottlePicked: true });
  await guess(page, 'Test Host', 'Rainier cherry');
  await page.context().setOffline(false);
  await page.reload();
  await inProgress(page).getByRole('button', { name: 'Resume' }).click();

  await page.getByRole('button', { name: /i'm ready/i }).click();
  await page.getByPlaceholder('Type a tasting note...').fill('vanilla');
  await page.getByRole('button', { name: /submit guess/i }).click();

  await expect(page.getByText('Correct!')).toBeVisible();
  await expect(page.getByText('Scoreboard')).toHaveCount(0);
});

/** The app is closed, and opened again online: the session lives with the tab, so `email` signs in afresh. */
async function reopenApp(page, email) {
  const context = page.context();
  await page.close();
  await context.setOffline(false);
  const reopened = await context.newPage();
  await reopened.goto('/auth/login');
  await fillLogin(reopened, email);
  // Home's greeting: the login form, which stays up while the server answers, says 'Welcome back.'
  await expect(reopened.getByText('Welcome back,')).toBeVisible();
  return reopened;
}

test("an offline game whose app closed on a guess's result is offered on Home once reopened, and carries on with the next player's turn", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await createWithNoConnection(page, ['Sam']);
  await page.getByRole('button', { name: /i'm ready/i }).click();
  await page.getByPlaceholder('Type a tasting note...').fill('Rainier cherry');
  await page.getByRole('button', { name: /submit guess/i }).click();
  await expect(page.getByText('Correct!')).toBeVisible();
  await keptAtTurnOf(page, 'Sam');

  const reopened = await reopenApp(page, 'host@test.com');
  await inProgress(reopened).getByRole('button', { name: 'Resume' }).click();

  await expect(reopened.getByText('Pass the phone to')).toBeVisible();
  await expect(reopened.getByText('Sam', { exact: true })).toBeVisible();
  await expect(reopened.getByText(/Round 1/)).toBeVisible();

  // Reloaded again, the game is offered again, as it was the first time
  await reopened.reload();
  await expect(inProgress(reopened).getByRole('button', { name: 'Resume' })).toBeVisible();
});

test('discarding an offline game in progress asks first, and a discarded game is no longer offered and never syncs', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  let syncs = 0;
  await page.context().route('**/api/games/offline-sync', (route) => { syncs += 1; return route.continue(); });
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'Rainier cherry');
  const reopened = await reopenApp(page, 'host@test.com');
  const confirm = reopened.getByRole('dialog', { name: 'Discard this game?' });

  await inProgress(reopened).getByRole('button', { name: 'Discard' }).click();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toHaveCount(0);
  await inProgress(reopened).getByRole('button', { name: 'Discard' }).click();
  await confirm.getByRole('button', { name: 'Discard' }).click();

  await expect(inProgress(reopened)).toHaveCount(0);
  expect(await gameInProgressOf(reopened)).toBeNull();
  await reopened.reload();
  await expect(reopened.getByText('Welcome back')).toBeVisible();
  await expect(inProgress(reopened)).toHaveCount(0);
  expect(await offlineGames(reopened)).toEqual([]); // nothing is left to sync
  expect(syncs).toBe(0);
});

// On a shared device, another player resuming the host's game would sync it as theirs
test('an offline game in progress is offered only to its host, not to another player signed in on the device', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'Rainier cherry');

  const other = await reopenApp(page, 'player2@test.com');

  expect(await gameInProgressOf(other)).toBeNull();
  await expect(inProgress(other)).toHaveCount(0);
  const host = await reopenApp(other, 'host@test.com');
  await expect(inProgress(host).getByRole('button', { name: 'Resume' })).toBeVisible();
});

test('an offline game the host ends before anyone took a turn is no longer offered to resume', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await createWithNoConnection(page, ['Sam']);

  await endGame(page);

  await expect(page.getByText(/nothing to add to your history/i)).toBeVisible();
  expect(await gameInProgressOf(page)).toBeNull();
});

test("an offline game the device can't keep in progress plays on, tells the host it can't be resumed until it can, and still syncs once ended", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // Each write of the game in progress fails as it is committed (the disk full, say), until room is made
  await page.addInitScript(() => {
    window.diskFull = true;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function failingPut(...args) {
      const request = put.apply(this, args);
      if (window.diskFull && this.name === 'games-in-progress') this.transaction.abort();
      return request;
    };
  });
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'Rainier cherry');
  const notKept = page.getByText(/can't be resumed/i);

  await expect(notKept).toBeVisible();
  await page.evaluate(() => { window.diskFull = false; });
  await page.getByRole('button', { name: /i'm ready/i }).click();
  await page.getByPlaceholder('Type a tasting note...').fill('vanilla');
  await page.getByRole('button', { name: /submit guess/i }).click();
  await expect(notKept).toHaveCount(0);
  await page.getByRole('button', { name: /next turn/i }).click();
  await endGame(page);
  await expect(page.getByText(/saved on this device\. /i)).toBeVisible();
  await page.context().setOffline(false);
  await expect(toast(page, 'now in your history')).toHaveCount(1);
});

// One game in progress at a time: another started in its place replaces it
test('starting another offline game while one is in progress asks to discard it first', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'Rainier cherry');
  await page.context().setOffline(false);
  await page.reload();
  await expect(inProgress(page)).toBeVisible();
  const replace = page.getByRole('dialog', { name: 'Discard your game in progress?' });

  await createWithNoConnection(page, ['Alex'], { bottlePicked: true });
  await replace.getByRole('button', { name: 'Cancel' }).click();
  await expect(replace).toHaveCount(0);
  await expect(inProgress(page)).toBeVisible();
  await page.getByRole('button', { name: /create game/i }).click();
  await replace.getByRole('button', { name: 'Discard and start' }).click();
  await expect(page.getByText('Pass the phone to')).toBeVisible();

  // Kept as it starts, the new game is the one offered, before anyone has taken a turn
  await page.context().setOffline(false);
  await page.reload();
  await inProgress(page).getByRole('button', { name: 'Resume' }).click();
  await guess(page, 'Test Host', 'vanilla');
  await expect(page.getByText('Alex', { exact: true })).toBeVisible();
  await expect(page.getByText(/Round 1/)).toBeVisible();
});

// ── The device's storage shared with other tabs of the app (#74) ──

// The next version of the app may upgrade the device's storage while this one is open in another tab
test('an open tab of the app gives way to a newer version of the app upgrading the device\'s storage', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  expect(await gameInProgressOf(page)).toBeNull(); // the app has the device's storage open

  const newer = await page.context().newPage();
  await newer.goto('/favicon.svg');
  const upgrade = await newer.evaluate((version) => new Promise((resolve) => {
    const open = indexedDB.open('cincin-offline', version);
    open.onsuccess = () => { open.result.close(); resolve('upgraded'); };
    open.onblocked = () => resolve('blocked');
    open.onerror = () => resolve('failed');
  }), OFFLINE_DB_VERSION + 1); // a newer version than this one

  expect(upgrade).toBe('upgraded');
});

// A tab still on the version before #74 holds the device's storage at that version, which this one
// can't upgrade until that tab is closed
test('while a tab of an older version of the app holds the device\'s storage, offline play tells the host rather than hanging, and plays once that tab is closed', async ({ browser }) => {
  const context = await browser.newContext();
  await rememberGuessBy(context, 'type');
  const older = await context.newPage();
  await older.goto('/favicon.svg');
  await older.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('cincin-offline', 3);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('bottles', { keyPath: 'id' }).createIndex('lastUsed', 'lastUsed');
      open.result.createObjectStore('pending-games', { keyPath: 'localId' });
      open.result.createObjectStore('cached-data', { keyPath: 'key' });
    };
    open.onsuccess = () => { window.held = open.result; resolve(); };
    open.onerror = () => reject(open.error);
  }));
  const page = await context.newPage();
  await page.goto('/auth/login');
  await fillLogin(page, 'host@test.com');
  await expect(page.getByText('Welcome back,')).toBeVisible(); // Home's greeting, not the login form's
  // The older tab saved the bottle for offline play
  const answer = await api(page, 'GET', `/bottles/${BOTTLE_ID}/cache`);
  await older.evaluate((bottle) => new Promise((resolve, reject) => {
    const tx = window.held.transaction('bottles', 'readwrite');
    tx.objectStore('bottles').put(bottle);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }), { ...answer.bottle, noteRange: answer.noteRange, tastingNotes: answer.tastingNotes, lastUsed: Date.now(), cachedAt: Date.now() });
  await pickBottle(page);
  await page.getByPlaceholder('Add player name').fill('Sam');
  await page.getByRole('button', { name: 'Add' }).click();
  await page.context().setOffline(true);

  await page.getByRole('button', { name: /create game/i }).click();
  await expect(toast(page, "isn't saved on this device")).toHaveCount(1);
  await expect(page.getByText('Pass the phone to')).toHaveCount(0);

  await older.close();
  // What the older version saved, its notes in plain text, goes as this one upgrades the storage
  // (#76): game setup saves the bottle again, online
  await page.context().setOffline(false);
  await pickBottle(page);
  await createWithNoConnection(page, ['Sam'], { bottlePicked: true });
  await guess(page, 'Test Host', 'Rainier cherry');
  await keptAtTurnOf(page, 'Sam');
});

// ── Offered on game setup, a game in progress another tab has since moved on (#74) ──

/** In place of another tab of the app, carry on the signed-in player's game in progress to round `round`. */
function playOnElsewhere(page, round) {
  return page.evaluate(async (round) => {
    const [{ default: useAuthStore }, { getGameInProgress, keepGameInProgress }] = await Promise.all([
      import('/src/context/authStore.js'), import('/src/utils/offlineGame.js'),
    ]);
    const kept = await getGameInProgress(useAuthStore.getState().user.id);
    await keepGameInProgress({ ...kept, game: { ...kept.game, round } });
  }, round);
}

test('a game in progress offered on game setup that another tab has since carried on is not resumed as it was: the host is told, and offered it as it now stands', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'Rainier cherry');
  await keptAtTurnOf(page, 'Sam');
  await page.context().setOffline(false);
  await page.reload();
  await expect(inProgress(page)).toContainText('Round 1');

  await playOnElsewhere(page, 2);
  await inProgress(page).getByRole('button', { name: 'Resume' }).click();

  // Carried on, not ended: an ended game is gone, and gets its own message
  await expect(toast(page, "This game was carried on in another tab, so it wasn't resumed.")).toHaveCount(1);
  await expect(page.getByText('Pass the phone to')).toHaveCount(0);
  await expect(inProgress(page)).toContainText('Round 2');
});

// ── Offered, a game in progress another tab has since ended or discarded ──

/** In place of another tab of the app, end or discard the signed-in player's game in progress: it is gone. */
function goneElsewhere(page) {
  return page.evaluate(async () => {
    const [{ default: useAuthStore }, { discardGameInProgress }] = await Promise.all([
      import('/src/context/authStore.js'), import('/src/utils/offlineGame.js'),
    ]);
    await discardGameInProgress(useAuthStore.getState().user.id);
  });
}

/** Play an offline game to Sam's turn, kept in progress, and reload online on game setup, where it is offered. */
async function offeredOnGameSetup(page) {
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'Rainier cherry');
  await keptAtTurnOf(page, 'Sam');
  await page.context().setOffline(false);
  await page.reload();
  await expect(inProgress(page)).toBeVisible();
}

// Setting up a game of a bottle, the host stays to play it; on a game setup with no bottle there is
// nothing left to do, so they go Home
test('a game in progress offered while setting up a game of a bottle that is gone by the time the host resumes it is no longer offered, and the host is told and stays to set up their game', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await offeredOnGameSetup(page);

  await goneElsewhere(page);
  await inProgress(page).getByRole('button', { name: 'Resume' }).click();

  await expect(toast(page, 'no longer')).toHaveCount(1);
  await expect(inProgress(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/game\/setup$/);
  await expect(page.getByText(BOTTLE).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /create game/i })).toBeVisible();
});

test('a game in progress offered on a game setup with no bottle that is gone by the time the host resumes it sends the host Home in its place, told it is no longer there', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await offeredOnGameSetup(page);
  await page.goto('/');
  await page.goto('/game/setup');
  await expect(inProgress(page)).toBeVisible();

  await goneElsewhere(page);
  await inProgress(page).getByRole('button', { name: 'Resume' }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(toast(page, 'no longer')).toHaveCount(1);
  await expect(page.getByText('Welcome back')).toBeVisible();
  await expect(inProgress(page)).toHaveCount(0);
  // Home took the empty game setup's place, so Back does not return to it
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('Welcome back')).toBeVisible();
});

test('a game in progress offered on Home that is gone by the time the host resumes it is no longer offered, and the host is told', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await offeredOnGameSetup(page);
  await page.goto('/');
  await expect(inProgress(page)).toBeVisible();

  await goneElsewhere(page);
  await inProgress(page).getByRole('button', { name: 'Resume' }).click();

  await expect(toast(page, 'no longer')).toHaveCount(1);
  await expect(page).toHaveURL(/\/$/);
  await expect(inProgress(page)).toHaveCount(0);
  await expect(page.getByText('Welcome back')).toBeVisible();
});

test('a game in progress resumed from Home that is gone by the time game setup reads it sends the host back Home, told it is no longer there', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // Once window.readsLeft reads of the game in progress have found it, the next ones find it gone
  await page.addInitScript(() => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function goneGet(key) {
      if (this.name !== 'games-in-progress' || window.readsLeft === undefined) return get.call(this, key);
      if (window.readsLeft > 0) { window.readsLeft -= 1; return get.call(this, key); }
      return get.call(this, 'gone');
    };
  });
  await offeredOnGameSetup(page);
  await page.goto('/');
  await expect(inProgress(page)).toBeVisible();

  await page.evaluate(() => { window.readsLeft = 1; }); // Home's check before it goes to game setup
  await inProgress(page).getByRole('button', { name: 'Resume' }).click();

  await expect(toast(page, 'no longer')).toHaveCount(1);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('Welcome back')).toBeVisible();
  await expect(page.getByText('Pass the phone to')).toHaveCount(0);
});

// ── The device failing to read or forget a game in progress (#74) ──

test("an offline game in progress the device couldn't discard is still offered, and the host is told", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // The device takes the removal, then fails it as it is committed
  await page.addInitScript(() => {
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function failingDelete(...args) {
      const request = remove.apply(this, args);
      if (this.name === 'games-in-progress') this.transaction.abort();
      return request;
    };
  });
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'Rainier cherry');
  await keptAtTurnOf(page, 'Sam');
  await page.context().setOffline(false);
  await page.reload();

  await inProgress(page).getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('dialog', { name: 'Discard this game?' }).getByRole('button', { name: 'Discard' }).click();

  await expect(toast(page, "couldn't be discarded")).toHaveCount(1);
  await expect(inProgress(page).getByRole('button', { name: 'Resume' })).toBeVisible();
});

test("while the device can't read the game in progress, a new offline game isn't started over it, nor is it resumed, and the host is told", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // Each read of the game in progress fails while window.readFails is set
  await page.addInitScript(() => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function failingGet(...args) {
      const request = get.apply(this, args);
      if (window.readFails && this.name === 'games-in-progress') this.transaction.abort();
      return request;
    };
  });
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'Rainier cherry');
  await keptAtTurnOf(page, 'Sam');
  await page.context().setOffline(false);
  await page.reload();
  await expect(inProgress(page)).toBeVisible();
  await page.evaluate(() => { window.readFails = true; });

  await createWithNoConnection(page, ['Alex'], { bottlePicked: true });

  await expect(toast(page, "couldn't be read")).toHaveCount(1);
  await expect(page.getByRole('dialog', { name: 'Discard your game in progress?' })).toHaveCount(0);
  await expect(page.getByText('Pass the phone to')).toHaveCount(0);
  await expect(toast(page, "couldn't be read")).toHaveCount(0); // gone, to be told again
  await inProgress(page).getByRole('button', { name: 'Resume' }).click();
  await expect(toast(page, "couldn't be read")).toHaveCount(1);
  await expect(page.getByText('Pass the phone to')).toHaveCount(0);
  await page.evaluate(() => { window.readFails = false; });
  await page.context().setOffline(false);
  await page.reload();
  await inProgress(page).getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByText('Sam', { exact: true })).toBeVisible();
});

// ── Logging out deletes what the device kept for offline use (#84) ──

/** Everything the app keeps on the device for offline use, by store, or null once the database is gone. */
function offlineData(page) {
  return page.evaluate(async () => {
    if (!(await indexedDB.databases()).some((db) => db.name === 'cincin-offline')) return null;
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('cincin-offline');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const names = [...db.objectStoreNames];
        const kept = {};
        if (!names.length) { db.close(); resolve(kept); return; }
        const tx = db.transaction(names);
        for (const name of names) {
          const all = tx.objectStore(name).getAll();
          all.onsuccess = () => { kept[name] = all.result; };
        }
        tx.oncomplete = () => { db.close(); resolve(kept); };
        tx.onerror = () => reject(tx.error);
      };
    });
  });
}

/**
 * Open Settings from the bottom navigation, as a player does. Online: the dev server can't load a
 * screen's code with no connection (the installed app's worker keeps it, tests/pwa).
 */
async function settingsInApp(page) {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Profile' }).click();
  await page.getByText('Settings', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Log Out' })).toBeVisible();
}

test("logging out asks before discarding games played offline that haven't synced, and leaves the next player none of the last one's data", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const host = await currentUserId(page);
  // No sync gets an answer: the game keeps waiting
  await page.route('**/api/games/offline-sync', (route) => route.abort());
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'Rainier cherry');
  await endGame(page);
  await page.context().setOffline(false);
  await page.getByRole('button', { name: 'Done' }).click();
  await settingsInApp(page);
  const discard = page.getByRole('dialog', { name: 'Discard 1 unsynced game?' });

  // With no connection, nothing can sync
  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'Log Out' }).click();
  await expect(discard).toContainText("hasn't been added to your history");
  await discard.getByRole('button', { name: 'Cancel' }).click();

  await expect(discard).toHaveCount(0);
  await expect(page).toHaveURL(/\/settings$/);
  expect(await offlineGames(page)).toHaveLength(1);

  // Online, the sync fails: the player is asked all the same
  await page.context().setOffline(false);
  await page.getByRole('button', { name: 'Log Out' }).click();
  await discard.getByRole('button', { name: 'Log out anyway' }).click();

  await expect(page).toHaveURL(/\/auth$/);
  await expect.poll(() => offlineData(page)).toBeNull();

  await page.goto('/auth/login');
  await fillLogin(page, 'player2@test.com');
  await expect(page.getByText('Welcome back,')).toBeVisible();
  await page.context().setOffline(true);
  const kept = await offlineData(page);
  for (const store of ['bottles', 'pending-games', 'games-in-progress', 'note-keys']) expect(kept?.[store] ?? []).toEqual([]);
  expect(JSON.stringify(kept)).not.toMatch(new RegExp(`${host}|host@test\\.com|Test Host`));
});

test('logging out online syncs the games played offline first, into the host\'s history, without asking', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  // The sync as the device comes back online fails, so the game still waits as the host logs out
  const syncs = [];
  await page.route('**/api/games/offline-sync', async (route) => {
    if (!syncs.length) {
      syncs.push(500);
      return route.fulfill({ status: 500, json: { status: 'FAILED', error: 'The game could not be synced' } });
    }
    const response = await route.fetch();
    syncs.push(response.status());
    return route.fulfill({ response });
  });
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'Rainier cherry');
  await endGame(page);
  await page.context().setOffline(false);
  await expect.poll(() => syncs).toEqual([500]);
  await page.getByRole('button', { name: 'Done' }).click();
  await settingsInApp(page);

  await page.getByRole('button', { name: 'Log Out' }).click();

  await expect(page).toHaveURL(/\/auth$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(syncs).toEqual([500, 202]);
  await expect.poll(() => offlineData(page)).toBeNull();
  await page.goto('/auth/login');
  await fillLogin(page, 'host@test.com');
  await expect(page.getByText('Welcome back,')).toBeVisible();
  const [synced] = await api(page, 'GET', '/games/history?limit=1');
  expect(synced).toMatchObject({ status: 'COMPLETED', bottle: { id: BOTTLE_ID }, yourScore: 3 });
});

test('a game in progress counts as one logging out would discard', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'Rainier cherry');
  const reopened = await reopenApp(page, 'host@test.com');
  await settingsInApp(reopened);
  await reopened.context().setOffline(true);

  await reopened.getByRole('button', { name: 'Log Out' }).click();

  await expect(reopened.getByRole('dialog', { name: 'Discard 1 unsynced game?' })).toBeVisible();
});

test("a session the server won't renew deletes what the device kept for offline use", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await keepOfflineGames(page, [{ localId: 'waiting', hostId: await currentUserId(page), bottleName: 'A waiting bottle' }]);
  await page.route('**/api/auth/refresh', (route) => route.fulfill({ status: 401, json: { error: 'Invalid refresh token' } }));
  await page.route('**/api/games/offline-sync', (route) => route.abort());
  await expireAccessToken(page);

  await page.reload();

  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible();
  expect(await offlineData(page)).toBeNull();
});

// ── Tasting notes kept sealed on the device (#76) ──
// Anyone with the device (DevTools, a browser extension) could otherwise read every note of a bottle
// before playing it

/** A pattern matching the text of any of the seeded bottle's tasting notes, as the server has them. */
async function anyNoteOf(page) {
  const { tastingNotes } = await api(page, 'GET', `/bottles/${BOTTLE_ID}/cache`);
  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(tastingNotes.map((n) => escape(n.note)).join('|'), 'i');
}

test('game setup saves the bottle on the device with its name, and none of its tasting notes readable', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await pickBottle(page);
  await savedForOffline(page, BOTTLE_ID);

  const saved = (await offlineData(page)).bottles.find((b) => b.id === BOTTLE_ID);

  expect(saved.name).toContain(BOTTLE);
  expect(JSON.stringify(saved)).not.toMatch(await anyNoteOf(page));
});

test('an offline game in progress is kept on the device with none of its tasting notes readable', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const notes = await anyNoteOf(page);
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'banana'); // wrong: no note found, so none shown
  await keptAtTurnOf(page, 'Sam');

  const { 'games-in-progress': kept } = await offlineData(page);

  expect(kept).toHaveLength(1);
  expect(JSON.stringify(kept)).not.toMatch(notes);
});

test('a bottle an earlier version of the app saved with its notes in plain text is gone once this one opens the device\'s storage', async ({ browser }) => {
  const context = await browser.newContext();
  const older = await context.newPage();
  await older.goto('/favicon.svg');
  await older.evaluate((bottle) => new Promise((resolve, reject) => {
    const open = indexedDB.open('cincin-offline', 4);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('bottles', { keyPath: 'id' }).createIndex('lastUsed', 'lastUsed');
      open.result.createObjectStore('pending-games', { keyPath: 'localId' });
      open.result.createObjectStore('cached-data', { keyPath: 'key' });
      open.result.createObjectStore('games-in-progress', { keyPath: 'hostId' });
    };
    open.onsuccess = () => {
      const tx = open.result.transaction('bottles', 'readwrite');
      tx.objectStore('bottles').put(bottle);
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    open.onerror = () => reject(open.error);
  }), {
    id: 'saved-by-an-earlier-version', name: 'An earlier bottle', lastUsed: Date.now(), cachedAt: Date.now(),
    tastingNotes: [{ id: 'n-1', note: 'Rainier cherry', sourceTier: 'PRODUCER' }],
  });
  await older.close();
  const page = await context.newPage();
  await page.goto('/auth/login');
  await fillLogin(page, 'host@test.com');
  await expect(page.getByText('Welcome back,')).toBeVisible();

  expect(await gameInProgressOf(page)).toBeNull(); // the app has opened the device's storage

  expect((await offlineData(page)).bottles).toEqual([]);
});

/** In place of the signed-in player's key, keep one their notes weren't sealed with. */
function replaceKey(page) {
  return page.evaluate(async () => {
    const { default: useAuthStore } = await import('/src/context/authStore.js');
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('cincin-offline');
      open.onsuccess = () => {
        const tx = open.result.transaction('note-keys', 'readwrite');
        tx.objectStore('note-keys').put({ userId: useAuthStore.getState().user.id, key });
        tx.oncomplete = () => { open.result.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      open.onerror = () => reject(open.error);
    });
  });
}

// As after the player logged out in another tab while this one played on: trying again can't help,
// so the host is told to discard it
test("a game in progress whose notes don't open with its host's key is not resumed, and the host is told it can't be", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'Rainier cherry');
  await keptAtTurnOf(page, 'Sam');
  await replaceKey(page);
  await page.context().setOffline(false);
  await page.reload();

  await inProgress(page).getByRole('button', { name: 'Resume' }).click();

  await expect(toast(page, "can't be resumed on this device")).toHaveCount(1);
  await expect(page.getByText('Pass the phone to')).toHaveCount(0);
  await expect(inProgress(page).getByRole('button', { name: 'Discard' })).toBeVisible();
});

test("with no connection, a bottle saved on the device whose notes don't open is not played, and the host is told to set it up again online", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await pickBottle(page);
  await savedForOffline(page, BOTTLE_ID);
  await page.getByPlaceholder('Add player name').fill('Sam');
  await page.getByRole('button', { name: 'Add' }).click();
  await replaceKey(page);
  await page.context().setOffline(true);

  await page.getByRole('button', { name: /create game/i }).click();

  await expect(toast(page, "notes saved on this device can't be opened")).toHaveCount(1);
  await expect(page.getByText('Pass the phone to')).toHaveCount(0);
});

// An earlier version of the app kept a game in progress with its bottle's notes in plain text: the
// notes still to find would be readable for as long as it waits to be resumed
test('a game an earlier version of the app kept in progress, its notes in plain text, has none readable once the app opens again, and still resumes', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  const notes = await anyNoteOf(page);
  const { tastingNotes } = await api(page, 'GET', `/bottles/${BOTTLE_ID}/cache`);
  await createWithNoConnection(page, ['Sam']);
  await guess(page, 'Test Host', 'banana');
  await keptAtTurnOf(page, 'Sam');
  // As the earlier version kept it: the bottle's notes as they came, unsealed
  await page.evaluate((tastingNotes) => new Promise((resolve, reject) => {
    const open = indexedDB.open('cincin-offline');
    open.onsuccess = () => {
      const tx = open.result.transaction('games-in-progress', 'readwrite');
      const store = tx.objectStore('games-in-progress');
      const all = store.getAll();
      all.onsuccess = () => {
        for (const kept of all.result) {
          const { sealedNotes, ...bottle } = kept.game.bottle;
          store.put({ ...kept, game: { ...kept.game, bottle: { ...bottle, tastingNotes } } });
        }
      };
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    open.onerror = () => reject(open.error);
  }), tastingNotes);
  expect(JSON.stringify((await offlineData(page))['games-in-progress'])).toMatch(notes);

  await page.context().setOffline(false);
  await page.reload();
  await expect(inProgress(page)).toBeVisible();

  await expect.poll(async () => JSON.stringify((await offlineData(page))['games-in-progress'])).not.toMatch(notes);
  await inProgress(page).getByRole('button', { name: 'Resume' }).click();
  await guess(page, 'Sam', 'vanilla');
  await keptAtTurnOf(page, 'Test Host');
});

// Two tabs of the app may save a bottle at once for a player with no key yet: each must seal it with
// the key kept, or one tab's bottles wouldn't open with it
test("a player's key asked for twice at once is the same key", async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');

  const opened = await page.evaluate(async () => {
    const [{ noteKeyFor }, { sealNotes, openNotes }] = await Promise.all([
      import('/src/utils/offlineGame.js'), import('/src/utils/noteSeal.js'),
    ]);
    const [first, second] = await Promise.all([noteKeyFor('a-player-with-no-key'), noteKeyFor('a-player-with-no-key')]);
    const kept = await noteKeyFor('a-player-with-no-key');
    const opens = (key, other) => sealNotes(key, ['cherry']).then((sealed) => openNotes(other, sealed)).then(() => true, () => false);
    return [await opens(first, second), await opens(first, kept)];
  });

  expect(opened).toEqual([true, true]);
});
