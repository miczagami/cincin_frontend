/**
 * The share cards (#44, decided in #15): Palate Wrapped and the season-end card are one design,
 * drawn by one renderer on a 1080×1920 (9:16) canvas.
 *
 * A card is plain data, { pill, title, stats, sections, footer }. layoutCard() turns it into
 * positioned drawing operations, and src/utils/cardCanvas.js paints them, so what a card shows and
 * where it goes are tested here without a canvas.
 */
import { wrappedSharedStats, wrappedHighlights } from './wrappedSummary.js';

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1920;

const SIDE = 140; // the margin rows keep from each edge
const ROW_HEIGHT = 84;

/**
 * The footer every share card signs off with (#15, J7 on #44): the link and the responsible-tasting
 * line, one line, drawn by layoutCard() at the same size and place on every card.
 */
export const BRAND_FOOTER = Object.freeze([
  Object.freeze({ text: 'playcincin.com · Taste responsibly · Sip or spit · 18+', tone: 'muted' }),
]);

/** The Palate Wrapped card for a month the API sent. */
export function wrappedCard(wrapped) {
  return {
    pill: `Palate Wrapped · ${wrapped.periodLabel}`,
    title: 'Your Palate DNA',
    stats: wrappedSharedStats(wrapped),
    sections: [{ rows: wrappedHighlights(wrapped) }],
    footer: BRAND_FOOTER,
  };
}

/**
 * The words a Palate Wrapped share sends with its card (no link). Like the card, it counts notes
 * found, never games (#34, J4), and leaves the count out when an older API sends none.
 */
export function wrappedShareText(wrapped) {
  const found = typeof wrapped.notesFound === 'number'
    ? `, ${wrapped.notesFound} ${wrapped.notesFound === 1 ? 'note' : 'notes'} found`
    : '';
  const topFlavour = wrapped.topFlavourHit?.category;
  const parts = [
    '🍷 My CinCin Palate Profile:',
    `${wrapped.overallAccuracy}% accuracy${found}.`,
    topFlavour ? `Top flavour: ${topFlavour}.` : null,
    'Check out CinCin!',
  ];
  return parts.filter(Boolean).join(' ');
}

/**
 * The card laid out as drawing operations, in paint order. Each is one of:
 * { type: 'backdrop' }, { type: 'logo', cx, top, width }, { type: 'pill', text, x, y, size, maxWidth },
 * { type: 'text', text, x, y, size, weight, tone, align, maxWidth } or { type: 'rule', x1, x2, y }.
 * Text y is its baseline.
 */
export function layoutCard(card) {
  const cx = CARD_WIDTH / 2;
  const ops = [
    { type: 'backdrop' },
    { type: 'logo', cx, top: 120, width: 280 },
    { type: 'pill', text: card.pill, x: cx, y: 470, size: 28, maxWidth: CARD_WIDTH - 2 * SIDE },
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

  // A section with no rows (a season with no awards) is left off, heading and all
  for (const section of (card.sections || []).filter((s) => s.rows.length > 0)) {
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

/** Fewer games than this don't rank a player for the season (#34, the Steady Palate minimum). */
export const MIN_RANKED_GAMES = 3;

/**
 * The season's top 3 by average score per game, among players with MIN_RANKED_GAMES games or more
 * (#34). A tie goes to the name that sorts first.
 */
export function seasonTopThree(leaderboard) {
  return leaderboard
    .filter((entry) => entry.gamesPlayed >= MIN_RANKED_GAMES)
    .sort((a, b) => b.averageScore - a.averageScore || a.displayName.localeCompare(b.displayName))
    .slice(0, 3);
}

/** The awards the season card names (#15), in the order it names them. */
const CARD_AWARDS = ['Champion', 'Sharpest Palate', 'Steady Palate'];

/**
 * What heads the season card, and its results screen: the season's name and number (#15), as
 * "Harvest Season · Season 3". `season.number` counts the club's seasons from its first; with no
 * number, the name alone.
 */
export function seasonHeading(season) {
  const numbered = season.number ? `Season ${season.number}` : null;
  if (!season.name) return numbered || 'Season';
  // A name that is just "Season <a number>" keeps it, and isn't given a second number. Four digits read as a year ("Season 2026"), so that name still gets its number
  if (!numbered || /^\s*season\s*\d{1,3}\s*$/i.test(season.name)) return season.name;
  return `${season.name} · ${numbered}`;
}

/**
 * The season-end card (#15): the club and season, the top 3 by average score and the award
 * winners. It shows no game counts, point totals, drink counts or volume stats.
 */
export function seasonCard({ clubName, season, leaderboard, awards }) {
  const ranked = seasonTopThree(leaderboard);
  return {
    pill: seasonHeading(season),
    title: clubName,
    stats: [],
    sections: [{
      heading: 'Top palates',
      rows: ranked.length > 0
        ? ranked.map((entry, i) => ({ label: `${i + 1}. ${entry.displayName}`, value: `${entry.averageScore} avg`, tone: 'gold' }))
        : [{ label: 'Not ranked yet', value: `${MIN_RANKED_GAMES} games needed`, tone: 'muted' }],
    }, {
      heading: 'Awards',
      // By label: the club store lists awards with the names the app shows (Iron Stomach reads as Steady Palate)
      rows: CARD_AWARDS.flatMap((label) => awards.filter((a) => a.label === label).slice(0, 1))
        .map((award) => ({ label: award.label, value: award.winnerName, tone: 'cream' })),
    }],
    footer: BRAND_FOOTER,
  };
}

/** The words a season-end share sends with its card (no link): who won, never their points. */
export function seasonShareText({ clubName, season, awards }) {
  // Named as the card heads it, so the words and the card agree
  const seasonName = `${clubName}’s ${seasonHeading(season)}`;
  const champion = awards.find((award) => award.label === 'Champion')?.winnerName;
  const news = champion ? `${champion} is ${seasonName} Champion!` : `${seasonName} results are in!`;
  return `🏆 ${news} Play your palate on CinCin.`;
}
