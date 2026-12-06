// Unit tests: npm run test:unit
// Solo games (#97): a pass-the-phone game with only its host. The API adds no field for it, so a
// game is known to be solo by its one player.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSoloGame, isSoloInHistory, soloSummary } from '../../src/utils/soloGame.js';

test('a pass-the-phone game with one player is solo', () => {
  assert.equal(isSoloGame('PASS_THE_PHONE', 1), true);
});

test('a pass-the-phone game with guests is not solo', () => {
  assert.equal(isSoloGame('PASS_THE_PHONE', 2), false);
});

// Players join a multi-device or remote game from their own devices: one alone hasn't started
test('a multi-device or remote game is never solo', () => {
  assert.equal(isSoloGame('MULTI_DEVICE', 1), false);
  assert.equal(isSoloGame('REMOTE', 1), false);
});

test('a game whose players are not known yet is not solo', () => {
  assert.equal(isSoloGame('PASS_THE_PHONE', undefined), false);
  assert.equal(isSoloGame('PASS_THE_PHONE', 0), false);
});

test("a game of the player's history played by one player is solo", () => {
  assert.equal(isSoloInHistory({ totalPlayers: 1 }), true);
  assert.equal(isSoloInHistory({ totalPlayers: 3 }), false);
});

// GET /games/:id/results' noteReveal: each of the bottle's notes, marked guessed once found
const NOTE_REVEAL = [
  { id: 'n-1', note: 'Rainier cherry', genericNote: 'cherry', guessed: true },
  { id: 'n-2', note: 'vanilla', genericNote: 'vanilla', guessed: false },
  { id: 'n-3', note: 'cedar', genericNote: 'wood', guessed: true },
  { id: 'n-4', note: 'mint', genericNote: 'herb', guessed: false },
];

test("a solo game's results count the notes found out of all the bottle's notes, and list those missed", () => {
  const summary = soloSummary(NOTE_REVEAL);

  assert.equal(summary.found, 2);
  assert.equal(summary.total, 4);
  assert.deepEqual(summary.missed.map((n) => n.note), ['vanilla', 'mint']);
});

test('a solo game with every note found has none missed', () => {
  assert.deepEqual(soloSummary(NOTE_REVEAL.map((n) => ({ ...n, guessed: true }))).missed, []);
});

test('results with no note reveal count no notes', () => {
  assert.deepEqual(soloSummary(undefined), { found: 0, total: 0, missed: [] });
});
