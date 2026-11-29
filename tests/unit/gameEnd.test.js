// Unit tests: npm run test:unit
// When the server can't end a game itself (game:end-failed, miczagami/cincin_backend#15), the game
// stays in progress and the host is asked to end it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterEndFailed, endFailedNotice } from '../../src/utils/gameEnd.js';

const EVENT = { gameId: 'g-1', error: 'The game could not be ended. Please try again.' };

test("the game on screen is marked as left for the host to end when the server couldn't end it", () => {
  assert.deepEqual(afterEndFailed('g-1', EVENT), { endFailedGameId: 'g-1' });
});

test("a failed end of another game leaves the game on screen as it is", () => {
  assert.deepEqual(afterEndFailed('g-1', { ...EVENT, gameId: 'g-2' }), {});
});

test('the host is asked to end the game, and offered End Game', () => {
  assert.deepEqual(endFailedNotice({ isHost: true }), {
    message: "The game couldn't be finished automatically. End the game to see the results.",
    canEnd: true,
  });
});

test('another player is told to wait for the host, with nothing to end', () => {
  assert.deepEqual(endFailedNotice({ isHost: false }), { message: 'Waiting for the host to finish the game', canEnd: false });
});
