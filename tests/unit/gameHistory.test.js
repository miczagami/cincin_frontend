// Unit tests: npm run test:unit
// The game history page (#80) lists the games Recent Games does (played to the end, or expired), a
// page of GET /games/history at a time, with "Load more" until the player has seen them all. The API
// filters them and pages by cursor (miczagami/cincin_backend#56).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_HISTORY, HISTORY_STATUSES, loadMoreHistory } from '../../src/utils/gameHistory.js';

/** A game as GET /games/history sends it, with only the fields these rules read. */
const game = (gameId, status = 'COMPLETED') => ({ gameId, status, cursor: `cursor-${gameId}` });

/**
 * A history API holding `games`, newest first, that filters and pages them as the server does:
 * only the statuses asked, after the game whose cursor is `before`. It keeps the requests made.
 */
function historyApi(games) {
  const asked = [];
  const fetchPage = async (params) => {
    asked.push(params);
    const { limit, status, before } = params;
    const kept = games.filter((g) => status.includes(g.status));
    const from = before ? kept.findIndex((g) => g.cursor === before) + 1 : 0;
    return kept.slice(from, from + limit);
  };
  return { fetchPage, asked };
}

const ids = (history) => history.games.map((g) => g.gameId);

test('the first load asks for the first page of finished and expired games', async () => {
  const api = historyApi([game('a'), game('b', 'EXPIRED'), game('c', 'LOBBY'), game('d', 'IN_PROGRESS'), game('e', 'CANCELLED'), game('f')]);

  const history = await loadMoreHistory(NO_HISTORY, api.fetchPage, 20);

  assert.deepEqual(HISTORY_STATUSES, ['COMPLETED', 'EXPIRED']);
  assert.deepEqual(ids(history), ['a', 'b', 'f']);
  assert.deepEqual(api.asked, [{ limit: 20, status: ['COMPLETED', 'EXPIRED'] }]);
});

test('after a full page there are more to load, and the next load asks for the games after its last', async () => {
  const api = historyApi([game('a'), game('b'), game('c', 'LOBBY'), game('d'), game('e')]);

  const first = await loadMoreHistory(NO_HISTORY, api.fetchPage, 3);
  assert.equal(first.hasMore, true);
  const second = await loadMoreHistory(first, api.fetchPage, 3);

  assert.deepEqual(ids(second), ['a', 'b', 'd', 'e']);
  assert.deepEqual(api.asked.map(({ before }) => before), [undefined, 'cursor-d']);
});

test('a page shorter than asked for is the last: there are no more to load', async () => {
  const api = historyApi([game('a'), game('b'), game('c'), game('d')]);

  const first = await loadMoreHistory(NO_HISTORY, api.fetchPage, 3);
  const last = await loadMoreHistory(first, api.fetchPage, 3);

  assert.deepEqual(ids(last), ['a', 'b', 'c', 'd']);
  assert.equal(last.hasMore, false);
});

test('a full last page leaves one more load, which finds nothing and ends the history', async () => {
  const api = historyApi([game('a'), game('b')]);

  const first = await loadMoreHistory(NO_HISTORY, api.fetchPage, 2);
  const end = await loadMoreHistory(first, api.fetchPage, 2);

  assert.deepEqual(ids(end), ['a', 'b']);
  assert.equal(end.hasMore, false);
});

// The cursor is a game's own place in the history, so a game started meanwhile moves nothing
test('a game the player starts meanwhile neither repeats nor skips a game on the next page', async () => {
  const games = [game('a'), game('b'), game('c'), game('d')];
  const api = historyApi(games);

  const first = await loadMoreHistory(NO_HISTORY, api.fetchPage, 2);
  games.unshift(game('new'));
  const second = await loadMoreHistory(first, api.fetchPage, 2);

  assert.deepEqual(ids(second), ['a', 'b', 'c', 'd']);
});
