/**
 * Open games (miczagami/cincin_backend#78): a multi-device or remote game its host lists while its
 * lobby is open, so players can find it without its code. The host chooses who can find it (its
 * visibility): no one (PRIVATE, joined by code only, the default), the members of its club (CLUB),
 * or every player (PUBLIC). GET /api/games/open lists the open lobbies the player can find.
 */

/** Who can find a game: its visibility, as POST /api/games takes it. */
export const VISIBILITY = Object.freeze({ PRIVATE: 'PRIVATE', CLUB: 'CLUB', PUBLIC: 'PUBLIC' });

/** Whether a game of `multiplayerType` can be listed: only players on their own devices can join one. */
export const canBeListed = (multiplayerType) => multiplayerType === 'MULTI_DEVICE' || multiplayerType === 'REMOTE';

/**
 * The visibility a game is created with, from the one the host chose (`chosen`): a game that can't
 * be listed is private, and so is a club game without a club with a season running, which the
 * server would refuse (miczagami/cincin_backend#80).
 */
export function visibilityFor(chosen, { multiplayerType, club }) {
  if (!canBeListed(multiplayerType)) return VISIBILITY.PRIVATE;
  if (chosen === VISIBILITY.CLUB) return canListForClub(club) ? VISIBILITY.CLUB : VISIBILITY.PRIVATE;
  return chosen === VISIBILITY.PUBLIC ? VISIBILITY.PUBLIC : VISIBILITY.PRIVATE;
}

/** Whether a game tagged to `club` can be listed for its members: one with a season running. */
export const canListForClub = (club) => Boolean(club?.currentSeason);

/** The drink categories the list can be narrowed to (a bottle's category). */
export const CATEGORIES = Object.freeze(['WINE', 'BEER', 'SPIRITS', 'OTHER']);

/** The most characters the server searches for (GET /games/open's q). */
export const MAX_SEARCH_LENGTH = 100;

/** How many games each request for the list asks for. */
export const PAGE_SIZE = 20;

/**
 * The query GET /games/open is sent for a search: what is searched for (`q`), trimmed, and only the
 * filters set, so an empty search lists every open game the player can find.
 */
export function openGamesQuery({ q = '', category = null, clubId = null, offset = 0, limit = PAGE_SIZE } = {}) {
  const search = q.trim().slice(0, MAX_SEARCH_LENGTH);
  return {
    ...(search ? { q: search } : {}),
    ...(CATEGORIES.includes(category) ? { category } : {}),
    ...(clubId ? { clubId } : {}),
    limit,
    offset,
  };
}

/**
 * The list once the next page (`page.games`) is added to the games shown (`shown`). The list is
 * newest first, so a game opened since the last page pushes the rest along and the next page can
 * repeat a game already shown: it is kept once, where it was.
 */
export function withNextPage(shown, page) {
  const ids = new Set(shown.map((g) => g.id));
  return [...shown, ...page.filter((g) => !ids.has(g.id))];
}

/** Whether the list has more games to load: fewer are shown than the server counted. */
export const hasMore = (shown, total) => shown.length < total;

/** Whole minutes until a lobby closing at `lobbyExpiresAt` closes (0 once it has), or null with no time. */
export function minutesLeft(lobbyExpiresAt, now = Date.now()) {
  if (!lobbyExpiresAt) return null;
  const ms = new Date(lobbyExpiresAt).getTime() - now;
  if (Number.isNaN(ms)) return null;
  return Math.max(0, Math.ceil(ms / 60_000));
}

/** The bottle's name as the list shows it: with its vintage, when it has one. */
export const bottleTitle = (bottle) => (bottle?.vintage ? `${bottle.name} ${bottle.vintage}` : bottle?.name || '');
