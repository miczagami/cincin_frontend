/**
 * A game's status as the API sends it, and as the app shows it. The app shows every game that has
 * finished as ENDED: one played to its end (COMPLETED), or one the server expired, as nobody played
 * it for 30 minutes (EXPIRED, miczagami/cincin_backend#36).
 */

/** The app's status for the API's `status`. */
export const toStatus = (s) => (s === 'COMPLETED' || s === 'ABANDONED' || s === 'EXPIRED' ? 'ENDED' : s);
