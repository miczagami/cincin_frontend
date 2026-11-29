// How a share card's text is fitted to its room (#44): set smaller, down to 60% of its size, and
// squeezed into the room only past that.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paintText } from '../../src/utils/cardPaint.js';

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
