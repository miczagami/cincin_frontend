/**
 * The parts of painting a share card (src/utils/cardCanvas.js, #44) that need only a 2D context,
 * so they can be tested with a stand-in for one.
 */
import { fonts } from '../theme/brand.js';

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
