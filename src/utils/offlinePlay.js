/**
 * Playing a pass-the-phone game with no connection (#68). Game setup saves the bottle on the device
 * while online (GET /api/bottles/:bottleId/cache); with no connection the host plays it there, on an
 * OfflineGameEngine, and the game is kept until it syncs (useOfflineSync).
 */

import { OfflineGameEngine } from './offlineGame.js';
import { openBottle, sealBottle, keptUnsealed } from './noteSeal.js';
import { SOLO_MODE, isSoloGame } from './soloGame.js';
import { tasteLevelOf } from './tasteLevels.js';

/**
 * The bottle as it is saved on the device (cacheBottle) from the server's cache answer: the bottle,
 * with the tasting notes the game scores guesses against.
 */
export function offlineBottle(cacheAnswer) {
  return { ...cacheAnswer.bottle, noteRange: cacheAnswer.noteRange, tastingNotes: cacheAnswer.tastingNotes };
}

/**
 * A pass-the-phone game of `bottle` (one offlineBottle made) with the game setup's `config`. The
 * server makes the host its first player and the guests after, in the order sent, so the game is
 * played in that order too: its sync replays each turn where it was played.
 *
 * With no guests it is a solo game (#97), which the server replays in COMPETITIVE mode whatever
 * mode it was sent with, so it is played in that mode here too: its score then matches once synced.
 */
export function startOfflineGame({ bottle, hostName, guestPlayerNames, config }) {
  return new OfflineGameEngine({
    bottle,
    players: [{ name: hostName }, ...guestPlayerNames.map((name) => ({ name, isGuest: true }))],
    config: {
      mode: guestPlayerNames.length === 0 ? SOLO_MODE : config.gameMode,
      maxRounds: config.maxRounds,
      roundTimerSecs: config.roundTimer,
      tasteMode: tasteLevelOf(config.tasteMode), // Priority 10
    },
  });
}

/**
 * What the device keeps of a finished offline game until it syncs: the turns the server replays
 * (toSyncPayload), the ID of the player who hosted it, so it syncs as theirs whoever is signed in
 * once the device is back online, and the bottle's name, to show the game by. Null for a game ended
 * before anyone took a turn, which the server would refuse: nothing was played.
 */
export function offlineGameRecord(game, hostId) {
  const payload = game.toSyncPayload();
  if (payload.rounds.length === 0) return null;
  return { ...payload, hostId, bottleName: game.bottle.name };
}

/**
 * Whether `err` is a call to the API that failed for lack of connection: it never reached the
 * server (axios's network error, which has no response). A call that timed out is not: it may have
 * reached the server, which may have created the game. Nor is any other error, a fault in the app say.
 */
export function isNoConnection(err) {
  return err?.code === 'ERR_NETWORK';
}

/**
 * What the device keeps of an offline game in progress (#74), kept after each turn so that a reload
 * or the app closing doesn't lose it: the game as it stands, whose it is (`hostId`: only they are
 * offered it), whether its scoreboard shows, and the bottle's name, to offer it by.
 */
export function gameInProgress(game, { hostId, showScores }) {
  return { hostId, showScores, bottleName: game.bottle?.name, game: game.toSaved() };
}

/**
 * The game the device kept in progress (one gameInProgress made), to carry on playing, its bottle's
 * notes opened with its host's `key` (#76). Rejects if they don't open with it.
 */
export async function resumeOfflineGame(kept, key) {
  const { bottle } = kept.game;
  if (!keptUnsealed(bottle)) return OfflineGameEngine.restore(kept.game, (await openBottle(key, bottle)).tastingNotes);
  // One kept before #76 has them as they came: sealed now, so that it keeps them, sealed, as it plays on.
  // It plays with the notes it is sealed with (none, for one kept with none), as it will once resumed again
  return OfflineGameEngine.restore({ ...kept.game, bottle: await sealBottle(key, bottle) }, bottle.tastingNotes ?? []);
}

/** Whether `game`, an OfflineGameEngine, is a solo game (#97): one played by its host alone. */
export function isSoloOfflineGame(game) {
  return isSoloGame('PASS_THE_PHONE', game.players.length);
}

/** The notes of its bottle that `game`, an OfflineGameEngine, has found so far, in the bottle's order. */
export function foundNotes(game) {
  return (game.bottle?.tastingNotes || []).filter((n) => game.claimedNotes.has(n.id)).map((n) => n.note);
}
