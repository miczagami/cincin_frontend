// Unit tests: npm run test:unit
// Playing a pass-the-phone game with no connection (#68): the host starts it from a bottle saved on
// the device while online, the app runs it, and keeps what the server needs to replay it once online.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  offlineBottle, startOfflineGame, offlineGameRecord, isNoConnection, gameInProgress, resumeOfflineGame,
  isSoloOfflineGame, foundNotes,
} from '../../src/utils/offlinePlay.js';
import { newNoteKey, sealBottle, openBottle } from '../../src/utils/noteSeal.js';

// GET /api/bottles/:bottleId/cache, as the server answers it
const CACHE_ANSWER = {
  bottle: { id: 'b-1', name: 'Penfolds Bin 389', vintage: 2019, producer: 'Penfolds', category: 'WINE' },
  noteRange: { low: 3, high: 7 },
  tastingNotes: [
    { id: 'n-1', note: 'Rainier cherry', genericNote: 'cherry', sourceTier: 'PRODUCER' },
    { id: 'n-2', note: 'vanilla', genericNote: 'vanilla', sourceTier: 'CRITIC' },
  ],
  affiliateLinks: [],
  cachedAt: '2026-12-01T10:00:00.000Z',
};

// The host's key, which the device seals their bottles' notes with (#76)
const KEY = await newNoteKey();
// The bottle as game setup opens it from the device to play (#76): saved with its notes sealed
const OPENED = await openBottle(KEY, await sealBottle(KEY, offlineBottle(CACHE_ANSWER)));

const SETUP = { gameMode: 'PARALLEL', roundTimer: 60, maxRounds: 5, optOutTiming: 'START_OF_ROUND' };

const startFrom = (bottle, guestPlayerNames = ['Sam']) => startOfflineGame({
  bottle,
  hostName: 'Test Host',
  guestPlayerNames,
  config: SETUP,
});

test("a game started from a bottle saved for offline play scores a guess of the bottle's notes", () => {
  const game = startFrom(OPENED);

  assert.equal(game.submitGuess('Rainier cherry').points, 3);
});

test('a bottle saved for offline play is kept under its own ID, which its game syncs under', () => {
  assert.equal(offlineBottle(CACHE_ANSWER).id, 'b-1');
  assert.equal(startFrom(OPENED).toSyncPayload().bottleId, 'b-1');
});

// The server makes the host the first player and the guests after, in the order sent
test('an offline game is played by the host first, then each guest in the order they were added', () => {
  const game = startFrom(OPENED, ['Sam', 'Alex']);

  assert.deepEqual(game.players.map((p) => p.name), ['Test Host', 'Sam', 'Alex']);
  assert.deepEqual(game.toSyncPayload().guestPlayerNames, ['Sam', 'Alex']);
});

test("an offline game is played with the setup's mode, rounds and guess timer", () => {
  const payload = startFrom(OPENED).toSyncPayload();

  assert.equal(payload.mode, 'PARALLEL');
  assert.equal(payload.maxRounds, 5);
  assert.equal(payload.roundTimerSecs, 60);
});

// What is kept on the device until the game syncs: the turns the server replays, and who played it,
// so that it syncs as that player's game whoever is signed in when the device is back online
test("a finished offline game is kept with its turns, its host's ID and its bottle's name", () => {
  const game = startFrom(OPENED, ['Sam']);
  game.submitGuess('Rainier cherry');
  game.advanceTurn();
  game.optOut();

  const record = offlineGameRecord(game, 'user-1');

  assert.equal(record.hostId, 'user-1');
  assert.equal(record.bottleName, 'Penfolds Bin 389');
  assert.equal(record.bottleId, 'b-1');
  assert.deepEqual(record.guestPlayerNames, ['Sam']);
  assert.deepEqual(record.rounds, [{ guesses: [{ guessText: 'Rainier cherry' }, { optOut: true, guestIndex: 0 }] }]);
});

// The server refuses a game with no turns to replay, so it would never sync
test('an offline game ended before anyone took a turn is not kept', () => {
  assert.equal(offlineGameRecord(startFrom(OPENED), 'user-1'), null);
});

// With no connection, creating the game on the server gets no answer: the host can play offline.
// An answer, even a refusal, means the server is there.
// axios marks the errors of its calls (isAxiosError)
const callError = (fields) => Object.assign(new Error('Request failed'), { isAxiosError: true }, fields);

test('a create call that got no answer is a lack of connection, one the server answered is not', () => {
  assert.equal(isNoConnection(callError({ code: 'ERR_NETWORK' })), true);
  assert.equal(isNoConnection(callError({ response: { status: 500 } })), false);
  assert.equal(isNoConnection(callError({ response: { status: 403 } })), false);
});

// A call that timed out may have reached the server, which may have created the game: played
// offline as well, it would sync as a second game. The host is told the game couldn't be created.
test('a create call that timed out is not a lack of connection', () => {
  assert.equal(isNoConnection(callError({ code: 'ECONNABORTED' })), false);
  assert.equal(isNoConnection(callError({ code: 'ETIMEDOUT' })), false);
});

// A fault in the app isn't a lack of connection: the host is told the game couldn't be created
test("an error that isn't a call's is not a lack of connection", () => {
  assert.equal(isNoConnection(new TypeError("Cannot read properties of undefined (reading 'id')")), false);
});

// A game in progress is kept on the device after each turn (#74), and the device keeps a copy of
// what it is given (IndexedDB's structured clone, which structuredClone does too)
const keptAndResumed = (game, hostId = 'user-1') => resumeOfflineGame(structuredClone(gameInProgress(game, { hostId, showScores: true })), KEY);

test('a game in progress resumed from the device carries on at the same round and turn, with the same scores and opt-outs', async () => {
  const game = startFrom(OPENED, ['Sam', 'Alex']);
  game.submitGuess('Rainier cherry'); // 3
  game.advanceTurn();
  game.submitGuess('plum'); // -1
  game.advanceTurn();
  game.optOut();
  game.advanceTurn();

  const resumed = await keptAndResumed(game);

  assert.equal(resumed.round, 2);
  assert.equal(resumed.currentPlayer.name, 'Test Host');
  assert.deepEqual(resumed.players.map((p) => [p.name, p.score, p.status]), [
    ['Test Host', 3, 'ACTIVE'], ['Sam', -1, 'ACTIVE'], ['Alex', 0, 'OPTED_OUT'],
  ]);
});

test("a resumed game syncs every turn, those before it was kept and after, with the setup's mode, rounds, timer and taste level", async () => {
  const game = startOfflineGame({
    bottle: OPENED,
    hostName: 'Test Host',
    guestPlayerNames: ['Sam'],
    config: { gameMode: 'COMPETITIVE', roundTimer: 90, maxRounds: 10, tasteMode: 'ENTHUSIAST' },
  });
  game.submitGuess('Rainier cherry');
  game.advanceTurn();

  const resumed = await keptAndResumed(game);
  resumed.optOut();
  resumed.advanceTurn();
  resumed.submitGuess('vanilla');

  assert.deepEqual(resumed.toSyncPayload(), {
    bottleId: 'b-1',
    mode: 'COMPETITIVE',
    roundTimerSecs: 90,
    maxRounds: 10,
    tasteMode: 'ENTHUSIAST',
    guestPlayerNames: ['Sam'],
    rounds: [{ guesses: [{ guessText: 'Rainier cherry' }, { optOut: true, guestIndex: 0 }] }, { guesses: [{ guessText: 'vanilla' }] }],
    endReason: 'HOST_ENDED',
  });
});

test("a resumed game scores a guess against the bottle's notes", async () => {
  const resumed = await keptAndResumed(startFrom(OPENED));

  assert.equal(resumed.submitGuess('vanilla').points, 2);
});

// In competitive mode a note found is no one else's to find
test('a note found before a competitive game was kept is not found again once it is resumed', async () => {
  const game = startOfflineGame({
    bottle: OPENED,
    hostName: 'Test Host',
    guestPlayerNames: ['Sam'],
    config: { gameMode: 'COMPETITIVE', roundTimer: 60, maxRounds: 5 },
  });
  game.submitGuess('Rainier cherry');
  game.advanceTurn();

  const resumed = await keptAndResumed(game);

  assert.equal(resumed.submitGuess('cherry').isCorrect, false);
});

// The device keeps a game in progress after a write that waits its turn: a turn played meanwhile
// mustn't change what it keeps
test('what is kept of a game in progress is the game as it was then, not as it is played after', async () => {
  const game = startFrom(OPENED);
  const kept = gameInProgress(game, { hostId: 'user-1', showScores: true });
  game.submitGuess('Rainier cherry');
  game.advanceTurn();

  const resumed = await resumeOfflineGame(structuredClone(kept), KEY);

  assert.equal(resumed.currentPlayer.name, 'Test Host');
  assert.equal(resumed.players[0].score, 0);
});

test("a game in progress is kept as its host's, with its bottle's name and whether its scoreboard shows", () => {
  const kept = gameInProgress(startFrom(OPENED), { hostId: 'user-1', showScores: false });

  assert.equal(kept.hostId, 'user-1');
  assert.equal(kept.bottleName, 'Penfolds Bin 389');
  assert.equal(kept.showScores, false);
});

// #76: anyone with the device could otherwise read every note of the bottle before playing it
test("a game in progress is kept with none of its bottle's notes readable", () => {
  const kept = gameInProgress(startFrom(OPENED), { hostId: 'user-1', showScores: true });

  assert.doesNotMatch(JSON.stringify(kept), /Rainier cherry|vanilla/);
});

// A game kept in progress by the app before #76 has its bottle's notes as they came (offlineBottle's)
const keptBeforeSealing = (game) => {
  const kept = gameInProgress(game, { hostId: 'user-1', showScores: true });
  return { ...kept, game: { ...kept.game, bottle: offlineBottle(CACHE_ANSWER) } };
};

test('a game kept in progress before notes were sealed still resumes, and scores against its notes', async () => {
  const game = startFrom(OPENED);
  game.submitGuess('Rainier cherry');
  game.advanceTurn();

  const resumed = await resumeOfflineGame(keptBeforeSealing(game), KEY).catch(() => null);

  assert.equal(resumed?.submitGuess('vanilla').points, 2);
});

// Kept again as it plays on, it must not take its notes with it, nor keep them readable
test('a game kept in progress before notes were sealed, once resumed, is kept with its notes sealed, and resumes again', async () => {
  const resumed = await resumeOfflineGame(keptBeforeSealing(startFrom(OPENED)), KEY);
  const keptAgain = gameInProgress(resumed, { hostId: 'user-1', showScores: true });

  assert.doesNotMatch(JSON.stringify(keptAgain), /Rainier cherry|vanilla/);
  const resumedAgain = await resumeOfflineGame(structuredClone(keptAgain), KEY).catch(() => null);
  assert.equal(resumedAgain?.submitGuess('vanilla').points, 2);
});

// One whose bottle was kept with no notes (none the app keeps, but storage takes any shape) is sealed
// as one with none (noteSeal.js sealBottle): it plays as that, as it resumes now as it will again
test('a game kept in progress before notes were sealed, its bottle with no notes, resumes with none, as it does when resumed again', async () => {
  const kept = keptBeforeSealing(startFrom(OPENED));
  const { tastingNotes: _dropped, ...noNotes } = kept.game.bottle;
  const first = await resumeOfflineGame({ ...kept, game: { ...kept.game, bottle: noNotes } }, KEY);
  const again = await resumeOfflineGame(structuredClone(gameInProgress(first, { hostId: 'user-1', showScores: true })), KEY);

  assert.deepEqual(first.bottle.tastingNotes, []);
  assert.deepEqual(again.bottle.tastingNotes, first.bottle.tastingNotes);
});

// Safari before 15.4 has no structuredClone, and the app is built for Safari 14 too: a game played
// there is kept, and resumed, all the same
test('a game in progress is kept, and resumes, on a browser with no structuredClone', async (t) => {
  const game = startFrom(OPENED, ['Sam']);
  game.submitGuess('Rainier cherry');
  game.advanceTurn();
  const { structuredClone: deviceCopy } = globalThis;
  delete globalThis.structuredClone;
  t.after(() => { globalThis.structuredClone = deviceCopy; });

  let kept;
  assert.doesNotThrow(() => { kept = gameInProgress(game, { hostId: 'user-1', showScores: true }); });
  const resumed = await resumeOfflineGame(deviceCopy(kept), KEY);

  assert.equal(resumed.currentPlayer.name, 'Sam');
  assert.equal(resumed.players[0].score, 3);
  assert.equal(resumed.submitGuess('vanilla').points, 2);
});

// A solo game (#97): the host alone, which the server replays in COMPETITIVE mode whatever mode it is
// sent with, so the score the player saw on the device is the one it syncs with
const startSolo = (config = SETUP) => startOfflineGame({
  bottle: OPENED,
  hostName: 'Test Host',
  guestPlayerNames: [],
  config,
});

test('an offline game with no guests is solo, and one with guests is not', () => {
  assert.equal(isSoloOfflineGame(startSolo()), true);
  assert.equal(isSoloOfflineGame(startFrom(OPENED, ['Sam'])), false);
});

test("a solo offline game is played in competitive mode, whatever the setup's mode, and syncs so", () => {
  const game = startSolo({ ...SETUP, gameMode: 'PARALLEL' });

  assert.equal(game.config.mode, 'COMPETITIVE');
  assert.equal(game.toSyncPayload().mode, 'COMPETITIVE');
  assert.deepEqual(game.toSyncPayload().guestPlayerNames, []);
});

// As the server scores it: the note is off the table, so the guess is a wrong one
test('in a solo offline game a note found in one round, guessed again in a later one, is a wrong guess (-1)', () => {
  const game = startSolo();
  assert.equal(game.submitGuess('Rainier cherry').points, 3);
  game.advanceTurn();

  const again = game.submitGuess('cherry');

  assert.equal(again.isCorrect, false);
  assert.equal(again.points, -1);
  assert.equal(game.players[0].score, 2);
  assert.deepEqual(foundNotes(game), ['Rainier cherry']);
});

test('each turn of a solo offline game is a round of its own', () => {
  const game = startSolo();
  game.submitGuess('plum');
  game.advanceTurn();
  game.submitGuess('vanilla');

  assert.equal(game.round, 2);
  assert.equal(game.currentPlayer.name, 'Test Host');
  assert.deepEqual(game.toSyncPayload().rounds, [{ guesses: [{ guessText: 'plum' }] }, { guesses: [{ guessText: 'vanilla' }] }]);
});

test('a solo offline game ends once every note is found, before its rounds are up', () => {
  const game = startSolo();
  game.submitGuess('Rainier cherry');
  assert.equal(game.advanceTurn(), true);
  game.submitGuess('vanilla');

  assert.equal(game.advanceTurn(), false);
  assert.equal(game.status, 'ENDED');
  assert.deepEqual(foundNotes(game), ['Rainier cherry', 'vanilla']);
});

test('a solo offline game resumed from the device is still played in competitive mode', async () => {
  const game = startSolo({ ...SETUP, gameMode: 'PARALLEL' });
  game.submitGuess('vanilla');
  game.advanceTurn();

  const resumed = await keptAndResumed(game);

  assert.equal(isSoloOfflineGame(resumed), true);
  assert.equal(resumed.submitGuess('vanilla').isCorrect, false);
  assert.equal(resumed.toSyncPayload().mode, 'COMPETITIVE');
});

// Priority 10: an offline game is played at the taste level chosen, Casual unless one was
test('an offline game keeps the taste level set up, and is Casual without one', () => {
  const start = (config) => startOfflineGame({
    bottle: OPENED, hostName: 'Test Host', guestPlayerNames: [], config: { maxRounds: 5, roundTimer: 60, ...config },
  });
  assert.equal(start({ tasteMode: 'EXPERT' }).config.tasteMode, 'EXPERT');
  assert.equal(start({}).config.tasteMode, 'CASUAL');
  assert.equal(start({ tasteMode: 'nonsense' }).config.tasteMode, 'CASUAL');
});
