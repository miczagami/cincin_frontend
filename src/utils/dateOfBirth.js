/**
 * The date of birth a player entered as day, month (1–12) and four-digit year, as YYYY-MM-DD; or
 * null for a date that doesn't exist (31 February), is in the future, or is more than 120 years
 * ago (the API refuses those too).
 */
export function dateOfBirthFrom({ day, month, year }, today = new Date()) {
  const [d, m, y] = [day, month, year].map((part) => Number.parseInt(part, 10));
  if (![d, m, y].every(Number.isInteger) || String(year).length !== 4) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (date > today || y < today.getUTCFullYear() - 120) return null;
  return date.toISOString().slice(0, 10);
}
