/**
 * Syncing the games played offline that wait on this device (miczagami/cincin_backend#32).
 */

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
    // A conflict: the game was synced already (from another tab, say)
    if (status === 409) return 'synced';
    return REFUSED.has(status) ? 'refused' : 'failed';
  }
}

/**
 * Sync each game in turn with `send`, marking each by how the server answered: synced, refused
 * (never sent again), or neither, left waiting to be tried again at the next sync. Resolves to how
 * many synced, how many the server refused, and how many failed.
 */
export async function syncOfflineGames(games, { send, markSynced, markRefused }) {
  const counts = { synced: 0, refused: 0, errors: 0 };
  for (const game of games) {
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
