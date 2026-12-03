/**
 * The player's game history (#80), as the game history page loads it: the games Recent Games lists
 * (inRecentGames: played to the end, or expired), a page of GET /games/history at a time, newest first.
 */
import { inRecentGames } from './gameStatus.js';

/** How many games the page asks GET /games/history for at a time (the API's own default). */
export const HISTORY_PAGE_SIZE = 20;

/**
 * The history before anything is loaded. `games` are those listed so far; `next` is the offset of
 * the next page to ask for; `hasMore` says whether there may be more.
 */
export const NO_HISTORY = { games: [], next: 0, hasMore: true };

/** `history` with the next page of GET /games/history added. */
function addPage(history, page, pageSize) {
  // The API pages by position: a game started since the last page moves every game down one, so a
  // page can start with games already listed
  const listed = new Set(history.games.map((g) => g.gameId));
  return {
    games: [...history.games, ...page.filter((g) => inRecentGames(g.status) && !listed.has(g.gameId))],
    next: history.next + page.length,
    // A page shorter than asked for is the last
    hasMore: page.length >= pageSize,
  };
}

/**
 * `history` with the next games added, read with `fetchPage({ limit, offset })` (GET /games/history).
 * Reads on while pages hold no game to list (only games in the lobby, in play or cancelled), so a
 * load adds at least one game unless the history has ended. A failed read rejects, and `history`
 * stays as it was, to load again.
 */
export async function loadMoreHistory(history, fetchPage, pageSize = HISTORY_PAGE_SIZE) {
  let loaded = history;
  do {
    const page = await fetchPage({ limit: pageSize, offset: loaded.next });
    loaded = addPage(loaded, page, pageSize);
  } while (loaded.hasMore && loaded.games.length === history.games.length);
  return loaded;
}
