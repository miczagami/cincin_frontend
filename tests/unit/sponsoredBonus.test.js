// Unit tests: npm test
// The sponsored bonus pill on Discover (src/utils/sponsoredBonus.js): the flat points the feed sends
// for this player on each sponsored tasting (miczagami/cincin_backend#15), as many as staff set.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sponsoredBonusText } from '../../src/utils/sponsoredBonus.js';

test('a sponsored tasting with a bonus says how many points', () => {
  assert.equal(sponsoredBonusText(10), 'Featured · +10 bonus points');
  // As many as staff set (sponsoredBonusPoints), not a fixed number
  assert.equal(sponsoredBonusText(25), 'Featured · +25 bonus points');
  assert.equal(sponsoredBonusText(1), 'Featured · +1 bonus point');
});

test('a sponsored tasting whose bonus the player has earned, or that sends none, has no pill', () => {
  for (const points of [0, undefined, null, -5, 2.5, '10']) assert.equal(sponsoredBonusText(points), null);
});

test('the bonus is a flat number of points, never a multiplier or a time-limited offer', () => {
  assert.doesNotMatch(sponsoredBonusText(10), /×|\b\d+x\b|multiplier|double|weekend|today only|limited time/i);
});
