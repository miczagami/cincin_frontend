/**
 * The Cellar (frontend#115, the tab that was Buy): search, filters, sort and labels for the bottles
 * GET /api/cellar returns (cincin_backend#97). The whole Cellar comes in one response, so all of
 * this runs on the device, as the player types.
 *
 * A bottle: { bottleId, name, producer, vintage, region, category, subcategory, varietal,
 *   style: 'RED'|'WHITE'|'ROSE'|'SPARKLING'|'FORTIFIED'|null, rating: 1–5|null, notes, tableNotes[],
 *   lastPlayed: { at, context, points }|null, lastScannedAt, lastActivityAt,
 *   featuredLink: { id, partner, url, price, currency }|null }
 */

export const RATING_MAX = 5;
export const NOTES_MAX = 500;

/** Lower case without accents, so "sfera" finds "Sfēra" and "rose" finds "Rosé". */
export function plain(text) {
  return String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

// The chips, in the order shown. `all` is always shown; the others only when a bottle is in them.
export const FILTERS = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'rated', label: '4+ Rated', test: (b) => (b.rating ?? 0) >= 4 },
  { key: 'RED', label: 'Reds', test: (b) => b.style === 'RED' },
  { key: 'WHITE', label: 'Whites', test: (b) => b.style === 'WHITE' },
  { key: 'ROSE', label: 'Rosé', test: (b) => b.style === 'ROSE' },
  { key: 'SPARKLING', label: 'Fizz', test: (b) => b.style === 'SPARKLING' },
  { key: 'FORTIFIED', label: 'Fortified', test: (b) => b.style === 'FORTIFIED' },
  { key: 'BEER', label: 'Beer', test: (b) => b.category === 'BEER' },
  { key: 'SPIRITS', label: 'Spirits', test: (b) => b.category === 'SPIRITS' },
  { key: 'SAKE', label: 'Sake', test: (b) => b.category === 'SAKE' },
];

export const SORTS = [
  { key: 'recent', label: 'Recent' },
  { key: 'rating', label: 'Top rated' },
  { key: 'name', label: 'A–Z' },
];

const filterOf = (key) => FILTERS.find((f) => f.key === key) ?? FILTERS[0];

/** How many bottles each chip holds: { all: 7, rated: 6, RED: 4, … }. */
export function filterCounts(bottles) {
  return Object.fromEntries(FILTERS.map((f) => [f.key, bottles.filter(f.test).length]));
}

/** The chips to show, with their counts: All, then each that holds a bottle. */
export function visibleFilters(bottles) {
  const counts = filterCounts(bottles);
  return FILTERS.filter((f) => f.key === 'all' || counts[f.key] > 0).map((f) => ({ ...f, count: counts[f.key] }));
}

/** Everything the search box looks through for a bottle, in plain text. */
function searchText(bottle) {
  return plain([
    bottle.name, bottle.producer, bottle.subcategory, bottle.varietal, bottle.region, bottle.vintage,
    ...(bottle.tableNotes ?? []), bottle.notes,
  ].filter(Boolean).join(' '));
}

/** Whether a bottle matches the search: every word typed is found in it, in any order. */
export function matchesSearch(bottle, query) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = searchText(bottle);
  return words.every((word) => text.includes(word));
}

const time = (value) => (value ? new Date(value).getTime() : 0);
const byRecent = (a, b) => time(b.lastActivityAt) - time(a.lastActivityAt);
const COMPARE = {
  recent: byRecent,
  // Unrated bottles last; equal ratings newest first
  rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || byRecent(a, b),
  name: (a, b) => plain(a.name).localeCompare(plain(b.name)) || byRecent(a, b),
};

/** The bottles to show: those matching the search and the chip, in the chosen order. */
export function cellarView(bottles, { query = '', filter = 'all', sort = 'recent' } = {}) {
  const chip = filterOf(filter);
  return bottles
    .filter((b) => chip.test(b) && matchesSearch(b, query))
    .sort(COMPARE[sort] ?? COMPARE.recent);
}

const STYLE_BADGE = { RED: 'Red', WHITE: 'White', ROSE: 'Rosé', SPARKLING: 'Fizz', FORTIFIED: 'Fortified' };
const CATEGORY_BADGE = { WINE: 'Wine', BEER: 'Beer', SPIRITS: 'Spirits', SAKE: 'Sake', OTHER: 'Drink' };

/** The word on a bottle's badge: its wine style, else its drink. */
export function badgeOf(bottle) {
  return STYLE_BADGE[bottle.style] ?? CATEGORY_BADGE[bottle.category] ?? 'Drink';
}

/** "Cabernet Shiraz · 2021 · Barossa Valley" */
export function detailLine(bottle) {
  return [bottle.subcategory || bottle.varietal, bottle.vintage, bottle.region].filter(Boolean).join(' · ');
}

/** "4 Dec 2026", in the player's locale (or `locale`). */
export function formatDay(value, locale) {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value));
}

/**
 * The line above a bottle's name: "Played 4 Dec 2026 · Solo session" and its points, or
 * "Scanned 4 Dec 2026" for a bottle not played yet.
 */
export function activityLine(bottle, locale) {
  if (bottle.lastPlayed) {
    return {
      text: `Played ${formatDay(bottle.lastPlayed.at, locale)} · ${bottle.lastPlayed.context}`,
      points: bottle.lastPlayed.points,
    };
  }
  if (bottle.lastScannedAt) return { text: `Scanned ${formatDay(bottle.lastScannedAt, locale)}`, points: null };
  return null;
}

/** "$98", or "$42.50": whole dollars without cents. Null without a price. */
export function priceLabel(link, locale) {
  if (link?.price == null) return null;
  const whole = Number.isInteger(link.price);
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: link.currency || 'AUD',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(link.price);
}

/** The Buy button's words: "Buy · $98", or "Buy" without a price. */
export function buyLabel(link, locale) {
  const price = priceLabel(link, locale);
  return price ? `Buy · ${price}` : 'Buy';
}

/** Find a Stockist, for a bottle with no featured seller: a web search for where to buy it. */
export function stockistSearchUrl(bottle) {
  const terms = ['buy', bottle.name, bottle.vintage].filter(Boolean).join(' ');
  return `https://www.google.com/search?q=${encodeURIComponent(terms)}`;
}

/** The rating a tap on glass `n` gives: `n`, or none if `n` is the rating already. */
export function nextRating(current, n) {
  return current === n ? null : n;
}

/** The bottle with `changes` saved into it, for the optimistic update. */
export function withEntry(bottles, bottleId, changes) {
  return bottles.map((b) => (b.bottleId === bottleId ? { ...b, ...changes } : b));
}
