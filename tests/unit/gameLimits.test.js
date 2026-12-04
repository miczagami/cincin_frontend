// Unit tests: npm test
// Game setup offers only what the server accepts (#34): from 1 round up to the most allowed, and a
// guess timer between the shortest and longest allowed. Anything outside them gets a 400 on create
// and offline sync. Staff set these in the admin dashboard, and the app reads them from the API
// (GET /api/app-config); until it has, it uses the API's defaults: 1–20 rounds, a 45–300 s guess
// timer, and a 60 s guess timer for a Free host's game.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  roundOptions, guessTimerOptions, guessTimerChoices, defaultGameSetup, setupWithinLimits,
  DEFAULT_ROUNDS, DEFAULT_GUESS_TIMER,
} from '../../src/utils/gameLimits.js';
import { DEFAULT_APP_SETTINGS } from '../../src/utils/appSettings.js';
import { OfflineGameEngine } from '../../src/utils/offlineGame.js';
import useAppConfigStore from '../../src/context/appConfigStore.js';

/** The limits as the API might serve them, after staff changed some */
const limits = (changes) => ({ ...DEFAULT_APP_SETTINGS, ...changes });

afterEach(() => { useAppConfigStore.setState({ settings: DEFAULT_APP_SETTINGS }); });

const BOTTLE = { id: 'b-1', tastingNotes: [] };
const offlineGame = (config) => new OfflineGameEngine({ bottle: BOTTLE, players: [], config }).toSyncPayload();

test('game setup offers 5, 10, 15 or 20 rounds, none past the default limit of 20', () => {
  assert.deepEqual(roundOptions(), [5, 10, 15, 20]);
});

test('game setup offers a 45, 60, 90 or 120 s guess timer, none under 45 s or over 300 s', () => {
  assert.deepEqual(guessTimerOptions(), [45, 60, 90, 120]);
});

test('game setup starts on 20 rounds and a 60 s guess timer, both of them offered', () => {
  assert.equal(DEFAULT_ROUNDS, 20);
  assert.equal(DEFAULT_GUESS_TIMER, 60);
  assert.deepEqual(defaultGameSetup(), { maxRounds: 20, roundTimer: 60 });
  assert.ok(roundOptions().includes(DEFAULT_ROUNDS));
  assert.ok(guessTimerOptions().includes(DEFAULT_GUESS_TIMER));
});

test('with fewer rounds allowed, setup offers none past the most, and the most itself', () => {
  assert.deepEqual(roundOptions(limits({ gameMaxRounds: 12 })), [5, 10, 12]);
  assert.deepEqual(roundOptions(limits({ gameMaxRounds: 3 })), [3]);
  assert.deepEqual(defaultGameSetup(limits({ gameMaxRounds: 12 })).maxRounds, 12);
});

test('with more rounds allowed, setup offers the most allowed too', () => {
  assert.deepEqual(roundOptions(limits({ gameMaxRounds: 30 })), [5, 10, 15, 20, 30]);
  assert.deepEqual(defaultGameSetup(limits({ gameMaxRounds: 30 })).maxRounds, 20);
});

test('setup offers only guess timers inside the shortest and longest allowed', () => {
  assert.deepEqual(guessTimerOptions(limits({ gameMinTimerSecs: 60, gameMaxTimerSecs: 90 })), [60, 90]);
  // None of the usual ones inside: the shortest and longest themselves
  assert.deepEqual(guessTimerOptions(limits({ gameMinTimerSecs: 150, gameMaxTimerSecs: 240 })), [150, 240]);
  assert.deepEqual(guessTimerOptions(limits({ gameMinTimerSecs: 150, gameMaxTimerSecs: 150 })), [150]);
  // Starting on the one nearest 60 s
  assert.equal(defaultGameSetup(limits({ gameMinTimerSecs: 90 })).roundTimer, 90);
});

test('rounds and a guess timer chosen before the limits changed become the nearest offered', () => {
  const chosen = { maxRounds: 20, roundTimer: 45, gameMode: 'PARALLEL' };
  assert.deepEqual(setupWithinLimits(chosen, true, limits({ gameMaxRounds: 12, gameMinTimerSecs: 60 })),
    { maxRounds: 12, roundTimer: 60, gameMode: 'PARALLEL' });
  // Still offered: kept
  assert.deepEqual(setupWithinLimits(chosen, true), chosen);
});

test('a Free host\'s game setup has the Free guess timer staff set', () => {
  assert.equal(setupWithinLimits({ maxRounds: 20, roundTimer: 45 }, false).roundTimer, 60);
  assert.equal(setupWithinLimits({ maxRounds: 20, roundTimer: 60 }, false, limits({ freeRoundTimerSecs: 90 })).roundTimer, 90);
});

test('an offline game with no settings syncs with 20 rounds and a 60 s guess timer', () => {
  const payload = offlineGame(undefined);
  assert.equal(payload.maxRounds, 20);
  assert.equal(payload.roundTimerSecs, 60);
});

test('an offline game set past the limits syncs at 20 rounds and a 300 s guess timer', () => {
  const payload = offlineGame({ maxRounds: 50, roundTimerSecs: 600 });
  assert.equal(payload.maxRounds, 20);
  assert.equal(payload.roundTimerSecs, 300);
});

test('an offline game set under the limits syncs at 1 round and a 45 s guess timer', () => {
  const payload = offlineGame({ maxRounds: 0, roundTimerSecs: 30 });
  assert.equal(payload.maxRounds, 1);
  assert.equal(payload.roundTimerSecs, 45);
});

test('an offline game inside the limits syncs with its own settings', () => {
  const payload = offlineGame({ mode: 'COMPETITIVE', maxRounds: 15, roundTimerSecs: 90 });
  assert.equal(payload.mode, 'COMPETITIVE');
  assert.equal(payload.maxRounds, 15);
  assert.equal(payload.roundTimerSecs, 90);
});

test('an offline game stops after its bounded number of rounds', () => {
  const engine = new OfflineGameEngine({
    bottle: BOTTLE, players: [{ name: 'Host' }], config: { maxRounds: 50 },
  });
  for (let round = 1; round <= 20; round++) assert.equal(engine.advanceTurn(), round < 20);
  assert.equal(engine.status, 'ENDED');
});

test('a free player\'s guess timer is fixed at 60 s; a Pro player picks any offered timer', () => {
  assert.equal(DEFAULT_APP_SETTINGS.freeRoundTimerSecs, 60);
  assert.deepEqual(guessTimerChoices(false), [{ value: 45, locked: true }, { value: 60, locked: false },
    { value: 90, locked: true }, { value: 120, locked: true }]);
  assert.deepEqual(guessTimerChoices(true).map((c) => c.locked), [false, false, false, false]);
  assert.deepEqual(guessTimerChoices(true).map((c) => c.value), guessTimerOptions());
});

test('a free player\'s guess timer is the one staff set, shown among the others even when it isn\'t one of them', () => {
  assert.deepEqual(guessTimerChoices(false, limits({ freeRoundTimerSecs: 90 })).filter((c) => !c.locked), [{ value: 90, locked: false }]);
  assert.deepEqual(guessTimerChoices(false, limits({ freeRoundTimerSecs: 75 })).map((c) => c.value), [45, 60, 75, 90, 120]);
  // A Pro host isn't offered it unless it's one of theirs
  assert.deepEqual(guessTimerChoices(true, limits({ freeRoundTimerSecs: 75 })).map((c) => c.value), [45, 60, 90, 120]);
});

test('an offline game syncs inside the limits the API last served', () => {
  useAppConfigStore.setState({ settings: limits({ gameMaxRounds: 10, gameMinTimerSecs: 60, gameMaxTimerSecs: 90 }) });
  const payload = offlineGame({ maxRounds: 20, roundTimerSecs: 45 });
  assert.equal(payload.maxRounds, 10);
  assert.equal(payload.roundTimerSecs, 60);
});
