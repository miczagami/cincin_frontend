/**
 * A pass-the-phone game played with no connection (#68): game setup saves the bottle on the device
 * while online, the host plays the game on the device, and it syncs to the server once the device is
 * back online (POST /api/games/offline-sync, miczagami/cincin_backend#32).
 */
import { test, expect } from '@playwright/test';
import { signIn, pickBottle, api, toast, currentUserId, BOTTLE, BOTTLE_ID } from './helpers';

/** Wait until game setup has saved the bottle `id`, with its tasting notes, for offline play. */
async function savedForOffline(page, id) {
  await expect.poll(() => page.evaluate((id) => new Promise((resolve) => {
    const open = indexedDB.open('cincin-offline');
    open.onerror = () => resolve(0);
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains('bottles')) return resolve(0);
      const get = db.transaction('bottles').objectStore('bottles').get(id);
      get.onsuccess = () => resolve(get.result?.tastingNotes?.length || 0);
      get.onerror = () => resolve(0);
    };
  }), id)).toBeGreaterThan(0);
}

/** The games played offline that this device keeps (utils/offlineGame.js), each with whether it is refused. */
function offlineGames(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('cincin-offline', 3);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const all = open.result.transaction('pending-games').objectStore('pending-games').getAll();
      all.onsuccess = () => resolve(all.result.map((g) => ({ localId: g.localId, hostId: g.hostId, refused: Boolean(g.refused) })));
      all.onerror = () => reject(all.error);
    };
  }));
}

/** Keep `games` on the device as games played offline, waiting to sync unless one says otherwise. */
function keepOfflineGames(page, games) {
  return page.evaluate((games) => new Promise((resolve, reject) => {
    const open = indexedDB.open('cincin-offline', 3);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('bottles', { keyPath: 'id' }).createIndex('lastUsed', 'lastUsed');
      open.result.createObjectStore('pending-games', { keyPath: 'localId' });
      open.result.createObjectStore('cached-data', { keyPath: 'key' });
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('pending-games', 'readwrite');
      for (const game of games) {
        tx.objectStore('pending-games').put({
          bottleId: 'b-1', rounds: [{ guesses: [{ guessText: 'cherry' }] }], createdAt: Date.now(), synced: false, ...game,
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    };
  }), games);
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
