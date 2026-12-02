// The share cards (#44): what each card shows, and how the one renderer lays it out on 1080×1920
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wrappedCard, wrappedShareText, seasonCard, seasonShareText, layoutCard } from '../../src/utils/shareCards.js';

/** A month as POST /api/palate/wrapped sends it. */
const OCTOBER = {
  periodLabel: 'October 2026',
  gamesPlayed: 4,
  notesFound: 7,
  overallAccuracy: 62.5,
  topFlavourHit: { category: 'cherry', count: 3 },
  biggestMiss: { category: 'oak', count: 2 },
  mostScannedDrinkType: { type: 'WINE', count: 3 },
  improvementTrend: 12.5,
};

/** Every piece of text the laid-out card draws, top to bottom. */
const textsOn = (card) => layoutCard(card).filter((op) => op.text !== undefined)
  .sort((a, b) => a.y - b.y).map((op) => op.text);

test('the Wrapped card draws its period, headline numbers and the month’s highlights', () => {
  const texts = textsOn(wrappedCard(OCTOBER));
  for (const text of ['Palate Wrapped · October 2026', 'Your Palate DNA', '7', 'Notes found', '62.5%', 'Accuracy', 'cherry', 'Best',
    'Top flavour', 'cherry (found 3 times)', 'Biggest miss', 'oak (missed 2 times)', 'Most played', 'Wine', 'Accuracy trend', '+12.5 pts']) {
    assert.ok(texts.includes(text), `missing "${text}" in ${JSON.stringify(texts)}`);
  }
});

/** Where a text op's ink can reach: its baseline less its size, to its baseline; its x span. */
function textBox(op) {
  const width = op.maxWidth ?? op.size * op.text.length * 0.6;
  const left = op.align === 'left' ? op.x : op.align === 'right' ? op.x - width : op.x - width / 2;
  return { top: op.y - op.size, bottom: op.y + op.size * 0.25, left, right: left + width };
}

/** The card's text ops above its footer, and its footer's. */
function partsOf(card) {
  const texts = layoutCard(card).filter((op) => op.type === 'text' || op.type === 'pill');
  const footerTexts = new Set(card.footer.map((line) => line.text));
  return { body: texts.filter((op) => !footerTexts.has(op.text)), footer: texts.filter((op) => footerTexts.has(op.text)) };
}

/** Assert a card fits its 9:16 canvas and its content clears its footer. */
function assertFits(card) {
  const { body, footer } = partsOf(card);
  for (const op of [...body, ...footer]) {
    const box = textBox({ maxWidth: undefined, align: 'center', size: 28, ...op });
    assert.ok(box.top >= 0 && box.bottom <= 1920, `"${op.text}" runs off the card vertically`);
    assert.ok(op.type === 'pill' || (box.left >= 0 && box.right <= 1080), `"${op.text}" runs off the card sideways`);
  }
  const lowestBody = Math.max(...body.map((op) => textBox({ size: 28, ...op }).bottom));
  const highestFooter = Math.min(...footer.map((op) => textBox({ size: 28, ...op }).top));
  assert.ok(lowestBody < highestFooter, `content (to ${lowestBody}) runs into the footer (from ${highestFooter})`);
  const rules = layoutCard(card).filter((op) => op.type === 'rule')
    .map((op) => ({ text: `rule at ${op.y}`, left: op.x1, right: op.x2, top: op.y - 1, bottom: op.y + 1 }));
  const boxes = [...body, ...footer].map((op) => ({ text: op.text, ...textBox({ align: 'center', size: 28, ...op }) })).concat(rules);
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
    const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    assert.ok(!overlap, `"${a.text}" and "${b.text}" overlap`);
  }));
}

test('the Wrapped card counts the notes found, never the games played (#34, J4)', () => {
  const texts = textsOn(wrappedCard(OCTOBER));
  assert.ok(!texts.includes('4'), `the games count reaches the card: ${JSON.stringify(texts)}`);
  assert.doesNotMatch(texts.join(' | '), /\bgames?\b/i);
});

test('a Wrapped month from an API that sends no notes found leaves the stat off the card', () => {
  const { notesFound, ...older } = OCTOBER;
  const texts = textsOn(wrappedCard(older));
  assert.ok(!texts.includes('Notes found'), `an empty notes-found stat is drawn: ${JSON.stringify(texts)}`);
  assert.ok(!texts.some((text) => text.includes('undefined')), `"undefined" is drawn: ${JSON.stringify(texts)}`);
  assert.doesNotMatch(texts.join(' | '), /\bgames?\b/i);
  assert.ok(texts.includes('62.5%') && texts.includes('cherry'), 'the other headline numbers stay');
});

test('the Wrapped card fits its 1080×1920 canvas, with no line over another and its footer clear of its content', () => {
  assertFits(wrappedCard(OCTOBER));
});



test('a Wrapped share says the accuracy, the notes found and the top flavour, never the games (#34, J4)', () => {
  assert.equal(wrappedShareText(OCTOBER),
    '🍷 My CinCin Palate Profile: 62.5% accuracy, 7 notes found. Top flavour: cherry. Check out CinCin!');
});

test('a Wrapped share of one note found says "1 note found"', () => {
  assert.match(wrappedShareText({ ...OCTOBER, notesFound: 1 }), /62\.5% accuracy, 1 note found\./);
});

test('a Wrapped share from an API that sends no notes found gives the accuracy alone', () => {
  const { notesFound, ...older } = OCTOBER;
  assert.equal(wrappedShareText(older), '🍷 My CinCin Palate Profile: 62.5% accuracy. Top flavour: cherry. Check out CinCin!');
});

test('a Wrapped share for a month with no flavour found leaves the top flavour out', () => {
  assert.equal(wrappedShareText({ ...OCTOBER, notesFound: 0, topFlavourHit: null }),
    '🍷 My CinCin Palate Profile: 62.5% accuracy, 0 notes found. Check out CinCin!');
});

// ── The season-end card ──

/** A season's final standings as the API sends them: ranked by total score. */
const STANDINGS = [
  { userId: 'u1', displayName: 'Grinder Gus', totalScore: 410, gamesPlayed: 12, averageScore: 34.2, rank: 1 },
  { userId: 'u2', displayName: 'Sharp Sal', totalScore: 220, gamesPlayed: 4, averageScore: 55, rank: 2 },
  { userId: 'u3', displayName: 'Steady Stu', totalScore: 180, gamesPlayed: 4, averageScore: 45, rank: 3 },
  { userId: 'u4', displayName: 'Twice Tia', totalScore: 130, gamesPlayed: 2, averageScore: 65, rank: 4 },
  { userId: 'u5', displayName: 'Middling Mo', totalScore: 120, gamesPlayed: 3, averageScore: 40, rank: 5 },
];

/** Awards as the club store lists them. */
const AWARDS = [
  { key: 'champion', label: 'Champion', winnerName: 'Grinder Gus', value: 410 },
  { key: 'sharpestPalate', label: 'Sharpest Palate', winnerName: 'Twice Tia', value: 65 },
  { key: 'steadyPalate', label: 'Steady Palate', winnerName: 'Steady Stu', value: 1.6 },
  { key: 'mostImproved', label: 'Most Improved', winnerName: 'Middling Mo', value: 8, detail: '+8 pts avg improvement' },
  { key: 'precisionKing', label: 'Precision King', winnerName: 'Sharp Sal', value: 14 },
];

const SEASON = { clubName: 'The Tuesday Cellar', season: { name: 'Season 3' }, leaderboard: STANDINGS, awards: AWARDS };

/** The rows of the card's section headed `heading`, as [label, value]. */
const rowsUnder = (card, heading) => card.sections.find((s) => s.heading === heading)?.rows.map((r) => [r.label, r.value]);

test("the season card's top 3 are the three best average scores among players with 3 games or more", () => {
  assert.deepEqual(rowsUnder(seasonCard(SEASON), 'Top palates'), [
    ['1. Sharp Sal', '55 avg'],
    ['2. Steady Stu', '45 avg'],
    ['3. Middling Mo', '40 avg'],
  ]);
});

test('players level on average score are listed by name', () => {
  const level = [
    { userId: 'z', displayName: 'Zed', totalScore: 150, gamesPlayed: 3, averageScore: 50 },
    { userId: 'a', displayName: 'Abe', totalScore: 150, gamesPlayed: 3, averageScore: 50 },
  ];
  assert.deepEqual(rowsUnder(seasonCard({ ...SEASON, leaderboard: level }), 'Top palates').map(([label]) => label), ['1. Abe', '2. Zed']);
});

test('the season card names the Champion, Sharpest Palate and Steady Palate, and no other award', () => {
  assert.deepEqual(rowsUnder(seasonCard(SEASON), 'Awards'), [
    ['Champion', 'Grinder Gus'],
    ['Sharpest Palate', 'Twice Tia'],
    ['Steady Palate', 'Steady Stu'],
  ]);
});

test('the season card is headed by its club and season, and signs off with the responsible-tasting footer', () => {
  const texts = textsOn(seasonCard(SEASON));
  assert.deepEqual(texts.slice(0, 2), ['Season 3', 'The Tuesday Cellar']);
  assert.deepEqual(texts.slice(-1), ['playcincin.com · Taste responsibly · Sip or spit · 18+']);
});

test('the season card shows no game counts or point totals, not even the Champion’s', () => {
  const texts = textsOn(seasonCard(SEASON)).join(' | ');
  for (const entry of STANDINGS) {
    assert.ok(!texts.includes(String(entry.totalScore)), `${entry.displayName}'s ${entry.totalScore} points reach the card: ${texts}`);
  }
  assert.doesNotMatch(texts, /\bgames?\b|\bpoints?\b|\bpts\b|\bdrinks?\b|\bpours?\b/i);
});

test('the season card fits its 1080×1920 canvas, with no line over another and its footer clear of its content', () => {
  assertFits(seasonCard(SEASON));
});

test('the Wrapped card signs off with the responsible-tasting footer (#44, J7)', () => {
  const texts = textsOn(wrappedCard(OCTOBER));
  assert.deepEqual(texts.slice(-1), ['playcincin.com · Taste responsibly · Sip or spit · 18+']);
  assert.ok(!texts.includes('play your palate'), `the old tagline footer is still drawn: ${JSON.stringify(texts)}`);
});

test('both cards draw the one footer, at the same size and place on the canvas (#44, J7)', () => {
  const footerOps = (card) => partsOf(card).footer;
  const wrapped = footerOps(wrappedCard(OCTOBER));
  assert.ok(wrapped.length > 0, 'the Wrapped card draws no footer');
  assert.deepEqual(wrapped, footerOps(seasonCard(SEASON)));
});

test('a season with nobody on 3 games says what ranks a player', () => {
  const early = STANDINGS.map((entry) => ({ ...entry, gamesPlayed: 2 }));
  assert.deepEqual(rowsUnder(seasonCard({ ...SEASON, leaderboard: early }), 'Top palates'), [['Not ranked yet', '3 games needed']]);
});

test('a season with no name is headed "Season"', () => {
  assert.equal(textsOn(seasonCard({ ...SEASON, season: { name: null } }))[0], 'Season');
});

test('a season with one player on 3 games ranks just them', () => {
  const one = STANDINGS.map((entry) => ({ ...entry, gamesPlayed: entry.userId === 'u3' ? 3 : 2 }));
  assert.deepEqual(rowsUnder(seasonCard({ ...SEASON, leaderboard: one }), 'Top palates'), [['1. Steady Stu', '45 avg']]);
});

test("a season's share names its Champion, without their points", () => {
  assert.equal(seasonShareText(SEASON), '🏆 Grinder Gus is The Tuesday Cellar’s Season 3 Champion! Play your palate on CinCin.');
});

test('a season with no Champion still shares its results', () => {
  assert.equal(seasonShareText({ ...SEASON, awards: [] }), '🏆 The Tuesday Cellar’s Season 3 results are in! Play your palate on CinCin.');
});

test('a season with no awards draws no empty Awards heading', () => {
  assert.ok(!textsOn(seasonCard({ ...SEASON, awards: [] })).includes('Awards'));
});

test('a season with a name of its own is headed by the name and its number', () => {
  assert.equal(textsOn(seasonCard({ ...SEASON, season: { name: 'Harvest Season', number: 3 } }))[0], 'Harvest Season · Season 3');
});

test('a season named for its number is headed by its name alone', () => {
  assert.equal(textsOn(seasonCard({ ...SEASON, season: { name: 'Season 3', number: 3 } }))[0], 'Season 3');
});

test('a season with no name is headed by its number', () => {
  assert.equal(textsOn(seasonCard({ ...SEASON, season: { name: null, number: 2 } }))[0], 'Season 2');
});

test('a season named for any number is headed by its name alone, not given its own number too', () => {
  assert.equal(textsOn(seasonCard({ ...SEASON, season: { name: 'Season 10', number: 1 } }))[0], 'Season 10');
  assert.equal(textsOn(seasonCard({ ...SEASON, season: { name: 'Season7', number: 2 } }))[0], 'Season7');
  // A word that only ends in "season" is no season number
  assert.equal(textsOn(seasonCard({ ...SEASON, season: { name: 'Preseason 2', number: 3 } }))[0], 'Preseason 2 · Season 3');
});

// A name is the season's number only when it is the whole name; any other name keeps its number beside it
for (const [name, number, heading] of [
  ['Summer Season 2026', 3, 'Summer Season 2026 · Season 3'],
  ['Season 1 Redux', 4, 'Season 1 Redux · Season 4'],
  ['Season 2026', 4, 'Season 2026 · Season 4'],
  ['Summer season 3', 3, 'Summer season 3 · Season 3'],
  ['Season 10', 1, 'Season 10'],
  ['Season 3', 3, 'Season 3'],
  ['Preseason 2', 3, 'Preseason 2 · Season 3'],
]) {
  test(`a season named "${name}", its club's season ${number}, is headed "${heading}"`, () => {
    assert.equal(textsOn(seasonCard({ ...SEASON, season: { name, number } }))[0], heading);
  });
}

test("a season's share names the season as its card heads it, number and all", () => {
  const harvest = { ...SEASON, season: { name: 'Harvest', number: 2 } };
  assert.equal(seasonShareText({ ...harvest, awards: [] }), '🏆 The Tuesday Cellar’s Harvest · Season 2 results are in! Play your palate on CinCin.');
  assert.equal(seasonShareText(harvest), '🏆 Grinder Gus is The Tuesday Cellar’s Harvest · Season 2 Champion! Play your palate on CinCin.');
});
