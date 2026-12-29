/**
 * Solo games (#97): a player plays a bottle on their own, as training. A solo game is a
 * pass-the-phone game with only its host, no guests and no club (miczagami/cincin_backend#77). The
 * API adds no field for it: a game is solo when it has exactly one player. The server plays it in
 * COMPETITIVE mode, so a note found once is off the table and the game ends once every note is found.
 */

/** The game type setup offers for a solo game: sent to the server as pass-the-phone. */
export const SOLO = 'SOLO';

/** The mode a solo game is played in, online and offline. */
export const SOLO_MODE = 'COMPETITIVE';

/** Whether a game of `multiplayerType` with `playerCount` players is solo. */
export function isSoloGame(multiplayerType, playerCount) {
  return multiplayerType === 'PASS_THE_PHONE' && playerCount === 1;
}

/** The game's type for analytics: solo, pass_the_phone, multi_device or remote. */
export const gameTypeOf = (multiplayerType, playerCount) => (
  isSoloGame(multiplayerType, playerCount) ? SOLO : multiplayerType).toLowerCase();

/**
 * Whether a game of the player's history (GET /games/history) is solo: it lists the game's mode,
 * not its type, but only a pass-the-phone game can start with one player.
 */
export const isSoloInHistory = (game) => game.totalPlayers === 1;

/**
 * What a solo game's results lead with, from their `noteReveal` (each of the bottle's notes,
 * marked `guessed` once found): how many of the notes were found, and the notes missed.
 */
export function soloSummary(noteReveal = []) {
  return {
    found: noteReveal.filter((n) => n.guessed).length,
    total: noteReveal.length,
    missed: noteReveal.filter((n) => !n.guessed),
  };
}
