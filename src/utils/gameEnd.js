/**
 * A game the server couldn't end itself (miczagami/cincin_backend#15). The server ends a
 * multi-device game on its own when its rounds run out, every note is claimed, the host is gone or
 * the last player opts out. If that end fails, the game stays in progress and the room hears
 * game:end-failed { gameId, error }: only the host's End Game can now finish it.
 */

/**
 * The game store's change on game:end-failed: the game on screen (`gameId`) is marked, by its ID,
 * as left for its host to end, so the mark means nothing once another game is on screen. Only the
 * event's gameId is read: its error is the server's, not for players.
 */
export function afterEndFailed(gameId, event) {
  return event?.gameId === gameId ? { endFailedGameId: gameId } : {};
}

/** What the game screen tells a player once the server couldn't end the game, and whether they can end it. */
export function endFailedNotice({ isHost }) {
  return isHost
    ? { message: "The game couldn't be finished automatically. End the game to see the results.", canEnd: true }
    : { message: 'Waiting for the host to finish the game', canEnd: false };
}
