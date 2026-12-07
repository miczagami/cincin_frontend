import test from 'node:test';
import assert from 'node:assert/strict';
import { TASTE_LEVELS, DEFAULT_TASTE_LEVEL, tasteLevelOf } from '../../src/utils/tasteLevels.js';

test('three taste levels, from the fewest flavours to the most, Casual first', () => {
  assert.deepEqual(TASTE_LEVELS.map((l) => l.value), ['CASUAL', 'ENTHUSIAST', 'EXPERT']);
  assert.equal(DEFAULT_TASTE_LEVEL, 'CASUAL');
  assert.ok(TASTE_LEVELS.every((l) => l.label && l.desc));
});

test('a taste level is read in any case; anything else is Casual', () => {
  assert.equal(tasteLevelOf('expert'), 'EXPERT');
  assert.equal(tasteLevelOf('ENTHUSIAST'), 'ENTHUSIAST');
  assert.equal(tasteLevelOf(undefined), 'CASUAL');
  assert.equal(tasteLevelOf('SOMMELIER'), 'CASUAL');
});
