/**
 * Paints a share card (src/utils/shareCards.js) on a 1080×1920 canvas and hands it back as a PNG.
 * The one card renderer for Palate Wrapped and the season-end card (#44).
 */
import { drawLogo } from '../components/brand/Logo';
import { colors, alpha, fonts } from '../theme/brand';
import { CARD_WIDTH, CARD_HEIGHT, layoutCard } from './shareCards';
import { HIGHLIGHT_TONES } from './highlightTones';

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
      ctx.fillStyle = colors.espresso;
      ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
      const glow = ctx.createRadialGradient(CARD_WIDTH / 2, 420, 60, CARD_WIDTH / 2, 420, 720);
      glow.addColorStop(0, alpha(colors.merlot, 0.55));
      glow.addColorStop(1, alpha(colors.merlot, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, CARD_WIDTH, 1200);
      break;
    }
    case 'logo':
      drawLogo(ctx, { cx: op.cx, top: op.top, width: op.width });
      break;
    case 'pill': {
      ctx.font = `600 ${op.size}px ${fonts.family}`;
      const width = ctx.measureText(op.text).width + 56;
      const height = op.size * 2;
      ctx.beginPath();
      ctx.roundRect(op.x - width / 2, op.y - op.size * 1.35, width, height, height / 2);
      ctx.fillStyle = alpha(colors.gold, 0.12);
      ctx.fill();
      ctx.strokeStyle = alpha(colors.gold, 0.35);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = colors.gold;
      ctx.textAlign = 'center';
      ctx.fillText(op.text, op.x, op.y);
      break;
    }
    case 'text': {
      // Text too wide for its room is set smaller (down to 60%) before it's squeezed, which reads worse
      let size = op.size;
      ctx.font = `${op.weight} ${size}px ${fonts.family}`;
      while (op.maxWidth && size > op.size * 0.6 && ctx.measureText(op.text).width > op.maxWidth) {
        size -= 2;
        ctx.font = `${op.weight} ${size}px ${fonts.family}`;
      }
      ctx.fillStyle = TONES[op.tone] || colors.cream;
      ctx.textAlign = op.align;
      if (op.maxWidth) ctx.fillText(op.text, op.x, op.y, op.maxWidth);
      else ctx.fillText(op.text, op.x, op.y);
      break;
    }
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

/** Draw `card` on a fresh 1080×1920 canvas and resolve to its PNG. */
export async function cardImage(card) {
  await fontsReady();
  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  for (const op of layoutCard(card)) paint(ctx, op);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The card could not be drawn'))), 'image/png');
  });
}
