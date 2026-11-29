/**
 * The share cards (#44, decided in #15): Palate Wrapped and the season-end card are one design,
 * drawn by one renderer on a 1080×1920 (9:16) canvas.
 *
 * A card is plain data, { pill, title, stats, sections, footer }. layoutCard() turns it into
 * positioned drawing operations, and src/utils/cardCanvas.js paints them, so what a card shows and
 * where it goes are tested here without a canvas.
 */
import { wrappedStats, wrappedHighlights } from './wrappedSummary.js';

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1920;

const SIDE = 140; // the margin rows keep from each edge
const ROW_HEIGHT = 84;

/** The Palate Wrapped card for a month the API sent. */
export function wrappedCard(wrapped) {
  return {
    pill: `Palate Wrapped · ${wrapped.periodLabel}`,
    title: 'Your Palate DNA',
    stats: wrappedStats(wrapped),
    sections: [{ rows: wrappedHighlights(wrapped) }],
    footer: [{ text: 'playcincin.com', tone: 'muted' }, { text: 'play your palate', tone: 'gold' }],
  };
}

/**
 * The card laid out as drawing operations, in paint order. Each is one of:
 * { type: 'backdrop' }, { type: 'logo', cx, top, width }, { type: 'pill', text, x, y, size },
 * { type: 'text', text, x, y, size, weight, tone, align, maxWidth } or { type: 'rule', x1, x2, y }.
 * Text y is its baseline.
 */
export function layoutCard(card) {
  const cx = CARD_WIDTH / 2;
  const ops = [
    { type: 'backdrop' },
    { type: 'logo', cx, top: 120, width: 280 },
    { type: 'pill', text: card.pill, x: cx, y: 470, size: 28 },
    { type: 'text', text: card.title, x: cx, y: 590, size: 64, weight: '800', tone: 'cream', align: 'center', maxWidth: CARD_WIDTH - 2 * SIDE },
  ];

  let y = 680;
  const stats = card.stats || [];
  if (stats.length > 0) {
    const spacing = CARD_WIDTH / (stats.length + 1);
    stats.forEach((stat, i) => {
      const x = spacing * (i + 1);
      ops.push({ type: 'text', text: stat.value, x, y: y + 90, size: 80, weight: '800', tone: 'gold', align: 'center', maxWidth: spacing - 40 });
      ops.push({ type: 'text', text: stat.label, x, y: y + 140, size: 28, weight: '400', tone: 'muted', align: 'center' });
    });
    y += 200;
  }

  for (const section of card.sections || []) {
    ops.push({ type: 'rule', x1: SIDE - 40, x2: CARD_WIDTH - SIDE + 40, y });
    y += 90;
    if (section.heading) {
      ops.push({ type: 'text', text: section.heading, x: cx, y, size: 34, weight: '700', tone: 'text', align: 'center' });
      y += ROW_HEIGHT;
    }
    for (const row of section.rows) {
      ops.push({ type: 'text', text: row.label, x: SIDE, y, size: 32, weight: '600', tone: 'muted', align: 'left', maxWidth: 380 });
      ops.push({ type: 'text', text: row.value, x: CARD_WIDTH - SIDE, y, size: 36, weight: '700', tone: row.tone || 'cream', align: 'right', maxWidth: 400 });
      y += ROW_HEIGHT;
    }
  }

  const footer = card.footer || [];
  footer.forEach((line, i) => {
    const baseline = CARD_HEIGHT - 120 - (footer.length - 1 - i) * 48;
    ops.push({ type: 'text', text: line.text, x: cx, y: baseline, size: 28, weight: i === 0 ? '600' : '500', tone: line.tone || 'muted', align: 'center', maxWidth: CARD_WIDTH - 2 * 60 });
  });

  return ops;
}
