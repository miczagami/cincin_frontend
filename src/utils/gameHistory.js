/**
 * The player's game history (#80), as the game history page loads it: the games Recent Games lists
 * (played to the end, or expired), a page of GET /games/history at a time, newest first. The API
 * filters them by status and pages them by cursor (miczagami/cincin_backend#56), so each page holds
 * only games to list, and a game started or deleted meanwhile neither repeats nor skips one.
 */

/** How many games the page asks GET /games/history for at a time (the API's own default). */
export const HISTORY_PAGE_SIZE = 20;

/** The statuses of the games the page lists, as gameStatus.inRecentGames reads them. */
export const HISTORY_STATUSES = ['COMPLETED', 'EXPIRED'];

/**
 * The history before anything is loaded. `games` are those listed so far; `before` is the cursor
 * of the last of them, where the next page starts; `hasMore` says whether there may be more.
 */
export const NO_HISTORY = { games: [], before: null, hasMore: true };

/**
 * `history` with the next page added, read with `fetchPage({ limit, status, before })`
 * (GET /games/history). A failed read rejects, and `history` stays as it was, to load again.
 */
export async function loadMoreHistory(history, fetchPage, pageSize = HISTORY_PAGE_SIZE) {
  const page = await fetchPage({
    limit: pageSize,
    status: HISTORY_STATUSES,
    ...(history.before && { before: history.before }),
  });
  return {
    games: [...history.games, ...page],
    before: page.at(-1)?.cursor ?? history.before,
    // A page shorter than asked for is the last
    hasMore: page.length >= pageSize,
  };
}
