/**
 * Paints a share card (src/utils/shareCards.js) on a 1080×1920 canvas and hands it back as a PNG.
 * The one card renderer for Palate Wrapped and the season-end card (#44), and the flavour wheel
 * poster (Priority 14), which brings its own size, its laid-out ops and a painter for its wheel.
 */
import { drawLogo } from '../components/brand/Logo';
import { colors, alpha } from '../theme/brand';
import { CARD_WIDTH, CARD_HEIGHT, layoutCard } from './shareCards';
import { HIGHLIGHT_TONES } from './highlightTones';
import { paintText, paintPill } from './cardPaint';

const TONES = {
  cream: colors.cream,
  text: colors.text,
  muted: colors.muted,
  gold: colors.gold,
  ...Object.fromEntries(Object.entries(HIGHLIGHT_TONES).map(([tone, { color }]) => [tone, color])),
};

/** Canvas text doesn't wait for web fonts, so load the card's Poppins weights first. */
function fontsReady() {
  if (!document.fonts) return Promise.resolve();
  return Promise.all(['400', '500', '600', '700', '800'].map((weight) => document.fonts.load(`${weight} 32px Poppins`)))
    .catch(() => {});
}

function paint(ctx, op) {
  switch (op.type) {
    case 'backdrop': {
      const width = op.width || CARD_WIDTH;
      const height = op.height || CARD_HEIGHT;
      ctx.fillStyle = colors.espresso;
      ctx.fillRect(0, 0, width, height);
      const glow = ctx.createRadialGradient(width / 2, 420, 60, width / 2, 420, 720);
      glow.addColorStop(0, alpha(colors.merlot, 0.55));
      glow.addColorStop(1, alpha(colors.merlot, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, 1200);
      break;
    }
    case 'logo':
      drawLogo(ctx, { cx: op.cx, top: op.top, width: op.width });
      break;
    case 'pill':
      paintPill(ctx, op);
      break;
    case 'text':
      paintText(ctx, op, TONES[op.tone] || colors.cream);
      break;
    case 'rule':
      ctx.strokeStyle = colors.border;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(op.x1, op.y);
      ctx.lineTo(op.x2, op.y);
      ctx.stroke();
      break;
    default:
      break;
  }
}

/**
 * Draw `card` on a fresh canvas and resolve to its PNG: 1080×1920 and laid out by layoutCard(),
 * unless the card brings its own `width`, `height` and `ops`. `painters` paint op types of the
 * card's own ({ wheel: paintWheel }), each called as painter(ctx, op).
 */
export async function cardImage(card, painters = {}) {
  await fontsReady();
  const canvas = document.createElement('canvas');
  canvas.width = card.width || CARD_WIDTH;
  canvas.height = card.height || CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  for (const op of card.ops || layoutCard(card)) {
    if (painters[op.type]) {
      ctx.save();
      painters[op.type](ctx, op);
      ctx.restore();
    } else paint(ctx, op);
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The card could not be drawn'))), 'image/png');
  });
}
