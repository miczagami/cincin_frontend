// Unit tests: npm run test:unit
// The game history page (#80) lists the games Recent Games does, a page of GET /games/history at a
// time, with "Load more" until the player has seen them all.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_HISTORY, loadMoreHistory } from '../../src/utils/gameHistory.js';

/** A game as GET /games/history sends it, with only the fields these rules read. */
const game = (gameId, status = 'COMPLETED') => ({ gameId, status });

/** A history API holding `games`, newest first, that pages them as the server does; it keeps the pages asked for. */
function historyApi(games) {
  const asked = [];
  const fetchPage = async ({ limit, offset }) => {
    asked.push({ limit, offset });
    return games.slice(offset, offset + limit);
  };
  return { fetchPage, asked };
}

const ids = (history) => history.games.map((g) => g.gameId);

test('the first load lists the first page of finished and expired games', async () => {
  const api = historyApi([game('a'), game('b', 'EXPIRED'), game('c', 'LOBBY'), game('d', 'IN_PROGRESS'), game('e', 'CANCELLED'), game('f')]);

  const history = await loadMoreHistory(NO_HISTORY, api.fetchPage, 20);

  assert.deepEqual(ids(history), ['a', 'b', 'f']);
  assert.deepEqual(api.asked, [{ limit: 20, offset: 0 }]);
});

test('after a full page there are more to load, and the next load lists the page after it', async () => {
  const api = historyApi([game('a'), game('b'), game('c', 'LOBBY'), game('d'), game('e')]);

  const first = await loadMoreHistory(NO_HISTORY, api.fetchPage, 3);
  assert.equal(first.hasMore, true);
  const second = await loadMoreHistory(first, api.fetchPage, 3);

  assert.deepEqual(ids(second), ['a', 'b', 'd', 'e']);
  assert.deepEqual(api.asked, [{ limit: 3, offset: 0 }, { limit: 3, offset: 3 }]);
});

test('a page shorter than asked for is the last: there are no more to load', async () => {
  const api = historyApi([game('a'), game('b'), game('c'), game('d')]);

  const first = await loadMoreHistory(NO_HISTORY, api.fetchPage, 3);
  const last = await loadMoreHistory(first, api.fetchPage, 3);

  assert.deepEqual(ids(last), ['a', 'b', 'c', 'd']);
  assert.equal(last.hasMore, false);
});

// History also holds games in the lobby, in play or cancelled: a page of only those would add
// nothing to the list, so "Load more" would seem to do nothing
test('a load reads on past pages with no finished game, until it lists one', async () => {
  const api = historyApi([game('a', 'LOBBY'), game('b', 'CANCELLED'), game('c', 'IN_PROGRESS'), game('d'), game('e')]);

  const history = await loadMoreHistory(NO_HISTORY, api.fetchPage, 2);

  assert.deepEqual(ids(history), ['d']);
  assert.deepEqual(api.asked, [{ limit: 2, offset: 0 }, { limit: 2, offset: 2 }]);
  assert.equal(history.hasMore, true);
});

test('a load reads on past pages with no finished game, until the history ends', async () => {
  const api = historyApi([game('a', 'LOBBY'), game('b', 'CANCELLED'), game('c', 'IN_PROGRESS')]);

  const history = await loadMoreHistory(NO_HISTORY, api.fetchPage, 2);

  assert.deepEqual(ids(history), []);
  assert.equal(history.hasMore, false);
});

// History pages by position, newest first: a game the player starts meanwhile moves every game
// down one, so the next page starts with the last game already listed
test('a game already listed is not listed again when a newer game has moved the history down', async () => {
  const games = [game('a'), game('b'), game('c'), game('d')];
  const api = historyApi(games);

  const first = await loadMoreHistory(NO_HISTORY, api.fetchPage, 2);
  games.unshift(game('new', 'LOBBY'));
  const second = await loadMoreHistory(first, api.fetchPage, 2);

  assert.deepEqual(ids(second), ['a', 'b', 'c']);
});
