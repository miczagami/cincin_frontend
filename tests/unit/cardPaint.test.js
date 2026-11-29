// How a share card's text is fitted to its room (#44): set smaller, down to 60% of its size, and
// squeezed into the room only past that.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paintText, paintPill } from '../../src/utils/cardPaint.js';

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
