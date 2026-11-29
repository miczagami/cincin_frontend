/**
 * Which of its club's seasons each season is (#44, decided in #15: the season card shows the
 * season's number), counted from the club's first in the order they were made, as the API counts
 * them when it names one "Season N". A start date can be set out of that order.
 *
 * GET /api/clubs/:id/seasons sends no `createdAt` yet; until it does, seasons are counted by start
 * date, which is the order they were made unless an admin set a start date of their own.
 */

// One response comes from one API, so its seasons all carry `createdAt` or none do
const madeAt = (season) => new Date(season.createdAt ?? season.startDate);

/** `history` (GET /api/clubs/:id/seasons) with each season's `number` added, in the same order. */
export function numberSeasons(history) {
  const oldestFirst = [...history].sort((a, b) => madeAt(a) - madeAt(b));
  return history.map((season) => ({ ...season, number: oldestFirst.indexOf(season) + 1 }));
}
