// Unit tests: npm run test:unit
// A bottle's tasting notes are kept on the device sealed (#76): AES-GCM with a key the app can use
// but never read out, so they can't be read from the device's storage before the game is played.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newNoteKey, sealNotes, openNotes, sealBottle, openBottle, withSealedBottle, notesDidNotOpen, notesUnsealed,
} from '../../src/utils/noteSeal.js';

const NOTES = [
  { id: 'n-1', note: 'Rainier cherry', genericNote: 'cherry', sourceTier: 'PRODUCER' },
  { id: 'n-2', note: 'vanilla', genericNote: 'vanilla', sourceTier: 'CRITIC' },
];

test('notes sealed with a key open with that key as they were', async () => {
  const key = await newNoteKey();

  assert.deepEqual(await openNotes(key, await sealNotes(key, NOTES)), NOTES);
});

test('sealed notes hold none of their text', async () => {
  const sealed = await sealNotes(await newNoteKey(), NOTES);

  assert.doesNotMatch(JSON.stringify(sealed), /cherry|vanilla|PRODUCER/i);
});

test('notes sealed with one key do not open with another', async () => {
  const sealed = await sealNotes(await newNoteKey(), NOTES);

  await assert.rejects(openNotes(await newNoteKey(), sealed));
});

// A game in progress is copied through JSON (offlineGame.js toSaved), its bottle's notes with it
test('sealed notes still open once copied through JSON', async () => {
  const key = await newNoteKey();
  const copied = JSON.parse(JSON.stringify(await sealNotes(key, NOTES)));

  assert.deepEqual(await openNotes(key, copied).catch(() => 'did not open'), NOTES);
});

test('the key can be used but never read out', async () => {
  await assert.rejects(crypto.subtle.exportKey('raw', await newNoteKey()));
});

test('the same notes sealed twice read differently', async () => {
  const key = await newNoteKey();

  assert.notDeepEqual(await sealNotes(key, NOTES), await sealNotes(key, NOTES));
});

// A bottle saved for offline play, as offlinePlay.js offlineBottle makes it
const BOTTLE = {
  id: 'b-1', name: 'Penfolds Bin 389', imageUrl: 'https://img.example/b-1.jpg', noteRange: { low: 3, high: 7 }, tastingNotes: NOTES,
};

// The cached bottles list shows them (CachedBottlesPage)
test('a bottle kept on the device shows its name, image and note range, and none of its notes', async () => {
  const kept = await sealBottle(await newNoteKey(), BOTTLE);

  assert.equal(kept.name, 'Penfolds Bin 389');
  assert.equal(kept.imageUrl, 'https://img.example/b-1.jpg');
  assert.deepEqual(kept.noteRange, { low: 3, high: 7 });
  assert.doesNotMatch(JSON.stringify(kept), /cherry|vanilla/i);
});

test('a bottle kept on the device opens with its notes, to play', async () => {
  const key = await newNoteKey();

  assert.deepEqual((await openBottle(key, await sealBottle(key, BOTTLE))).tastingNotes, NOTES);
});

// A bottle kept before #76 has its notes as they came; one kept since, sealed only. A bottle is
// unsealed exactly when it holds no sealed notes, whatever else it holds
test('a bottle is unsealed when it holds no sealed notes, whatever else it holds', async () => {
  const key = await newNoteKey();
  const sealed = await sealBottle(key, BOTTLE);

  assert.equal(notesUnsealed(BOTTLE), true);
  assert.equal(notesUnsealed({ ...BOTTLE, tastingNotes: [] }), true);
  assert.equal(notesUnsealed({ ...BOTTLE, tastingNotes: null }), true);
  assert.equal(notesUnsealed({ id: 'b-1', name: 'Penfolds Bin 389' }), true);
  assert.equal(notesUnsealed(sealed), false);
  assert.equal(notesUnsealed({ ...sealed, tastingNotes: NOTES }), false);
  assert.equal(notesUnsealed(undefined), false);
});

// A game in progress an earlier version kept with plain notes is sealed in place as the app opens
// (offlineGame.js): read, sealed, then written back, unless another tab changed it meanwhile
const KEPT = { hostId: 'user-1', keptAt: 1000, showScores: true, game: { round: 2, bottle: BOTTLE } };
const SEALED = { id: 'b-1', name: 'Penfolds Bin 389', sealedNotes: { iv: 'aXY=', data: 'ZGF0YQ==' } };

test('a game in progress still as it was read is kept with its bottle sealed, as the same game', () => {
  const sealed = withSealedBottle(structuredClone(KEPT), KEPT, SEALED);

  assert.deepEqual(sealed, { ...KEPT, game: { round: 2, bottle: SEALED } });
});

test('a game in progress kept again since it was read (played on in another tab) is left as it now is', () => {
  const playedOn = { ...KEPT, keptAt: 2000, game: { ...KEPT.game, round: 3 } };

  assert.equal(withSealedBottle(playedOn, KEPT, SEALED), null);
});

test('a game in progress gone since it was read (discarded, or ended) is not kept again', () => {
  assert.equal(withSealedBottle(null, KEPT, SEALED), null);
});

// Notes that never open with the key the device has are told apart from a failure to read them, which
// trying again may get past (GameSetupPage)
test('notes that do not open with the key given are told apart from other failures', async () => {
  const failure = await openNotes(await newNoteKey(), await sealNotes(await newNoteKey(), NOTES)).catch((err) => err);

  assert.equal(notesDidNotOpen(failure), true);
  assert.equal(notesDidNotOpen(new DOMException('The transaction was aborted', 'AbortError')), false);
  assert.equal(notesDidNotOpen(new Error("Another tab of the app holds the device's storage at an older version")), false);
});
