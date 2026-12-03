// Unit tests: npm run test:unit
// A game's status as the app shows it. The server expires a multi-device game left idle in progress
// (miczagami/cincin_backend#36): a player who reopens it must see it has ended, not a game they
// can't play.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toStatus } from '../../src/utils/gameStatus.js';

test('a game the server expired shows as ended', () => {
  assert.equal(toStatus('EXPIRED'), 'ENDED');
});

