/**
 * The flavour wheel poster (Priority 14): every label of a drink's wheel at 2000px, with the
 * scoring line under it, painted through the share-card pipeline (cardCanvas.js) as a PNG.
 *
 * The wheel is painted straight onto the canvas from wheelLayout.js's segments, not drawn as an SVG
 * image: the canvas then uses the app's own font, and no browser taints it.
 */
import { partitionWheel, layoutWheel, ringRadii, radialFlip, tangentialFlip, TAU } from '../components/wheel/wheelLayout.js';
import { BRAND_FOOTER } from './shareCards.js';
import { colors, fonts } from '../theme/brand.js';
import { drawLogo } from '../components/brand/Logo.jsx';

export const POSTER_WIDTH = 2160;
export const POSTER_HEIGHT = 2920;
export const POSTER_WHEEL_SIZE = 2000;

/** What a pick on each ring scores, as the poster states it. */
export const POSTER_SCORING = 'Flavour group (inner ring) = 1 point · Specific note (outer ring) = 2 points';

/**
 * The poster card for `tree` (GET /api/taxonomy/wheel's): { width, height, ops }, for
 * cardImage(card, { wheel: paintWheel }). Pure: nothing is drawn here.
 */
export function wheelPosterCard(tree) {
  const cx = POSTER_WIDTH / 2;
  const radius = POSTER_WHEEL_SIZE / 2;
  const cy = 640 + radius;
  const segments = layoutWheel(partitionWheel(tree), [0, TAU], radius, { showAll: true, poster: true });
  return {
    width: POSTER_WIDTH,
    height: POSTER_HEIGHT,
    ops: [
      { type: 'backdrop', width: POSTER_WIDTH, height: POSTER_HEIGHT },
      { type: 'logo', cx, top: 110, width: 360 },
      { type: 'text', text: 'The CinCin flavour wheel', x: cx, y: 500, size: 72, weight: '800', tone: 'cream', align: 'center', maxWidth: POSTER_WIDTH - 240 },
      { type: 'text', text: tree?.name || '', x: cx, y: 575, size: 40, weight: '500', tone: 'gold', align: 'center' },
      { type: 'wheel', cx, cy, radius, segments },
      { type: 'text', text: POSTER_SCORING, x: cx, y: 2770, size: 44, weight: '600', tone: 'cream', align: 'center', maxWidth: POSTER_WIDTH - 200 },
      ...BRAND_FOOTER.map((line, i) => ({ type: 'text', text: line.text, x: cx, y: 2850 + i * 48, size: 32, weight: '500', tone: line.tone || 'muted', align: 'center', maxWidth: POSTER_WIDTH - 200 })),
    ],
  };
}

const WEIGHT = { ORIGIN: 500, CLUSTER: 600, DESCRIPTOR: 500 };

/** Write `text` along the circle of radius `r`, centred on `mid`, upright (bottom labels run the other way). */
function textOnArc(ctx, text, mid, r) {
  const flip = tangentialFlip(mid);
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  const span = widths.reduce((a, b) => a + b, 0) / r;
  let along = 0;
  [...text].forEach((ch, i) => {
    const offset = (along + widths[i] / 2) / r;
    const angle = flip ? mid + span / 2 - offset : mid - span / 2 + offset;
    ctx.save();
    ctx.rotate(angle);
    ctx.translate(0, -r);
    if (flip) ctx.rotate(Math.PI);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    along += widths[i];
  });
}

/** Paint a poster's 'wheel' op: its segments, their labels, and the hub. */
export function paintWheel(ctx, { cx, cy, radius, segments }) {
  ctx.translate(cx, cy);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = colors.espresso;
  for (const seg of segments) {
    const path = new Path2D(seg.d);
    ctx.fillStyle = seg.fill;
    ctx.fill(path);
    ctx.stroke(path);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const seg of segments) {
    const { label } = seg;
    if (label.hidden || !label.text) continue;
    const rMid = (seg.r0 + seg.r1) / 2;
    ctx.font = `${WEIGHT[seg.level]} ${label.fontSize}px ${fonts.family}`;
    ctx.fillStyle = seg.ink || colors.text;
    if (label.kind === 'path') {
      textOnArc(ctx, label.text, seg.mid, rMid);
      continue;
    }
    ctx.save();
    if (label.kind === 'radial') {
      ctx.rotate(seg.mid - Math.PI / 2);
      ctx.translate(rMid, 0);
      if (radialFlip(seg.mid)) ctx.rotate(Math.PI);
    } else {
      ctx.rotate(seg.mid);
      ctx.translate(0, -rMid);
      if (tangentialFlip(seg.mid)) ctx.rotate(Math.PI);
    }
    ctx.fillText(label.text, 0, 0);
    ctx.restore();
  }

  const hub = ringRadii(radius).hub[1];
  ctx.beginPath();
  ctx.arc(0, 0, hub, 0, TAU);
  ctx.fillStyle = colors.card;
  ctx.fill();
  ctx.stroke();
  drawLogo(ctx, { cx: 0, top: -hub * 0.62, width: hub * 1.05, variant: 'mark' });
  ctx.font = `500 ${hub * 0.17}px ${fonts.family}`;
  ctx.fillStyle = colors.cream;
  ctx.fillText('play your palate', 0, hub * 0.3);
}

/** The poster of `tree` as a PNG blob. */
export async function wheelPosterImage(tree) {
  const { cardImage } = await import('./cardCanvas.js');
  return cardImage(wheelPosterCard(tree), { wheel: paintWheel });
}
