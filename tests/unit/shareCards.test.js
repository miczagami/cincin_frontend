// The share cards (#44): what each card shows, and how the one renderer lays it out on 1080×1920
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wrappedCard, layoutCard } from '../../src/utils/shareCards.js';

/** A month as POST /api/palate/wrapped sends it. */
const OCTOBER = {
  periodLabel: 'October 2026',
  gamesPlayed: 4,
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
  for (const text of ['Palate Wrapped · October 2026', 'Your Palate DNA', '4', 'Games', '62.5%', 'Accuracy', 'cherry', 'Best',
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

test('the Wrapped card fits its 1080×1920 canvas, with no line over another and its footer clear of its content', () => {
  assertFits(wrappedCard(OCTOBER));
});

test('the Wrapped card keeps its footer: the link and the tagline', () => {
  const texts = textsOn(wrappedCard(OCTOBER));
  assert.deepEqual(texts.slice(-2), ['playcincin.com', 'play your palate']);
});
