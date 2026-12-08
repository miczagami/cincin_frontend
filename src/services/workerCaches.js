/**
 * The service worker's runtime caches for CinCin's API, by name. The worker (sw.js) fills them;
 * the page empties them, so a player who leaves takes their API responses with them.
 */
export const WORKER_CACHES = {
  taxonomy: 'taxonomy-cache',
  // No longer filled (#76): earlier versions of the worker kept bottles' tasting notes in it
  bottles: 'bottle-cache',
  profile: 'profile-cache',
  api: 'api-cache',
};

async function deleteCaches(names) {
  // No Cache Storage (an insecure origin such as the dev server over a LAN address): nothing to empty
  if (typeof caches === 'undefined') return;
  await Promise.all(names.map((name) => caches.delete(name)));
}

/** The message the page sends the worker when a player leaves (sw.js). */
export const PLAYER_LEFT = 'PLAYER_LEFT';

/**
 * A player is leaving (logout): empties their caches, and tells the worker not to cache any of
 * their responses still on the way, which would otherwise fill the caches again.
 */
export function clearPlayerCaches() {
  navigator.serviceWorker?.controller?.postMessage({ type: PLAYER_LEFT });
  return deleteCaches([WORKER_CACHES.profile, WORKER_CACHES.api]);
}

// Every tab (or installed app window) a player is signed in in holds this lock, shared; the browser
// lets it go when the tab closes. The tokens are in sessionStorage, which is per tab, so this is
// how a tab that starts signed out tells a closed app (the caches are the last player's, left
// behind) from another tab still signed in (the caches are in use).
const SIGNED_IN_LOCK = 'cin-player-signed-in';
let signedIn = null;

/** This tab has a player signed in: their caches are in use until it closes or they leave. */
export function holdPlayerCaches() {
  if (signedIn || !navigator.locks) return;
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  signedIn = { release };
  navigator.locks.request(SIGNED_IN_LOCK, { mode: 'shared' }, () => held).catch(() => {});
}

/** This tab's player has left (or never got signed in): it no longer keeps their caches in use. */
export function releasePlayerCaches() {
  signedIn?.release();
  signedIn = null;
}

/**
 * Empties the player caches if no tab has a player signed in, as when the last one closed the app
 * without logging out. Left alone while one has: a tab that starts signed out next to it must not
 * take its caches, nor its responses still on the way.
 */
export async function clearLeftPlayerCaches() {
  // Without the Locks API there is no telling: the last player's responses mustn't stay
  if (!navigator.locks) return clearPlayerCaches();
  return navigator.locks.request(SIGNED_IN_LOCK, { mode: 'exclusive', ifAvailable: true }, (lock) => lock && clearPlayerCaches());
}

/** Empties every one of the worker's API caches (Settings' Clear cache). */
export function clearWorkerCaches() {
  return deleteCaches(Object.values(WORKER_CACHES));
}
