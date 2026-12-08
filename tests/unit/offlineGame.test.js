// Unit tests: npm run test:unit
// The device's storage for offline play (offlineGame.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withSealedBottle } from '../../src/utils/offlineGame.js';

// A game in progress an earlier version kept with plain notes (before #76) is sealed in place as the
// app opens: read, sealed, then written back, unless another tab changed it meanwhile
const PLAIN = { id: 'b-1', name: 'Penfolds Bin 389', tastingNotes: [{ id: 'n-1', note: 'Rainier cherry' }] };
const KEPT = { hostId: 'user-1', keptAt: 1000, showScores: true, game: { round: 2, bottle: PLAIN } };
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
