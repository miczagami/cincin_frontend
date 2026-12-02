// How a share card's text is fitted to its room (#44): set smaller, down to 60% of its size, and
// squeezed into the room only past that.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paintText, paintPill } from '../../src/utils/cardPaint.js';
import { layoutCard, seasonCard, CARD_WIDTH } from '../../src/utils/shareCards.js';

/**
 * A stand-in for a canvas 2D context: each character is half the font size wide, and what is
 * drawn is recorded with the font size it was drawn at.
 */
function context() {
  const drawn = [];
  const ctx = {
    font: '',
    measureText: (text) => ({ width: text.length * fontSize(ctx.font) * 0.5 }),
    fillText: (text, x, y, maxWidth) => drawn.push({ text, size: fontSize(ctx.font), maxWidth }),
  };
  return { ctx, drawn };
}
const fontSize = (font) => Number(font.match(/(\d+(?:\.\d+)?)px/)[1]);

const title = (text, maxWidth) => ({ type: 'text', text, x: 540, y: 590, size: 64, weight: '800', tone: 'cream', align: 'center', maxWidth });

test('text that fits its room is drawn at its own size', () => {
  const { ctx, drawn } = context();
  paintText(ctx, title('Friday Night Vino', 800), '#fff'); // 17 characters, 544px at 64px
  assert.equal(drawn[0].size, 64);
});

test('text too wide for its room is set at the largest size that fits', () => {
  const { ctx, drawn } = context();
  // 20 characters are 10px wide per px of font size: 500px of room fits them at 50px
  paintText(ctx, title('The Thursday Tasters', 500), '#fff');
  assert.equal(drawn[0].size, 50);
});

test('text that would need less than 60% of its size stops at 60%, and is squeezed into its room', () => {
  const { ctx, drawn } = context();
  // 40 characters would need 25px to fit 500px; 60% of 64px is 38.4px, and sizes step by 2px
  paintText(ctx, title('The Very Long Named Thursday Night Club!', 500), '#fff');
  assert.equal(drawn[0].size, 40);
  assert.equal(drawn[0].maxWidth, 500);
});

test('text can be set at exactly 60% of its size', () => {
  const { ctx, drawn } = context();
  // A stat value at 80px: 60% is 48px, which still leaves "1,000,000" too wide for 100px
  paintText(ctx, { type: 'text', text: '1,000,000', x: 270, y: 770, size: 80, weight: '800', tone: 'gold', align: 'center', maxWidth: 100 }, '#fff');
  assert.equal(drawn[0].size, 48);
});

/** A stand-in 2D context that records the path drawn, with or without roundRect (Safari before 16 has none). */
function pathContext({ roundRect }) {
  const calls = [];
  const record = (name) => (...args) => calls.push([name, ...args]);
  const ctx = {
    font: '',
    measureText: (text) => ({ width: text.length * fontSize(ctx.font) * 0.5 }),
    beginPath: record('beginPath'),
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    arcTo: record('arcTo'),
    closePath: record('closePath'),
    fill: record('fill'),
    stroke: record('stroke'),
    fillText: record('fillText'),
    ...(roundRect && { roundRect: record('roundRect') }),
  };
  return { ctx, calls };
}

// "Season 3" at 28px is 112px wide here, so the pill is 168×56 with fully rounded ends
const PILL = { type: 'pill', text: 'Season 3', x: 540, y: 470, size: 28 };

test('on a context with no roundRect, the pill is outlined with rounded corners all the same', () => {
  const { ctx, calls } = pathContext({ roundRect: false });
  paintPill(ctx, PILL);
  const corners = calls.filter(([name]) => name === 'arcTo');
  assert.equal(corners.length, 4);
  assert.ok(corners.every((corner) => corner[5] === 28), JSON.stringify(corners));
  // Round the box's four corners in turn, from the top edge: the box runs 456–624 across, 432–488 down
  const at = (...points) => points.map(Math.round);
  assert.deepEqual(at(...calls.find(([name]) => name === 'moveTo').slice(1)), [484, 432]);
  assert.deepEqual(corners.map((corner) => at(...corner.slice(1, 5))), [
    [624, 432, 624, 488], [624, 488, 456, 488], [456, 488, 456, 432], [456, 432, 624, 432],
  ]);
  assert.deepEqual(calls.filter(([name]) => ['fill', 'stroke', 'fillText'].includes(name)).map(([name]) => name), ['fill', 'stroke', 'fillText']);
});

test('on a context with roundRect, the pill is outlined with it', () => {
  const { ctx, calls } = pathContext({ roundRect: true });
  paintPill(ctx, PILL);
  const outlines = calls.filter(([name]) => name === 'roundRect');
  assert.deepEqual(outlines.map((outline) => outline.slice(1).map(Math.round)), [[456, 432, 168, 56, 28]]);
  assert.equal(calls.filter(([name]) => name === 'arcTo').length, 0);
});

/** A pill painted on a stand-in context; returns its text as drawn (size, room) and its outline. */
function paintedPill(op, { glyphWidth = 0.5 } = {}) {
  const { ctx, calls } = pathContext({ roundRect: true });
  ctx.measureText = (drawn) => ({ width: drawn.length * fontSize(ctx.font) * glyphWidth });
  let text;
  ctx.fillText = (drawn, x, y, maxWidth) => { text = { text: drawn, size: fontSize(ctx.font), maxWidth }; };
  paintPill(ctx, op);
  const [, x, , width] = calls.find(([name]) => name === 'roundRect');
  return { text, outline: { left: x, right: x + width } };
}

test("a pill's text too wide for its room is set at the largest size that fits", () => {
  // 40 characters are 20px wide per px of font size: 480px of room fits them at 24px
  const { text } = paintedPill({ ...PILL, text: 'Harvest of the Southern Hemisphere Vines', maxWidth: 480 });
  assert.equal(text.size, 24);
});

test("a pill's text that would need less than 60% of its size stops at 60%, and is squeezed into its room", () => {
  // 60 characters at 60% of 28px (16.8px, so 18px in 2px steps) are 540px wide, over 480px
  const { text } = paintedPill({ ...PILL, text: 'The Very Long Named Southern Hemisphere Harvest Club Season!', maxWidth: 480 });
  assert.equal(text.size, 18);
  assert.equal(text.maxWidth, 480);
});

test("a pill squeezed into its room is outlined around its room, not around the text's full width", () => {
  const { outline } = paintedPill({ ...PILL, text: 'The Very Long Named Southern Hemisphere Harvest Club Season!', maxWidth: 480 });
  // The room and 28px each side, centred on 540
  assert.deepEqual([outline.left, outline.right], [272, 808]);
});

test("the season card's pill stays inside the card, even for the longest season name the API takes", () => {
  // 50 characters, the API's most, each as wide as its font size, as a capital W is
  const card = seasonCard({ clubName: 'The Tuesday Cellar', season: { name: 'W'.repeat(50), number: 12 }, leaderboard: [], awards: [] });
  const pill = layoutCard(card).find((op) => op.type === 'pill');
  const { outline } = paintedPill(pill, { glyphWidth: 1 });
  assert.ok(outline.left >= 0 && outline.right <= CARD_WIDTH, `the pill runs ${outline.left} to ${outline.right}`);
});
