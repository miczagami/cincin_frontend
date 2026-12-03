/**
 * A game's status as the API sends it, and as the app shows it. The app shows every game that has
 * finished as ENDED: one played to its end (COMPLETED), or one the server expired, as nobody played
 * it for 30 minutes (EXPIRED, miczagami/cincin_backend#36).
 */

/** Whether the API's `status` is that of a game the server expired: it ended without results. */
export const isExpired = (s) => s === 'EXPIRED';

/**
 * Whether Recent Games lists a game with the API's `status`: one played to its end, or one the server
 * expired (marked so). Never one still in the lobby or being played, nor one cancelled.
 */
export const inRecentGames = (s) => s === 'COMPLETED' || isExpired(s);

/** The app's status for the API's `status`. */
export const toStatus = (s) => (s === 'COMPLETED' || s === 'ABANDONED' || isExpired(s) ? 'ENDED' : s);

/** What the results page shows and offers for a game that ended with the API's `status`. */
export function resultsOffer(status) {
  if (isExpired(status)) {
    // The server expired it (no results, scores or awards): its share link is refused, and a club
    // takes only completed games
    return {
      notice: 'This game expired: nobody played for 30 minutes, so it ended without results.',
      showResults: false,
      canShare: false,
      canTagToClub: false,
    };
  }
  return { notice: null, showResults: true, canShare: true, canTagToClub: true };
}
