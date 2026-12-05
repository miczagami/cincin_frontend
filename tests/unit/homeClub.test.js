// Unit tests: npm run test:unit
// The Cellar Club Home shows comes from the player's own clubs, not placeholder text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysRemaining, homeClub, ordinal } from '../../src/utils/homeClub.js';

const NOW = new Date('2026-12-05T12:00:00.000Z');
const club = (id, fields = {}) => ({ id, name: id, archivedAt: null, currentSeason: null, ...fields });
const season = (endDate) => ({ id: `s-${endDate}`, name: 'Season 1', endDate });

test('a player in no clubs has no club to feature', () => {
  assert.equal(homeClub([]), null);
  assert.equal(homeClub(undefined), null);
});

test('a player in one club sees that club, with or without a season under way', () => {
  assert.equal(homeClub([club('a')]).id, 'a');
  assert.equal(homeClub([club('a', { currentSeason: season('2026-12-31') })]).id, 'a');
});

test('a club with a season under way comes before one without', () => {
  assert.equal(homeClub([club('idle'), club('playing', { currentSeason: season('2026-12-31') })]).id, 'playing');
});

test('of the clubs in season, the season ending soonest is featured; an open-ended season comes last', () => {
  const clubs = [
    club('open', { currentSeason: season(null) }),
    club('later', { currentSeason: season('2027-01-30') }),
    club('sooner', { currentSeason: season('2026-12-20') }),
  ];
  assert.equal(homeClub(clubs).id, 'sooner');
  assert.equal(homeClub([clubs[0], club('idle')]).id, 'open');
});

test('an archived club is never featured', () => {
  assert.equal(homeClub([club('old', { archivedAt: '2026-11-01', currentSeason: season('2026-12-10') }), club('a')]).id, 'a');
  assert.equal(homeClub([club('old', { archivedAt: '2026-11-01' })]), null);
});

test('days left count a part day as a whole one, stop at 0, and are null with no end date', () => {
  assert.equal(daysRemaining('2026-12-31T12:00:00.000Z', NOW), 26);
  assert.equal(daysRemaining('2026-12-05T18:00:00.000Z', NOW), 1);
  assert.equal(daysRemaining('2026-12-01T00:00:00.000Z', NOW), 0);
  assert.equal(daysRemaining(null, NOW), null);
});

test('ranks read as ordinals', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal),
    ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th']);
});
