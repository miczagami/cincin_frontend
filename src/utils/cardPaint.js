/**
 * The parts of painting a share card (src/utils/cardCanvas.js, #44) that need only a 2D context,
 * so they can be tested with a stand-in for one.
 */
import { colors, alpha, fonts } from '../theme/brand.js';

/**
 * Set `ctx.font` for `op`'s text at `weight`: at its own size, or, too wide for its room
 * (`op.maxWidth`), smaller, down to 60% of its size. Past that it is squeezed into the room as it's
 * drawn, which reads worse.
 */
function fitFont(ctx, op, weight) {
  let size = op.size;
  ctx.font = `${weight} ${size}px ${fonts.family}`;
  while (op.maxWidth && size - 2 >= op.size * 0.6 && ctx.measureText(op.text).width > op.maxWidth) {
    size -= 2;
    ctx.font = `${weight} ${size}px ${fonts.family}`;
  }
}

/** Draw `op`'s text at its place, squeezed into its room (`op.maxWidth`) when it has one. */
function fillFitted(ctx, op) {
  if (op.maxWidth) ctx.fillText(op.text, op.x, op.y, op.maxWidth);
  else ctx.fillText(op.text, op.x, op.y);
}

/** Paint a layout's text operation (src/utils/shareCards.js) in `fillStyle`, fitted to its room. */
export function paintText(ctx, op, fillStyle) {
  fitFont(ctx, op, op.weight);
  ctx.fillStyle = fillStyle;
  ctx.textAlign = op.align;
  fillFitted(ctx, op);
}

/**
 * Add a rectangle with corners rounded by `radius` to the current path. Safari before 16 has no
 * ctx.roundRect, so there the corners are drawn as arcs.
 */
function roundedRect(ctx, x, y, width, height, radius) {
  if (ctx.roundRect) {
    ctx.roundRect(x, y, width, height, radius);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

/**
 * Paint a layout's pill operation: its text in gold, fitted to its room (`op.maxWidth`) as text is,
 * on a gold-edged lozenge around it.
 */
export function paintPill(ctx, op) {
  fitFont(ctx, op, '600');
  // Squeezed, the text is drawn no wider than its room
  const width = Math.min(ctx.measureText(op.text).width, op.maxWidth ?? Infinity) + 56;
  const height = op.size * 2;
  ctx.beginPath();
  roundedRect(ctx, op.x - width / 2, op.y - op.size * 1.35, width, height, height / 2);
  ctx.fillStyle = alpha(colors.gold, 0.12);
  ctx.fill();
  ctx.strokeStyle = alpha(colors.gold, 0.35);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = colors.gold;
  ctx.textAlign = 'center';
  fillFitted(ctx, op);
}
