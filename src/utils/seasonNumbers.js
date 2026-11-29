/**
 * Which of its club's seasons each season is (#44, decided in #15: the season card shows the
 * season's number), counted from the club's first by start date.
 */

/** `history` (GET /api/clubs/:id/seasons) with each season's `number` added, in the same order. */
export function numberSeasons(history) {
  const oldestFirst = [...history].sort((a, b) => new Date(a.startDate) - new Date(b.startDate));
  return history.map((season) => ({ ...season, number: oldestFirst.indexOf(season) + 1 }));
}
