// Unit tests: npm run test:unit
// Syncing a pass-the-phone game played offline (miczagami/cincin_backend#32): the server makes the
// game's guests only when it syncs, so the app names a guest by their place among the guests; and a
// game that failed to sync waits to be tried again, unless the server refused it as one it never takes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfflineGameEngine, isWaitingToSync } from '../../src/utils/offlineGame.js';
import { syncOfflineGames, gamesToSync, syncStatusAfter, syncNotice } from '../../src/utils/offlineSync.js';

const BOTTLE = {
  id: 'b-1',
  tastingNotes: [
    { id: 'n-1', note: 'Blackberry', sourceTier: 'CRITIC' },
    { id: 'n-2', note: 'Cedar', sourceTier: 'CRITIC' },
  ],
};

test("an offline game sends each guest's guess with their place among the guests, and the host's with none", () => {
  const engine = new OfflineGameEngine({
    bottle: BOTTLE,
    players: [{ name: 'Host' }, { name: 'Sam', isGuest: true }, { name: 'Alex', isGuest: true }],
  });
  for (const guess of ['blackberry', 'cedar', 'plum', 'oak']) {
    engine.submitGuess(guess);
    engine.advanceTurn();
  }

  const payload = engine.toSyncPayload();

  assert.deepEqual(payload.guestPlayerNames, ['Sam', 'Alex']);
  assert.deepEqual(payload.rounds, [
    { guesses: [{ guessText: 'blackberry' }, { guessText: 'cedar', guestIndex: 0 }, { guessText: 'plum', guestIndex: 1 }] },
    { guesses: [{ guessText: 'oak' }] },
  ]);
});

// A player opts out (locks their score) on their turn, so the server replays the turns after it
// as they were played: the game sends each opt-out where it was made, among the round's guesses
test("an offline game sends the host's opt-out in its place among the round's turns", () => {
  const engine = new OfflineGameEngine({
    bottle: BOTTLE,
    players: [{ name: 'Host' }, { name: 'Sam', isGuest: true }],
  });
  engine.submitGuess('blackberry');
  engine.advanceTurn();
  engine.submitGuess('cedar');
  engine.advanceTurn();
  engine.optOut();
  engine.advanceTurn();
  engine.submitGuess('plum');
  engine.advanceTurn();

  assert.deepEqual(engine.toSyncPayload().rounds, [
    { guesses: [{ guessText: 'blackberry' }, { guessText: 'cedar', guestIndex: 0 }] },
    { guesses: [{ optOut: true }, { guessText: 'plum', guestIndex: 0 }] },
  ]);
});

test("a guest's opt-out is sent with their place among the guests, and isn't counted a guess", () => {
  const engine = new OfflineGameEngine({
    bottle: BOTTLE,
    players: [{ name: 'Host' }, { name: 'Sam', isGuest: true }, { name: 'Alex', isGuest: true }],
  });
  engine.submitGuess('blackberry');
  engine.advanceTurn();
  engine.optOut();
  engine.advanceTurn();
  engine.submitGuess('cedar');

  assert.deepEqual(engine.toSyncPayload().rounds, [
    { guesses: [{ guessText: 'blackberry' }, { optOut: true, guestIndex: 0 }, { guessText: 'cedar', guestIndex: 1 }] },
  ]);
  assert.equal(engine.getResults().totalGuesses, 2);
});

// What becomes of each waiting game, by how the server answered its sync
function syncedWith(answer) {
  const marked = [];
  const send = async (game) => {
    if (answer.status >= 200 && answer.status < 300) return answer.body;
    throw Object.assign(new Error('Request failed'), answer.status ? { response: answer } : {});
  };
  return syncOfflineGames([{ localId: 'offline-1', hostId: 'user-1' }], {
    send,
    markSynced: async (localId) => marked.push(['synced', localId]),
    markRefused: async (localId) => marked.push(['refused', localId]),
    signedInId: () => 'user-1',
  }).then((counts) => ({ counts, marked }));
}

test('a game the server synced is marked synced', async () => {
  const { counts, marked } = await syncedWith({ status: 202, body: { status: 'SYNCED', gameId: 'g-1' } });
  assert.deepEqual(marked, [['synced', 'offline-1']]);
  assert.deepEqual(counts, { synced: 1, refused: 0, errors: 0 });
});

test('a game whose sync failed on the server is left waiting, to be tried again', async () => {
  const { counts, marked } = await syncedWith({ status: 500, data: { status: 'FAILED' } });
  assert.deepEqual(marked, []);
  assert.deepEqual(counts, { synced: 0, refused: 0, errors: 1 });
});

test('a game the server refused to replay is marked refused, not to be tried again', async () => {
  const { counts, marked } = await syncedWith({ status: 422, data: { status: 'FAILED', error: 'Guest player not found' } });
  assert.deepEqual(marked, [['refused', 'offline-1']]);
  assert.deepEqual(counts, { synced: 0, refused: 1, errors: 0 });
});

test("a game that isn't valid to sync is marked refused, not to be tried again", async () => {
  const { counts, marked } = await syncedWith({ status: 400, data: { error: 'Validation failed' } });
  assert.deepEqual(marked, [['refused', 'offline-1']]);
  assert.deepEqual(counts, { synced: 0, refused: 1, errors: 0 });
});

test('a game the server already has (409) is marked synced', async () => {
  const { counts, marked } = await syncedWith({ status: 409, data: { error: 'Duplicate entry' } });
  assert.deepEqual(marked, [['synced', 'offline-1']]);
  assert.deepEqual(counts, { synced: 1, refused: 0, errors: 0 });
});

// While the player is behind on the Terms or the Privacy Policy, the API answers every call 409
// consent_required (backend#40): the game isn't saved, so it waits to be sent once they agree
test('a game the API turned away until the player agrees to the documents (409 consent_required) is left waiting', async () => {
  const { counts, marked } = await syncedWith({
    status: 409, data: { error: 'consent_required', details: { required: [{ type: 'terms', version: 'terms-2' }] } },
  });
  assert.deepEqual(marked, []);
  assert.deepEqual(counts, { synced: 0, refused: 0, errors: 1 });
});

test("a game that couldn't reach the server is left waiting, to be tried again", async () => {
  const { counts, marked } = await syncedWith({});
  assert.deepEqual(marked, []);
  assert.deepEqual(counts, { synced: 0, refused: 0, errors: 1 });
});

// A sync sends its games one at a time, each with whoever is signed in then: once the host has
// signed out (and another player in, say), the rest would become another player's games
test('a sync sends no more games once their host is no longer signed in', async () => {
  let signedIn = 'user-1';
  const sent = [];
  const counts = await syncOfflineGames(
    [{ localId: 'offline-1', hostId: 'user-1' }, { localId: 'offline-2', hostId: 'user-1' }],
    {
      send: async (game) => { sent.push(game.localId); signedIn = 'user-2'; },
      markSynced: async () => {},
      markRefused: async () => {},
      signedInId: () => signedIn,
    },
  );

  assert.deepEqual(sent, ['offline-1']);
  assert.deepEqual(counts, { synced: 1, refused: 0, errors: 0 });
});

test('a game the server synced or refused no longer waits to sync', () => {
  assert.equal(isWaitingToSync({ localId: 'offline-1', synced: false }), true);
  assert.equal(isWaitingToSync({ localId: 'offline-1', synced: true }), false);
  assert.equal(isWaitingToSync({ localId: 'offline-1', synced: false, refused: true }), false);
});

// Which waiting games a sync sends: not one a sync already under way is sending (another tab, or a
// reconnect while one runs), nor one marked synced
test('a sync sends the waiting games no sync is sending already', () => {
  const waiting = [
    { localId: 'offline-1', hostId: 'user-1' },
    { localId: 'offline-2', hostId: 'user-1' },
    { localId: 'offline-3', hostId: 'user-1', synced: true },
  ];

  assert.deepEqual(gamesToSync(waiting, new Set(['offline-1']), 'user-1'), [{ localId: 'offline-2', hostId: 'user-1' }]);
});

test('while every waiting game is being sent already, a sync sends none', () => {
  assert.deepEqual(gamesToSync([{ localId: 'offline-1', hostId: 'user-1' }], new Set(['offline-1']), 'user-1'), []);
});

// The server makes a synced game the signed-in player's: on a shared device, another player's
// game waits for them to sign in
test('a sync sends only the waiting games the signed-in player hosted', () => {
  const waiting = [{ localId: 'offline-1', hostId: 'user-1' }, { localId: 'offline-2', hostId: 'user-2' }];

  assert.deepEqual(gamesToSync(waiting, new Set(), 'user-1'), [{ localId: 'offline-1', hostId: 'user-1' }]);
});

// What the player is shown when a sync ends
test('a sync whose every game synced ends in success', () => {
  assert.equal(syncStatusAfter({ synced: 2, refused: 0, errors: 0 }), 'success');
});

test('a sync where a game failed, to be tried again, ends in error', () => {
  assert.equal(syncStatusAfter({ synced: 1, refused: 0, errors: 1 }), 'error');
});

// A refused game never syncs, though it stays on the device: the player is told
test('a sync where the server refused a game ends in error, though every other synced', () => {
  assert.equal(syncStatusAfter({ synced: 1, refused: 1, errors: 0 }), 'error');
});

// The toast a sync ends with (#68): the player hears of a game added to their history, and of one the
// server refused, which never syncs; one that failed is tried again at the next sync without a word
test('a sync where the server refused a game ends with an error toast, though another synced', () => {
  assert.equal(syncNotice({ synced: 1, refused: 1, errors: 0 })?.type, 'error');
});

test('a sync whose games all synced ends with a success toast', () => {
  assert.equal(syncNotice({ synced: 2, refused: 0, errors: 0 })?.type, 'success');
});

test('a sync whose games failed, to be tried again, ends with no toast', () => {
  assert.equal(syncNotice({ synced: 0, refused: 0, errors: 1 }), null);
});
