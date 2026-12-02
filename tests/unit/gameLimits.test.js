// Unit tests: npm run test:unit
// Game setup offers only what the server accepts (#34): 1–20 rounds and a 45–300 s guess timer
// (miczagami/cincin_backend b2e2a7c). Anything outside that range gets a 400 on create and offline sync.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ROUND_OPTIONS, GUESS_TIMER_OPTIONS, DEFAULT_ROUNDS, DEFAULT_GUESS_TIMER,
  FREE_GUESS_TIMER, guessTimerChoices,
} from '../../src/utils/gameLimits.js';
import { OfflineGameEngine } from '../../src/utils/offlineGame.js';

const BOTTLE = { id: 'b-1', tastingNotes: [] };
const offlineGame = (config) => new OfflineGameEngine({ bottle: BOTTLE, players: [], config }).toSyncPayload();

test('game setup offers 5, 10, 15 or 20 rounds, none past the server limit of 20', () => {
  assert.deepEqual(ROUND_OPTIONS, [5, 10, 15, 20]);
});

test('game setup offers a 45, 60, 90 or 120 s guess timer, none under 45 s or over 300 s', () => {
  assert.deepEqual(GUESS_TIMER_OPTIONS, [45, 60, 90, 120]);
});

test('game setup starts on 20 rounds and a 60 s guess timer, both of them offered', () => {
  assert.equal(DEFAULT_ROUNDS, 20);
  assert.equal(DEFAULT_GUESS_TIMER, 60);
  assert.ok(ROUND_OPTIONS.includes(DEFAULT_ROUNDS));
  assert.ok(GUESS_TIMER_OPTIONS.includes(DEFAULT_GUESS_TIMER));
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
  assert.equal(FREE_GUESS_TIMER, 60);
  assert.deepEqual(guessTimerChoices(false), [{ value: 45, locked: true }, { value: 60, locked: false },
    { value: 90, locked: true }, { value: 120, locked: true }]);
  assert.deepEqual(guessTimerChoices(true).map((c) => c.locked), [false, false, false, false]);
  assert.deepEqual(guessTimerChoices(true).map((c) => c.value), GUESS_TIMER_OPTIONS);
});
