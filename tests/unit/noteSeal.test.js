// Unit tests: npm run test:unit
// A bottle's tasting notes are kept on the device sealed (#76): AES-GCM with a key the app can use
// but never read out, so they can't be read from the device's storage before the game is played.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newNoteKey, sealNotes, openNotes } from '../../src/utils/noteSeal.js';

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
