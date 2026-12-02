// What Palate Wrapped shows, from the API's fields (#52)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wrappedStats, wrappedSharedStats, wrappedHighlights } from '../../src/utils/wrappedSummary.js';

/** A month as POST /api/palate/wrapped sends it. */
const month = (fields = {}) => ({
  periodLabel: 'October 2026',
  gamesPlayed: 4,
  notesFound: 7,
  overallAccuracy: 62.5,
  topFlavourHit: { category: 'cherry', count: 3 },
  biggestMiss: { category: 'oak', count: 2 },
  mostScannedDrinkType: { type: 'WINE', count: 3 },
  improvementTrend: 12.5,
  ...fields,
});

const line = (wrapped, label) => wrappedHighlights(wrapped).find((l) => l.label === label)?.value;

test('an accuracy that fell over the month reads as a drop', () => {
  assert.equal(line(month({ improvementTrend: -0.5 }), 'Accuracy trend'), '−0.5 pts');
});

test('an accuracy that held all month reads as level', () => {
  assert.equal(line(month({ improvementTrend: 0 }), 'Accuracy trend'), 'level');
});

test('one game has no trend to show', () => {
  assert.equal(line(month({ gamesPlayed: 1, improvementTrend: 50 }), 'Accuracy trend'), undefined);
});

test('a month with no flavour found shows no best flavour', () => {
  const wrapped = month({ topFlavourHit: null });
  assert.equal(wrappedStats(wrapped).find((s) => s.key === 'best').value, '—');
  assert.equal(line(wrapped, 'Top flavour'), undefined);
});

test('a flavour found once reads "1 time"', () => {
  assert.equal(line(month({ topFlavourHit: { category: 'plum', count: 1 } }), 'Top flavour'), 'plum (found 1 time)');
});

test('a month with no misses has no biggest-miss line', () => {
  assert.equal(line(month({ biggestMiss: null }), 'Biggest miss'), undefined);
});

test('the drink type played most reads as a word, without how many were poured', () => {
  assert.equal(line(month({ mostScannedDrinkType: { type: 'SPIRITS', count: 9 } }), 'Most played'), 'Spirits');
});

test('a month with no drink type has no most-played line', () => {
  assert.equal(line(month({ mostScannedDrinkType: null }), 'Most played'), undefined);
});

const tone = (wrapped, label) => wrappedHighlights(wrapped).find((l) => l.label === label)?.tone;

test('a falling trend and the biggest miss read as bad news, a rising trend and the top flavour as good', () => {
  assert.equal(tone(month({ improvementTrend: -4 }), 'Accuracy trend'), 'bad');
  assert.equal(tone(month({ improvementTrend: 4 }), 'Accuracy trend'), 'good');
  assert.equal(tone(month(), 'Biggest miss'), 'bad');
  assert.equal(tone(month(), 'Top flavour'), 'good');
});

test('the Wrapped screen, private to the player, keeps the games count (#34, J4)', () => {
  assert.deepEqual(wrappedStats(month()).map((s) => [s.label, s.value]), [['Games', '4'], ['Accuracy', '62.5%'], ['Best', 'cherry']]);
});

test('what a player shares counts notes found in place of games', () => {
  assert.deepEqual(wrappedSharedStats(month()).map((s) => [s.label, s.value]), [['Notes found', '7'], ['Accuracy', '62.5%'], ['Best', 'cherry']]);
});

test('a shared month that found no notes says 0, not nothing', () => {
  assert.equal(wrappedSharedStats(month({ notesFound: 0 })).find((s) => s.key === 'notes')?.value, '0');
});
