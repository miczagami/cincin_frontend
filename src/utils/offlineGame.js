/**
 * Offline Game Engine — Phase 2 (Priority 5 update: DB_VERSION 3)
 * Spec ref: Section 2.7 (Offline Behaviour)
 *
 * Priority 5 changes:
 * - DB_VERSION bumped from 2 to 3 to add 'cached-data' store used by
 *   offlineDataCache.js for Palate Profile caching.
 * - All existing functionality preserved exactly as Phase 2 implemented it.
 * - The new store is created in onupgradeneeded; existing data is not affected.
 *
 * - IndexedDB bottle cache with LRU eviction (50 bottles)
 * - Pending offline game queue
 * - Offline games in progress, one per host (#74: DB_VERSION 4)
 * - OfflineGameEngine class for pass-the-phone without network
 * - Priority 14: the flavour wheel's tree per drink and mode (cacheWheel), in 'cached-data', so the
 *   wheel works with no connection; and guesses picked on it, scored by their node
 * - #76 (DB_VERSION 5): bottles keep their tasting notes sealed (noteSeal.js), with a key per player
 *   kept in 'note-keys'; bottles saved before, their notes in plain text, go as the device upgrades
 */

import { withinGameLimits, DEFAULT_ROUNDS, DEFAULT_GUESS_TIMER } from './gameLimits.js';
import { appSettings } from '../context/appConfigStore.js';
import { matchWheelPick } from './wheelTree.js';
import {
  newNoteKey, sealBottle, openBottle, notesUnsealed,
} from './noteSeal.js';

const DB_NAME = 'cincin-offline';
const DB_VERSION = 5; // #76: bumped from 4 to add 'note-keys', and drop bottles saved with plain notes
const BOTTLE_STORE = 'bottles';
const PENDING_GAMES_STORE = 'pending-games';
const CACHED_DATA_STORE = 'cached-data'; // Priority 5: new store
// Apart from the pending games, so that a sync, which sends those, never sends a game still played
const GAMES_IN_PROGRESS_STORE = 'games-in-progress';
// Each player's key that their bottles' notes are sealed with (#76), by their user ID
const NOTE_KEYS_STORE = 'note-keys';
const MAX_CACHED_BOTTLES = 50;

// The page's one connection to the database, once open: each call shares it. Until then, the
// request to open it
let connection = null;
let opening = null;

// From a player leaving (deleteOfflineData) until the next one signs in (reopenOfflineData), the
// database stays shut: a call still on its way from the player who left (a profile fetched just
// before Log Out, say) would otherwise make it again, with their data in it (#84)
let shut = false;
const SHUT = 'Signed out: nothing is kept on this device';

const BLOCKED = "Another tab of the app holds the device's storage at an older version";
// How long an open may take before it is taken to be held up by such a tab: only the first open
// queued is told it is blocked, and one queued behind it (a page reloaded, say) is told nothing
const BLOCKED_AFTER_MS = 2000;

// offlineDataCache.js opens the same database with this, so both always ask for the same version.
// Other tabs of the app share the database too. This page closes its connection as soon as a newer
// version of the app asks to upgrade it. While a tab of an older version holds the database at a
// version this one has to upgrade, each call fails, for its caller to handle as any failure to read
// or write: the open waits for that tab to close, and every call after shares it.
export function openDB() {
  if (shut) return Promise.reject(new Error(SHUT));
  if (connection) return Promise.resolve(connection);
  opening ||= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      // Saved before #76, each bottle has its notes in plain text: gone, game setup saves it again
      if (e.oldVersion < 5 && db.objectStoreNames.contains(BOTTLE_STORE)) {
        e.target.transaction.objectStore(BOTTLE_STORE).clear();
      }
      if (!db.objectStoreNames.contains(BOTTLE_STORE)) {
        const store = db.createObjectStore(BOTTLE_STORE, { keyPath: 'id' });
        store.createIndex('lastUsed', 'lastUsed');
      }
      if (!db.objectStoreNames.contains(PENDING_GAMES_STORE)) {
        db.createObjectStore(PENDING_GAMES_STORE, { keyPath: 'localId' });
      }
      // Priority 5: Add cached-data store for profile/history offline caching
      if (!db.objectStoreNames.contains(CACHED_DATA_STORE)) {
        db.createObjectStore(CACHED_DATA_STORE, { keyPath: 'key' });
      }
      // One game in progress per host: keeping another replaces it
      if (!db.objectStoreNames.contains(GAMES_IN_PROGRESS_STORE)) {
        db.createObjectStore(GAMES_IN_PROGRESS_STORE, { keyPath: 'hostId' });
      }
      if (!db.objectStoreNames.contains(NOTE_KEYS_STORE)) {
        db.createObjectStore(NOTE_KEYS_STORE, { keyPath: 'userId' });
      }
    };
    // Another open asked for meanwhile would only queue behind this one: until it opens, each call
    // is given this one, failed
    const heldUp = () => reject(new Error(BLOCKED));
    request.onblocked = heldUp;
    const waiting = setTimeout(heldUp, BLOCKED_AFTER_MS);
    request.onsuccess = () => {
      clearTimeout(waiting);
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        if (connection === db) connection = null;
      };
      connection = db;
      opening = null;
      resolve(db);
      sealGamesKeptBeforeSealing().catch(() => { /* left for the next time it opens, or its resume */ });
    };
    request.onerror = () => {
      clearTimeout(waiting);
      opening = null;
      reject(request.error);
    };
  });
  return opening;
}

// Resolves once `tx` has written all it was given to the device; rejects if it was abandoned, as it
// is when any of its writes fails (the disk full, say), and then nothing it was given is kept
function committed(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error('The device could not save it'));
  });
}

// ── Leaving the device (#84) ──

/**
 * A player is leaving the device (logging out): delete the database, and everything kept in it for
 * them (bottles, games waiting to sync, games in progress, their profile and history), so the next
 * player on the device gets none of it. The database stays shut until a player signs in again.
 *
 * Another tab of the app closes its connection when the deletion asks it to (onversionchange). Held
 * up for longer by a tab of an older version, this rejects, and the deletion goes ahead once that
 * tab closes.
 */
export function deleteOfflineData() {
  shut = true;
  connection?.close();
  connection = null;
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    const waiting = setTimeout(() => reject(new Error(BLOCKED)), BLOCKED_AFTER_MS);
    request.onsuccess = () => { clearTimeout(waiting); resolve(); };
    request.onerror = () => { clearTimeout(waiting); reject(request.error); };
  });
}

/** A player is signing in: the database opens again, for them. */
export function reopenOfflineData() {
  shut = false;
}

/**
 * The game in progress `current`, as the device now keeps it, with `bottle` (its bottle sealed) in
 * place of its own: null if it is no longer `sealedFrom`, the game as it was read to seal (gone, or
 * kept again since, by another tab say). keptAt stays, as it is still the game as it was kept.
 */
export function withSealedBottle(current, sealedFrom, bottle) {
  if (current?.keptAt !== sealedFrom.keptAt) return null;
  return { ...current, game: { ...current.game, bottle } };
}

/**
 * An earlier version of the app kept games in progress with their bottle's notes in plain text
 * (before #76): each is sealed with its host's key, in place, as the device's storage opens, so none
 * waits to be resumed with its notes readable. One played on or gone meanwhile (another tab) is left
 * as it now is (withSealedBottle).
 */
async function sealGamesKeptBeforeSealing() {
  const unsealed = (await getGamesInProgress()).filter((kept) => notesUnsealed(kept.game?.bottle));
  for (const kept of unsealed) {
    const bottle = await sealBottle(await noteKeyFor(kept.hostId), kept.game.bottle);
    const db = await openDB();
    const tx = db.transaction(GAMES_IN_PROGRESS_STORE, 'readwrite');
    const store = tx.objectStore(GAMES_IN_PROGRESS_STORE);
    const req = store.get(kept.hostId);
    req.onsuccess = () => {
      const sealed = withSealedBottle(req.result, kept, bottle);
      if (sealed) store.put(sealed);
    };
    await committed(tx);
  }
}

/** Every offline game kept in progress on this device, whoever hosts it. */
export async function getGamesInProgress() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(GAMES_IN_PROGRESS_STORE, 'readonly').objectStore(GAMES_IN_PROGRESS_STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

// ── Note keys (#76) ──

/**
 * The key `userId`'s bottles' notes are sealed with (noteSeal.js), made the first time they need
 * one. Kept on the device, so offline play has it; it goes with everything else as a player leaves
 * (deleteOfflineData). Two calls at once, from two tabs say, get the same key: the one kept first.
 */
export async function noteKeyFor(userId) {
  // Made before the transaction, which would otherwise end while the key is made
  const made = await newNoteKey();
  const db = await openDB();
  const tx = db.transaction(NOTE_KEYS_STORE, 'readwrite');
  const store = tx.objectStore(NOTE_KEYS_STORE);
  const key = await new Promise((resolve, reject) => {
    const req = store.get(userId);
    req.onsuccess = () => {
      if (req.result) return resolve(req.result.key);
      store.put({ userId, key: made });
      return resolve(made);
    };
    req.onerror = () => reject(req.error);
  });
  await committed(tx);
  return key;
}

// ── Bottle Cache ──

/** Keep `bottleData` (offlinePlay.js offlineBottle's) for `userId` to play offline, its notes sealed with their key (#76). */
export async function cacheBottle(bottleData, userId) {
  const kept = await sealBottle(await noteKeyFor(userId), bottleData);
  const db = await openDB();
  const tx = db.transaction(BOTTLE_STORE, 'readwrite');
  tx.objectStore(BOTTLE_STORE).put({ ...kept, lastUsed: Date.now(), cachedAt: Date.now() });
  await evictOldBottles(db);
}

/**
 * The bottle `bottleId` saved on the device, with its notes opened with `userId`'s key, to play
 * offline (#76); null if it isn't saved. Rejects if it was saved for another player (in another tab).
 */
export async function openCachedBottle(bottleId, userId) {
  const db = await openDB();
  const kept = await new Promise((resolve, reject) => {
    const tx = db.transaction(BOTTLE_STORE, 'readwrite');
    const store = tx.objectStore(BOTTLE_STORE);
    const req = store.get(bottleId);
    req.onsuccess = () => {
      const bottle = req.result;
      if (bottle) { bottle.lastUsed = Date.now(); store.put(bottle); }
      resolve(bottle || null);
    };
    req.onerror = () => reject(req.error);
  });
  if (!kept) return null;
  return openBottle(await noteKeyFor(userId), kept);
}

export async function getCachedBottles() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(BOTTLE_STORE, 'readonly').objectStore(BOTTLE_STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function removeCachedBottle(bottleId) {
  const db = await openDB();
  db.transaction(BOTTLE_STORE, 'readwrite').objectStore(BOTTLE_STORE).delete(bottleId);
}

export async function clearBottleCache() {
  const db = await openDB();
  db.transaction(BOTTLE_STORE, 'readwrite').objectStore(BOTTLE_STORE).clear();
}

async function evictOldBottles(db) {
  return new Promise((resolve) => {
    const tx = db.transaction(BOTTLE_STORE, 'readwrite');
    const store = tx.objectStore(BOTTLE_STORE);
    const countReq = store.count();
    countReq.onsuccess = () => {
      if (countReq.result <= MAX_CACHED_BOTTLES) return resolve();
      const toRemove = countReq.result - MAX_CACHED_BOTTLES;
      let removed = 0;
      const cursor = store.index('lastUsed').openCursor();
      cursor.onsuccess = (e) => {
        const c = e.target.result;
        if (c && removed < toRemove) { store.delete(c.primaryKey); removed++; c.continue(); }
        else resolve();
      };
    };
  });
}

// ── Pending Offline Games ──

// Whoever listens for each game saved on the device (onOfflineGameSaved), and each the server refused
// (onOfflineGameRefused)
const savedListeners = new Set();
const refusedListeners = new Set();

/**
 * Call `listener` each time a game played offline has been saved on the device: a sync can then send
 * it, as the device may be online (back online during the game, or the server unreachable though it
 * was online all along). Returns a function that stops listening.
 */
export function onOfflineGameSaved(listener) {
  savedListeners.add(listener);
  return () => savedListeners.delete(listener);
}

/**
 * Call `listener` each time a sync has marked a game the server refused: the games shown as not
 * synced change. Returns a function that stops listening.
 */
export function onOfflineGameRefused(listener) {
  refusedListeners.add(listener);
  return () => refusedListeners.delete(listener);
}

// Keep the finished game `gameData` to sync. Its host's game in progress, which it was, goes in the
// same write: kept or not, a game is never both in progress and waiting to sync
export async function saveOfflineGame(gameData) {
  const db = await openDB();
  const entry = {
    ...gameData,
    localId: `offline-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
    synced: false,
  };
  const tx = db.transaction([PENDING_GAMES_STORE, GAMES_IN_PROGRESS_STORE], 'readwrite');
  tx.objectStore(PENDING_GAMES_STORE).put(entry);
  tx.objectStore(GAMES_IN_PROGRESS_STORE).delete(gameData.hostId);
  await committed(tx);
  savedListeners.forEach((listener) => listener(entry.localId));
  return entry.localId;
}

// A game the server refused (offlineSync.js) is never sent again, but kept on the device: it is the
// player's game, and the server keeps of it only the payload each sync sends (every sync's, refused
// or not)
export function isWaitingToSync(game) {
  return !game.synced && !game.refused;
}

export async function getPendingGames() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(PENDING_GAMES_STORE, 'readonly').objectStore(PENDING_GAMES_STORE).getAll();
    req.onsuccess = () => resolve((req.result || []).filter(isWaitingToSync));
    req.onerror = () => reject(req.error);
  });
}

// The games `hostId` played offline that the server refused: they never sync, and the player is shown them
export async function getRefusedGames(hostId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(PENDING_GAMES_STORE, 'readonly').objectStore(PENDING_GAMES_STORE).getAll();
    req.onsuccess = () => resolve((req.result || []).filter((game) => game.refused && game.hostId === hostId));
    req.onerror = () => reject(req.error);
  });
}

// Remove from the device for good the game `localId`, one the server refused that the player dismissed
// (#75): it never syncs, so kept it would only add to the games listed as not synced
export async function dismissRefusedGame(localId) {
  const db = await openDB();
  const tx = db.transaction(PENDING_GAMES_STORE, 'readwrite');
  tx.objectStore(PENDING_GAMES_STORE).delete(localId);
  await committed(tx);
}

// Set `fields` on the game `localId` in the offline queue. Resolves without waiting for the write to
// commit: a read begun after it still sees it, and a mark the device loses leaves the game waiting,
// for the next sync to mark by the server's answer again (it knows a game it synced by its localId)
async function updatePendingGame(localId, fields) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PENDING_GAMES_STORE, 'readwrite');
    const store = tx.objectStore(PENDING_GAMES_STORE);
    const req = store.get(localId);
    req.onsuccess = () => {
      const game = req.result;
      if (game) store.put({ ...game, ...fields });
      resolve();
    };
    req.onerror = () => reject(req.error);
  });
}

export function markGameSynced(localId) {
  return updatePendingGame(localId, { synced: true, syncedAt: Date.now() });
}

export async function markGameRefused(localId) {
  await updatePendingGame(localId, { refused: true, refusedAt: Date.now() });
  refusedListeners.forEach((listener) => listener(localId));
}

export async function clearSyncedGames() {
  const db = await openDB();
  const tx = db.transaction(PENDING_GAMES_STORE, 'readwrite');
  const store = tx.objectStore(PENDING_GAMES_STORE);
  const req = store.getAll();
  return new Promise((resolve) => {
    req.onsuccess = () => {
      (req.result || []).forEach((g) => { if (g.synced) store.delete(g.localId); });
      resolve();
    };
  });
}

// ── Offline Games In Progress (#74) ──

/** Keep `kept` (offlinePlay.js's gameInProgress) as its host's game in progress, in place of any before. */
export async function keepGameInProgress(kept) {
  const db = await openDB();
  const tx = db.transaction(GAMES_IN_PROGRESS_STORE, 'readwrite');
  tx.objectStore(GAMES_IN_PROGRESS_STORE).put({ ...kept, keptAt: Date.now() });
  await committed(tx);
}

/** The offline game `hostId` left in progress on this device, or null. */
export async function getGameInProgress(hostId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(GAMES_IN_PROGRESS_STORE, 'readonly').objectStore(GAMES_IN_PROGRESS_STORE).get(hostId);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

/** Forget the offline game `hostId` left in progress: it never syncs. */
export async function discardGameInProgress(hostId) {
  const db = await openDB();
  const tx = db.transaction(GAMES_IN_PROGRESS_STORE, 'readwrite');
  tx.objectStore(GAMES_IN_PROGRESS_STORE).delete(hostId);
  await committed(tx);
}

// ── Flavour wheel trees (Priority 14) ──
// Kept beside the bottles, when a bottle is saved for offline play, so a game of it can be guessed
// on the wheel with no connection. One per drink and mode, replaced each time it is fetched.

const wheelKey = (drink, mode) => `wheel:${drink}:${mode || 'ALL'}`;

/** Keep `tree` (GET /api/taxonomy/wheel's) as the wheel of `drink` in `mode` (null: every mode). */
export async function cacheWheel(drink, mode, tree) {
  const db = await openDB();
  const tx = db.transaction(CACHED_DATA_STORE, 'readwrite');
  tx.objectStore(CACHED_DATA_STORE).put({ key: wheelKey(drink, mode), data: tree, cachedAt: Date.now() });
  await committed(tx);
}

/** The wheel kept for `drink` in `mode`, else the one kept for every mode, else null. */
export async function getCachedWheel(drink, mode = null) {
  const db = await openDB();
  const read = (key) => new Promise((resolve, reject) => {
    const req = db.transaction(CACHED_DATA_STORE, 'readonly').objectStore(CACHED_DATA_STORE).get(key);
    req.onsuccess = () => resolve(req.result?.data || null);
    req.onerror = () => reject(req.error);
  });
  return (mode && (await read(wheelKey(drink, mode)))) || read(wheelKey(drink, null));
}

// ── Offline Game Engine ──

export class OfflineGameEngine {
  constructor({ bottle, players, config }) {
    this.bottle = bottle;
    this.players = players.map((p, i) => ({
      ...p, order: i, score: 0, status: 'ACTIVE', guesses: [],
    }));
    this.config = withinGameLimits({
      mode: 'PARALLEL', maxRounds: DEFAULT_ROUNDS, roundTimerSecs: DEFAULT_GUESS_TIMER, optOutTiming: 'START_OF_ROUND', tasteMode: 'CASUAL', ...config,
    }, appSettings());
    this.round = 1;
    this.turnIndex = 0;
    this.claimedNotes = new Set();
    this.status = 'IN_PROGRESS';
    this.history = [];
  }

  /**
   * The game as it stands, as plain data the device can keep (#74): restore() makes the same game
   * of it, to carry on where it was. A copy, so turns played after it was taken don't change it.
   * Copied through JSON, as the game is plain data: structuredClone is missing before Safari 15.4.
   *
   * The bottle is kept with its notes sealed only (#76: noteSeal.js), as it was saved on the device:
   * restore() is given them opened again.
   */
  toSaved() {
    const { tastingNotes, ...bottle } = this.bottle;
    return JSON.parse(JSON.stringify({
      bottle,
      players: this.players,
      config: this.config,
      round: this.round,
      turnIndex: this.turnIndex,
      claimedNotes: [...this.claimedNotes],
      history: this.history,
    }));
  }

  /** The game `saved` (one toSaved() took), to carry on playing, with its bottle's `tastingNotes` opened. */
  static restore(saved, tastingNotes) {
    const game = new OfflineGameEngine({ bottle: { ...saved.bottle, tastingNotes }, players: [], config: saved.config });
    Object.assign(game, {
      players: saved.players,
      round: saved.round,
      turnIndex: saved.turnIndex,
      claimedNotes: new Set(saved.claimedNotes),
      history: saved.history,
    });
    return game;
  }

  get currentPlayer() { return this.players[this.turnIndex] || null; }
  get activePlayers() { return this.players.filter((p) => p.status === 'ACTIVE'); }

  /**
   * The current player's guess: `guessText` typed, or a node picked on the flavour wheel (`pick`,
   * wheelPick's), which is judged by its node alone, as the server judges it, and synced with it.
   */
  submitGuess(guessText, pick = null) {
    const player = this.currentPlayer;
    if (!player || player.status !== 'ACTIVE') return null;

    const match = pick ? this.findWheelMatch(pick) : this.findMatch(guessText);
    const isCorrect = !!match;
    const isSpecific = match?.isSpecific || false;

    let points = 0;
    if (isCorrect) {
      const isProducer = match.sourceTier === 'PRODUCER';
      points = isSpecific ? (isProducer ? 3 : 2) : (isProducer ? 2 : 1);
      this.claimedNotes.add(match.noteId);
    } else {
      points = -1;
    }

    player.score += points;
    const result = {
      guessText, isCorrect, isSpecific, points,
      matchedNote: match?.note || null,
      round: this.round,
      playerIndex: this.turnIndex,
      ...(pick && { flavourNodeId: pick.id }),
    };

    player.guesses.push(result);
    this.history.push(result);
    return result;
  }

  // The player whose turn it is opts out (locks their score) in place of guessing
  optOut() {
    const player = this.currentPlayer;
    if (!player || player.status !== 'ACTIVE') return false;
    player.status = 'OPTED_OUT';
    this.history.push({ optOut: true, round: this.round, playerIndex: this.turnIndex });
    return true;
  }

  advanceTurn() {
    if (this.checkGameEnd()) { this.status = 'ENDED'; return false; }

    // Move to next active player
    let attempts = 0;
    do {
      this.turnIndex = (this.turnIndex + 1) % this.players.length;
      attempts++;
      if (this.turnIndex === 0) this.round++;
    } while (this.players[this.turnIndex].status !== 'ACTIVE' && attempts < this.players.length * 2);

    if (this.checkGameEnd()) { this.status = 'ENDED'; return false; }
    return true;
  }

  checkGameEnd() {
    if (this.activePlayers.length === 0) return true;
    if (this.round > this.config.maxRounds) return true;
    // Check if all notes are claimed (in competitive mode)
    if (this.config.mode === 'COMPETITIVE' && this.bottle?.tastingNotes) {
      const totalNotes = this.bottle.tastingNotes.length;
      if (this.claimedNotes.size >= totalNotes) return true;
    }
    return false;
  }

  // The note a wheel pick finds among those still to find
  findWheelMatch(pick) {
    const notes = (this.bottle?.tastingNotes || [])
      .filter((note) => !(this.config.mode === 'COMPETITIVE' && this.claimedNotes.has(note.id)));
    const found = matchWheelPick(pick, notes);
    return found && { noteId: found.note.id, note: found.note.note, isSpecific: found.isSpecific, sourceTier: found.note.sourceTier };
  }

  findMatch(guessText) {
    if (!this.bottle?.tastingNotes || !guessText) return null;
    const normalised = guessText.trim().toLowerCase();

    for (const note of this.bottle.tastingNotes) {
      // Skip claimed notes in competitive mode
      if (this.config.mode === 'COMPETITIVE' && this.claimedNotes.has(note.id)) continue;

      // Exact match on specific note
      if (note.note.toLowerCase() === normalised) {
        return { noteId: note.id, note: note.note, isSpecific: true, sourceTier: note.sourceTier };
      }

      // Match on generic category
      if (note.genericNote && note.genericNote.toLowerCase() === normalised) {
        return { noteId: note.id, note: note.note, isSpecific: false, sourceTier: note.sourceTier };
      }
    }

    return null;
  }

  getResults() {
    return {
      players: this.players.map((p) => ({
        ...p,
        accuracy: p.guesses.length > 0
          ? Math.round((p.guesses.filter((g) => g.isCorrect).length / p.guesses.length) * 100)
          : 0,
      })).sort((a, b) => b.score - a.score),
      rounds: this.round,
      totalGuesses: this.history.filter((entry) => !entry.optOut).length,
      bottle: this.bottle,
    };
  }

  toSyncPayload() {
    return {
      bottleId: this.bottle.id,
      mode: this.config.mode,
      roundTimerSecs: this.config.roundTimerSecs,
      maxRounds: this.config.maxRounds,
      tasteMode: this.config.tasteMode,
      guestPlayerNames: this.players.filter((p) => p.isGuest).map((p) => p.name),
      rounds: this.buildRoundsPayload(),
      endReason: 'HOST_ENDED',
    };
  }

  // Each round's turns in the order they were played: a guess, or a player opting out in its place
  // ({ optOut: true }), which the server replays where it was made. The server makes the guests
  // only when it syncs, so the app can't know their IDs: a guest's turn names them by their place in
  // guestPlayerNames (guestIndex), and the host's has none.
  buildRoundsPayload() {
    const guests = this.players.filter((p) => p.isGuest);
    const rounds = {};
    for (const entry of this.history) {
      if (!rounds[entry.round]) rounds[entry.round] = { guesses: [] };
      const player = this.players[entry.playerIndex];
      rounds[entry.round].guesses.push({
        ...(entry.optOut ? { optOut: true } : { guessText: entry.guessText }),
        ...(entry.flavourNodeId && { flavourNodeId: entry.flavourNodeId }),
        ...(player?.isGuest && { guestIndex: guests.indexOf(player) }),
      });
    }
    return Object.values(rounds);
  }
}
