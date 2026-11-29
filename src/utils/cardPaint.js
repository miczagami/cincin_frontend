/**
 * The parts of painting a share card (src/utils/cardCanvas.js, #44) that need only a 2D context,
 * so they can be tested with a stand-in for one.
 */
import { colors, alpha, fonts } from '../theme/brand.js';

/**
 * Paint a layout's text operation (src/utils/shareCards.js) in `fillStyle`. Text too wide for its
 * room is set smaller, down to 60% of its size, before it's squeezed, which reads worse.
 */
export function paintText(ctx, op, fillStyle) {
  let size = op.size;
  ctx.font = `${op.weight} ${size}px ${fonts.family}`;
  while (op.maxWidth && size - 2 >= op.size * 0.6 && ctx.measureText(op.text).width > op.maxWidth) {
    size -= 2;
    ctx.font = `${op.weight} ${size}px ${fonts.family}`;
  }
  ctx.fillStyle = fillStyle;
  ctx.textAlign = op.align;
  if (op.maxWidth) ctx.fillText(op.text, op.x, op.y, op.maxWidth);
  else ctx.fillText(op.text, op.x, op.y);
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

/** Paint a layout's pill operation: its text in gold, on a gold-edged lozenge. */
export function paintPill(ctx, op) {
  ctx.font = `600 ${op.size}px ${fonts.family}`;
  const width = ctx.measureText(op.text).width + 56;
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
  ctx.fillText(op.text, op.x, op.y);
}
