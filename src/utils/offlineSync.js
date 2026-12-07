/**
 * Syncing the games played offline that wait on this device (miczagami/cincin_backend#32).
 */

import { consentErrorOf } from './consents.js';

// The server answers a game it can never take, however often it is sent (one its rules refuse to
// replay, or one that isn't valid), with 422 or 400; anything else that fails may go next time
const REFUSED = new Set([400, 422]);

// How the server answered a game's sync: 'synced', 'refused' or 'failed'
async function syncOne(game, send) {
  try {
    await send(game);
    return 'synced';
  } catch (err) {
    const status = err?.response?.status;
    // Turned away until the player agrees to the current documents (backend#40): not saved, so it
    // goes again once they have. Every other conflict means the game was synced already (from
    // another tab, say)
    if (consentErrorOf(err)) return 'failed';
    if (status === 409) return 'synced';
    return REFUSED.has(status) ? 'refused' : 'failed';
  }
}

/**
 * Sync each game in turn with `send`, marking each by how the server answered: synced, refused
 * (never sent again), or neither, left waiting to be tried again at the next sync. Resolves to how
 * many synced, how many the server refused, and how many failed.
 *
 * The server makes a synced game the signed-in player's, and each game is sent with whoever is
 * signed in then (`signedInId`): once that is no longer the game's host, the sync stops, and the
 * games left wait for their host to sign in again.
 */
export async function syncOfflineGames(games, { send, markSynced, markRefused, signedInId }) {
  const counts = { synced: 0, refused: 0, errors: 0 };
  for (const game of games) {
    if (signedInId() !== game.hostId) break;
    const outcome = await syncOne(game, send);
    if (outcome === 'synced') {
      await markSynced(game.localId);
      counts.synced++;
    } else if (outcome === 'refused') {
      await markRefused(game.localId);
      counts.refused++;
    } else {
      counts.errors++;
    }
  }
  return counts;
}

/**
 * The waiting games a sync sends: each one the signed-in player (`hostId`) hosted, no sync under way
 * is sending (its localId in `inFlight`: from another tab, or a reconnect while a sync runs) and not
 * marked synced. None while every waiting game is being sent already. The server makes a synced game
 * the signed-in player's, so on a shared device another player's game waits for them.
 */
export function gamesToSync(waiting, inFlight, hostId) {
  return waiting.filter((game) => game.hostId === hostId && !inFlight.has(game.localId) && !game.synced);
}
/**
 * What the player is shown when a sync that came to `counts` (syncOfflineGames's) ends: an error
 * when a game failed, or was refused (it never syncs, though it stays on the device), else success.
 */
export function syncStatusAfter(counts) {
  return counts.errors > 0 || counts.refused > 0 ? 'error' : 'success';
}

const games = (count) => (count === 1 ? 'A game' : `${count} games`);

/**
 * The toast a sync that came to `counts` ends with, or null: the player hears of a game the server
 * refused (it never syncs, and stays listed on Home as not synced) and of games added to their
 * history. A game that failed is tried again at the next sync, so it goes without a word.
 */
export function syncNotice(counts) {
  if (counts.refused > 0) {
    return { type: 'error', message: `${games(counts.refused)} played offline couldn't be added to your history.` };
  }
  if (counts.synced > 0) {
    return { type: 'success', message: `${games(counts.synced)} played offline ${counts.synced === 1 ? 'is' : 'are'} now in your history.` };
  }
  return null;
}
