/**
 * The games played offline that logging out would lose (#84). Logging out deletes everything kept
 * on the device (deleteOfflineData), games waiting to sync and games in progress included, so a
 * player logging out on purpose gets the chance to sync their games first, and is asked before any
 * are discarded.
 */

import { gamesToSync } from './offlineSync.js';

// How long the sync before logging out may take: after that, the games it hasn't sent yet count as
// ones logging out discards, and the player decides
export const SYNC_BEFORE_LOG_OUT_MS = 15000;

// Wait for `sync` to settle, failed or not, but no longer than `ms`
function syncAtMost(sync, ms) {
  let timer;
  return Promise.race([sync.catch(() => {}), new Promise((resolve) => { timer = setTimeout(resolve, ms); })])
    .finally(() => clearTimeout(timer));
}

/**
 * Before `hostId` logs out on purpose: syncs their games waiting on the device if it is online, then
 * resolves to how many games logging out would discard. That is every game still waiting to sync
 * (another player's too, left on the device before), and every game in progress. A game the server
 * refused never syncs, so it doesn't count.
 *
 * `device` reads and syncs the games kept on the device: `online()`, `waiting()` (the games waiting
 * to sync), `inProgress()` (the games in progress), and `sync(games, signedInId)`.
 *
 * If the device's storage can't be read, it resolves to 0: there is nothing logging out could keep.
 */
export async function gamesLogOutDiscards(hostId, device, { syncWithin = SYNC_BEFORE_LOG_OUT_MS } = {}) {
  try {
    if (device.online()) {
      const theirs = gamesToSync(await device.waiting(), new Set(), hostId);
      // A sync that fails or takes too long leaves its games waiting: they count below
      if (theirs.length) await syncAtMost(device.sync(theirs, () => hostId), syncWithin);
    }
    return (await device.waiting()).length + (await device.inProgress()).length;
  } catch {
    return 0;
  }
}
