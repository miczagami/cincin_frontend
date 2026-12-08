/**
 * A bottle's tasting notes, sealed for keeping on the device (#76): the bottle cache (offlineGame.js)
 * and a game in progress keep them only sealed, so they can't be read from the device's storage
 * (DevTools, a browser extension) before the game is played. The game opens them as it starts.
 *
 * AES-GCM, with a key the app can use but never read out (non-extractable), kept on the device with
 * what it seals so it works offline. This deters casual reading only: anyone with full access to
 * the device (or running code in the app's pages) can use the key as the app does, and open them.
 *
 * The sealed form is plain JSON-safe data (base64 text), as a game in progress is copied through
 * JSON (offlineGame.js toSaved).
 */

const ALGORITHM = 'AES-GCM';
// AES-GCM's recommended nonce length; a fresh one for each sealing
const IV_BYTES = 12;

const toBase64 = (bytes) => {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** A new key to seal notes with: usable to seal and open, never read out. */
export function newNoteKey() {
  return crypto.subtle.generateKey({ name: ALGORITHM, length: 256 }, false, ['encrypt', 'decrypt']);
}

/** `notes` sealed with `key`: { iv, data }, base64 text. */
export async function sealNotes(key, notes) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plain = new TextEncoder().encode(JSON.stringify(notes));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: ALGORITHM, iv }, key, plain));
  return { iv: toBase64(iv), data: toBase64(data) };
}

/** The notes `sealed` holds, opened with `key`. Rejects if another key sealed them, or they were changed. */
export async function openNotes(key, sealed) {
  const plain = await crypto.subtle.decrypt({ name: ALGORITHM, iv: fromBase64(sealed.iv) }, key, fromBase64(sealed.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

/**
 * `bottle` (offlinePlay.js offlineBottle's) as the device keeps it: its notes sealed with `key`
 * (sealedNotes), the rest (its name, image, note range) readable, for lists to show.
 */
export async function sealBottle(key, { tastingNotes, ...bottle }) {
  return { ...bottle, sealedNotes: await sealNotes(key, tastingNotes) };
}

/**
 * Whether `err`, from openNotes, says the notes don't open with the key given (sealed with another,
 * or changed): Web Crypto's OperationError. Trying again with that key can't help.
 */
export function notesDidNotOpen(err) {
  return err?.name === 'OperationError';
}

/**
 * Whether `bottle`, as the device keeps it, is not sealed: kept by the app before #76, with its notes
 * as they came. Any bottle that holds no sealed notes, whatever else it holds.
 */
export function notesUnsealed(bottle) {
  return Boolean(bottle) && !bottle.sealedNotes;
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

/** The bottle `kept` (one sealBottle made), with its notes opened with `key`, to play. Rejects as openNotes does. */
export async function openBottle(key, kept) {
  return { ...kept, tastingNotes: await openNotes(key, kept.sealedNotes) };
}
