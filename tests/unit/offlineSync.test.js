// Unit tests: npm run test:unit
// Syncing a pass-the-phone game played offline (miczagami/cincin_backend#32): the server makes the
// game's guests only when it syncs, so the app names a guest by their place among the guests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfflineGameEngine } from '../../src/utils/offlineGame.js';

const BOTTLE = {
  id: 'b-1',
  tastingNotes: [
    { id: 'n-1', note: 'Blackberry', sourceTier: 'CRITIC' },
    { id: 'n-2', note: 'Cedar', sourceTier: 'CRITIC' },
  ],
};

test("an offline game sends each guest's guess with their place among the guests, and the host's with none", () => {
  const engine = new OfflineGameEngine({
    bottle: BOTTLE,
    players: [{ name: 'Host' }, { name: 'Sam', isGuest: true }, { name: 'Alex', isGuest: true }],
  });
  for (const guess of ['blackberry', 'cedar', 'plum', 'oak']) {
    engine.submitGuess(guess);
    engine.advanceTurn();
  }

  const payload = engine.toSyncPayload();

  assert.deepEqual(payload.guestPlayerNames, ['Sam', 'Alex']);
  assert.deepEqual(payload.rounds, [
    { guesses: [{ guessText: 'blackberry' }, { guessText: 'cedar', guestIndex: 0 }, { guessText: 'plum', guestIndex: 1 }] },
    { guesses: [{ guessText: 'oak' }] },
  ]);
});
