// Unit tests: npm run test:unit
// Before a player logs out on purpose, their games played offline sync if the device is online, and
// the games logging out would still discard are counted, for the player to be asked (#84).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gamesLogOutDiscards } from '../../src/utils/logOutGames.js';

/** A device holding `waiting` games and `inProgress` games, whose sync syncs those `syncs` lets through. */
function deviceWith({ online = true, waiting = [], inProgress = [], syncs = () => true, failRead = false } = {}) {
  const device = {
    sent: [],
    waitingNow: [...waiting],
    online: () => online,
    waiting: async () => { if (failRead) throw new Error('storage unavailable'); return device.waitingNow; },
    inProgress: async () => inProgress,
    sync: async (games, signedInId) => {
      for (const game of games) {
        if (signedInId() !== game.hostId) break;
        device.sent.push(game.localId);
        if (syncs(game)) device.waitingNow = device.waitingNow.filter((g) => g !== game);
      }
    },
  };
  return device;
}

test("online, the player's games sync first, and none is left to discard", async () => {
  const device = deviceWith({ waiting: [{ localId: 'a', hostId: 'me' }, { localId: 'b', hostId: 'me' }] });

  assert.equal(await gamesLogOutDiscards('me', device), 0);
  assert.deepEqual(device.sent, ['a', 'b']);
});

test('offline, nothing is sent, and every game waiting or in progress counts', async () => {
  const device = deviceWith({
    online: false,
    waiting: [{ localId: 'a', hostId: 'me' }],
    inProgress: [{ hostId: 'me' }],
  });

  assert.equal(await gamesLogOutDiscards('me', device), 2);
  assert.deepEqual(device.sent, []);
});

test("a game that fails to sync counts, and so does another player's, which this player can't sync", async () => {
  const device = deviceWith({
    waiting: [{ localId: 'fails', hostId: 'me' }, { localId: 'synced', hostId: 'me' }, { localId: 'theirs', hostId: 'them' }],
    syncs: (game) => game.localId !== 'fails',
  });

  assert.equal(await gamesLogOutDiscards('me', device), 2);
  assert.deepEqual(device.sent, ['fails', 'synced']);
});

test("a sync that takes too long doesn't hold up logging out: its games count", async () => {
  const device = deviceWith({ waiting: [{ localId: 'slow', hostId: 'me' }] });
  device.sync = () => new Promise(() => {});

  assert.equal(await gamesLogOutDiscards('me', device, { syncWithin: 20 }), 1);
});

test('a sync that throws leaves its games to count', async () => {
  const device = deviceWith({ waiting: [{ localId: 'a', hostId: 'me' }] });
  device.sync = async () => { throw new Error('offline after all'); };

  assert.equal(await gamesLogOutDiscards('me', device), 1);
});

test("storage that can't be read counts nothing: there is nothing logging out could keep", async () => {
  assert.equal(await gamesLogOutDiscards('me', deviceWith({ failRead: true })), 0);
});
