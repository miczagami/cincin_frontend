/**
 * The Cellar Club Home features, and how its season is described, from the player's clubs as
 * GET /api/clubs lists them (cincin_backend cellarClubService.listUserClubs).
 */

const DAY = 24 * 60 * 60 * 1000;

/** Whole days left until `endDate`, a part day counting as one: 0 once it has passed, null with no end date. */
export function daysRemaining(endDate, now = new Date()) {
  if (!endDate) return null;
  return Math.max(0, Math.ceil((new Date(endDate) - now) / DAY));
}

/** 1 → "1st", 2 → "2nd", 11 → "11th", 23 → "23rd". */
export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

/** When a season ends, for ordering: a season with no end date sorts after every dated one. */
const endsAt = (club) => (club.currentSeason?.endDate ? new Date(club.currentSeason.endDate).getTime() : Infinity);

/**
 * The club Home shows: of the clubs not archived, one with a season under way, the season that
 * ends soonest first; with no season under way, the first club. null when the player has none.
 */
export function homeClub(clubs) {
  const open = (clubs || []).filter((c) => !c.archivedAt);
  const inSeason = open.filter((c) => c.currentSeason);
  if (inSeason.length) return inSeason.reduce((a, b) => (endsAt(b) < endsAt(a) ? b : a));
  return open[0] ?? null;
}
