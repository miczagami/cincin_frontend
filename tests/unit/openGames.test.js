// Unit tests: npm run test:unit
// Open games (miczagami/cincin_backend#78): who can find a game, and the list of open lobbies
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VISIBILITY, canBeListed, visibilityFor, openGamesQuery, withNextPage, hasMore, minutesLeft, bottleTitle,
} from '../../src/utils/openGames.js';

const SEASON_CLUB = { id: 'club-1', currentSeason: { id: 's-1' } };
const NO_SEASON_CLUB = { id: 'club-2', currentSeason: null };

test('only a game played on the players\' own devices can be listed', () => {
  assert.equal(canBeListed('MULTI_DEVICE'), true);
  assert.equal(canBeListed('REMOTE'), true);
  assert.equal(canBeListed('PASS_THE_PHONE'), false);
});

test('a game is created with the visibility its host chose', () => {
  assert.equal(visibilityFor('PUBLIC', { multiplayerType: 'REMOTE', club: null }), 'PUBLIC');
  assert.equal(visibilityFor('CLUB', { multiplayerType: 'MULTI_DEVICE', club: SEASON_CLUB }), 'CLUB');
  assert.equal(visibilityFor('PRIVATE', { multiplayerType: 'REMOTE', club: SEASON_CLUB }), 'PRIVATE');
});

test('a pass-the-phone game is private whatever was chosen: the server lists none', () => {
  for (const chosen of Object.values(VISIBILITY)) {
    assert.equal(visibilityFor(chosen, { multiplayerType: 'PASS_THE_PHONE', club: SEASON_CLUB }), 'PRIVATE');
  }
});

test('a club game is private without a club, or with one that has no season running', () => {
  assert.equal(visibilityFor('CLUB', { multiplayerType: 'REMOTE', club: null }), 'PRIVATE');
  assert.equal(visibilityFor('CLUB', { multiplayerType: 'REMOTE', club: NO_SEASON_CLUB }), 'PRIVATE');
});

test('anything else chosen is private', () => {
  assert.equal(visibilityFor(undefined, { multiplayerType: 'REMOTE', club: null }), 'PRIVATE');
  assert.equal(visibilityFor('FRIENDS', { multiplayerType: 'REMOTE', club: null }), 'PRIVATE');
});

test('an empty search asks for every open game, a page at a time', () => {
  assert.deepEqual(openGamesQuery(), { limit: 20, offset: 0 });
  assert.deepEqual(openGamesQuery({ q: '   ', category: null, clubId: '' }), { limit: 20, offset: 0 });
});

test('a search sends what is searched for, trimmed, and the filters set', () => {
  assert.deepEqual(
    openGamesQuery({ q: '  penfolds ', category: 'WINE', clubId: 'club-1', offset: 40 }),
    { q: 'penfolds', category: 'WINE', clubId: 'club-1', limit: 20, offset: 40 },
  );
});

test('a search is cut to the 100 characters the server searches for', () => {
  assert.equal(openGamesQuery({ q: 'x'.repeat(150) }).q.length, 100);
});

test('a category the server does not know is not sent', () => {
  assert.deepEqual(openGamesQuery({ category: 'CIDER' }), { limit: 20, offset: 0 });
});

test('a game the next page repeats is kept once, where it was shown', () => {
  const shown = [{ id: 'a' }, { id: 'b' }];
  assert.deepEqual(withNextPage(shown, [{ id: 'b' }, { id: 'c' }]).map((g) => g.id), ['a', 'b', 'c']);
});

test('there are more games to load while fewer are shown than counted', () => {
  assert.equal(hasMore([{ id: 'a' }], 2), true);
  assert.equal(hasMore([{ id: 'a' }, { id: 'b' }], 2), false);
});

test("a lobby's minutes left are rounded up, and none once it has closed", () => {
  const now = Date.parse('2026-12-08T10:00:00Z');
  assert.equal(minutesLeft('2026-12-08T10:14:30Z', now), 15);
  assert.equal(minutesLeft('2026-12-08T10:00:01Z', now), 1);
  assert.equal(minutesLeft('2026-12-08T09:59:00Z', now), 0);
  assert.equal(minutesLeft(null, now), null);
  assert.equal(minutesLeft('not a date', now), null);
});

test("a bottle shows with its vintage when it has one", () => {
  assert.equal(bottleTitle({ name: 'Bin 389', vintage: 2019 }), 'Bin 389 2019');
  assert.equal(bottleTitle({ name: 'Pacific Ale', vintage: null }), 'Pacific Ale');
});
