// Unit tests: npm run test:unit
// The Cellar (frontend#115): search, filter chips, counts, sort and labels
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FILTERS, filterCounts, visibleFilters, matchesSearch, cellarView, badgeOf, detailLine, activityLine,
  priceLabel, buyLabel, stockistSearchUrl, nextRating, withEntry, plain,
} from '../../src/utils/cellar.js';

const bottle = (fields) => ({
  bottleId: fields.name.toLowerCase().replace(/\W+/g, '-'),
  category: 'WINE', style: null, rating: null, notes: null, tableNotes: [], lastPlayed: null,
  lastScannedAt: null, lastActivityAt: '2026-11-01T10:00:00Z', featuredLink: null, ...fields,
});

const PENFOLDS = bottle({
  name: 'Penfolds Bin 389 Cabernet Shiraz', producer: 'Penfolds', subcategory: 'Cabernet Shiraz', vintage: '2021',
  region: 'Barossa & McLaren Vale', style: 'RED', rating: 5, tableNotes: ['Dark Plum', 'Cassis', 'Cedar Oak'],
  notes: 'Full-bodied with velvety tannins.', lastActivityAt: '2026-12-04T10:00:00Z',
});
const SFERA = bottle({
  name: 'Sfēra Limestone Coast Pinot Grigio', subcategory: 'Pinot Grigio', vintage: '2023', style: 'WHITE', rating: 4,
  tableNotes: ['Nashi Pear', 'White Blossom'], lastActivityAt: '2026-12-01T10:00:00Z',
});
const VASSE = bottle({
  name: 'Vasse Felix Filius Cabernet Sauvignon', subcategory: 'Cabernet Sauvignon', style: 'RED', rating: 3,
  lastActivityAt: '2026-11-02T10:00:00Z',
});
const JANSZ = bottle({ name: 'Jansz Premium Cuvée NV', subcategory: 'Sparkling', style: 'SPARKLING', rating: 4, lastActivityAt: '2026-11-15T10:00:00Z' });
const ALE = bottle({ name: 'Stone & Wood Pacific Ale', category: 'BEER', subcategory: 'Pale Ale', lastActivityAt: '2026-10-01T10:00:00Z' });
const CELLAR = [VASSE, ALE, PENFOLDS, JANSZ, SFERA];

const names = (bottles) => bottles.map((b) => b.name);

test('plain text has no accents or capitals', () => {
  assert.equal(plain('Sfēra Rosé'), 'sfera rose');
});

test('the search finds a bottle by name, producer, varietal, region and vintage, ignoring case and accents', () => {
  assert.equal(matchesSearch(SFERA, 'sfera'), true);
  assert.equal(matchesSearch(PENFOLDS, 'PENFOLDS'), true);
  assert.equal(matchesSearch(PENFOLDS, 'shiraz'), true);
  assert.equal(matchesSearch(PENFOLDS, 'mclaren'), true);
  assert.equal(matchesSearch(PENFOLDS, '2021'), true);
  assert.equal(matchesSearch(PENFOLDS, 'riesling'), false);
});

test("the search finds a bottle by its table's notes and the player's own note", () => {
  assert.equal(matchesSearch(PENFOLDS, 'cassis'), true);
  assert.equal(matchesSearch(PENFOLDS, 'velvety'), true);
  assert.deepEqual(names(cellarView(CELLAR, { query: 'nashi' })), [SFERA.name]);
});

test('every word typed must be found, in any order', () => {
  assert.equal(matchesSearch(PENFOLDS, 'plum penfolds'), true);
  assert.equal(matchesSearch(PENFOLDS, 'plum riesling'), false);
  assert.equal(matchesSearch(PENFOLDS, '   '), true);
});

test('each chip holds its bottles', () => {
  assert.deepEqual(names(cellarView(CELLAR, { filter: 'RED' })), [PENFOLDS.name, VASSE.name]);
  assert.deepEqual(names(cellarView(CELLAR, { filter: 'WHITE' })), [SFERA.name]);
  assert.deepEqual(names(cellarView(CELLAR, { filter: 'SPARKLING' })), [JANSZ.name]);
  assert.deepEqual(names(cellarView(CELLAR, { filter: 'rated' })), [PENFOLDS.name, SFERA.name, JANSZ.name]);
  assert.deepEqual(names(cellarView(CELLAR, { filter: 'BEER' })), [ALE.name]);
  assert.equal(cellarView(CELLAR, { filter: 'all' }).length, 5);
});

test('a chip and the search narrow together', () => {
  assert.deepEqual(names(cellarView(CELLAR, { filter: 'RED', query: 'vasse' })), [VASSE.name]);
  assert.deepEqual(names(cellarView(CELLAR, { filter: 'WHITE', query: 'vasse' })), []);
});

test("each chip's count is how many bottles it holds", () => {
  const counts = filterCounts(CELLAR);
  assert.equal(counts.all, 5);
  assert.equal(counts.rated, 3);
  assert.equal(counts.RED, 2);
  assert.equal(counts.WHITE, 1);
  assert.equal(counts.ROSE, 0);
  for (const f of FILTERS) assert.equal(counts[f.key], cellarView(CELLAR, { filter: f.key }).length);
});

test('only All and the chips holding a bottle are shown, in order', () => {
  assert.deepEqual(visibleFilters(CELLAR).map((f) => `${f.label} (${f.count})`),
    ['All (5)', '4+ Rated (3)', 'Reds (2)', 'Whites (1)', 'Fizz (1)', 'Beer (1)']);
  assert.deepEqual(visibleFilters([]).map((f) => f.key), ['all']);
});

test('Recent is newest first; Top rated puts unrated last; A–Z ignores accents', () => {
  assert.deepEqual(names(cellarView(CELLAR, { sort: 'recent' })), [PENFOLDS.name, SFERA.name, JANSZ.name, VASSE.name, ALE.name]);
  assert.deepEqual(names(cellarView(CELLAR, { sort: 'rating' })), [PENFOLDS.name, SFERA.name, JANSZ.name, VASSE.name, ALE.name]);
  assert.deepEqual(names(cellarView(CELLAR, { sort: 'name' })), [JANSZ.name, PENFOLDS.name, SFERA.name, ALE.name, VASSE.name]);
});

test("the view doesn't reorder the Cellar it was given", () => {
  const before = names(CELLAR);
  cellarView(CELLAR, { sort: 'name' });
  assert.deepEqual(names(CELLAR), before);
});

test("a bottle's badge is its wine style, else its drink", () => {
  assert.equal(badgeOf(PENFOLDS), 'Red');
  assert.equal(badgeOf(SFERA), 'White');
  assert.equal(badgeOf(JANSZ), 'Fizz');
  assert.equal(badgeOf(bottle({ name: 'R', style: 'ROSE' })), 'Rosé');
  assert.equal(badgeOf(ALE), 'Beer');
  assert.equal(badgeOf(bottle({ name: 'Unknown wine' })), 'Wine');
});

test("a bottle's details read varietal · vintage · region, leaving out what it hasn't", () => {
  assert.equal(detailLine(PENFOLDS), 'Cabernet Shiraz · 2021 · Barossa & McLaren Vale');
  assert.equal(detailLine(VASSE), 'Cabernet Sauvignon');
  assert.equal(detailLine(bottle({ name: 'x', varietal: 'Shiraz', subcategory: null })), 'Shiraz');
});

test('a played bottle says when and how, with its points; one only scanned says when', () => {
  const played = { ...PENFOLDS, lastPlayed: { at: '2026-12-04T10:00:00Z', context: 'Tuesday Tasters', points: 12 } };
  assert.deepEqual(activityLine(played, 'en-AU'), { text: 'Played 4 Dec 2026 · Tuesday Tasters', points: 12 });
  assert.deepEqual(activityLine({ ...SFERA, lastScannedAt: '2026-11-27T10:00:00Z' }, 'en-AU'), { text: 'Scanned 27 Nov 2026', points: null });
  assert.equal(activityLine(SFERA, 'en-AU'), null);
});

test('the Buy button shows whole dollars without cents, and cents when there are some', () => {
  assert.equal(buyLabel({ price: 98, currency: 'AUD' }, 'en-AU'), 'Buy · $98');
  assert.equal(buyLabel({ price: 42.5, currency: 'AUD' }, 'en-AU'), 'Buy · $42.50');
  assert.equal(buyLabel({ price: null, currency: 'AUD' }, 'en-AU'), 'Buy');
  assert.equal(priceLabel(null), null);
});

test('Find a Stockist searches the web for the bottle and its vintage', () => {
  assert.equal(stockistSearchUrl(PENFOLDS), 'https://www.google.com/search?q=buy%20Penfolds%20Bin%20389%20Cabernet%20Shiraz%202021');
});

test('tapping a glass rates; tapping the rating it already has clears it', () => {
  assert.equal(nextRating(null, 4), 4);
  assert.equal(nextRating(3, 4), 4);
  assert.equal(nextRating(4, 4), null);
});

test('saving an entry changes only that bottle', () => {
  const after = withEntry(CELLAR, SFERA.bottleId, { rating: 2 });
  assert.equal(after.find((b) => b.bottleId === SFERA.bottleId).rating, 2);
  assert.equal(after.find((b) => b.bottleId === PENFOLDS.bottleId).rating, 5);
  assert.equal(SFERA.rating, 4);
});
