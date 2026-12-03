// Unit tests: npm run test:unit
// A game's status as the app shows it. The server expires a multi-device game left idle in progress
// (miczagami/cincin_backend#36): a player who reopens it must see it has ended, not a game they
// can't play.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toStatus, resultsOffer } from '../../src/utils/gameStatus.js';

test('a game the server expired shows as ended', () => {
  assert.equal(toStatus('EXPIRED'), 'ENDED');
});

// An expired game has no results: no winner, nothing to share (its share link is refused) and
// nothing to tag to a club (only a completed game can be). Its page says what happened instead.
test("an expired game's results page says it expired, with no winner, sharing or club tag", () => {
  assert.deepEqual(resultsOffer('EXPIRED'), {
    notice: 'This game expired: nobody played for 30 minutes, so it ended without results.',
    showResults: false,
    canShare: false,
    canTagToClub: false,
  });
});

test("a completed game's results page shows its results, with sharing and a club tag", () => {
  assert.deepEqual(resultsOffer('COMPLETED'), { notice: null, showResults: true, canShare: true, canTagToClub: true });
});
