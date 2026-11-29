/**
 * What Palate Wrapped shows, from the fields POST /api/palate/wrapped sends: the on-screen card and
 * the shared image both read these, so they can't drift from the API (#52).
 */

const times = (n) => (n === 1 ? '1 time' : `${n} times`);
/** A change in accuracy, in percentage points. */
function trend(points) {
  if (points > 0) return `+${points} pts`;
  if (points < 0) return `−${-points} pts`;
  return 'level';
}
const titleCase = (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();

/** The three headline numbers the Wrapped screen shows: games, accuracy and the best flavour. */
export function wrappedStats(wrapped) {
  return [
    { key: 'games', label: 'Games', value: String(wrapped.gamesPlayed) },
    { key: 'accuracy', label: 'Accuracy', value: `${wrapped.overallAccuracy}%` },
    { key: 'best', label: 'Best', value: wrapped.topFlavourHit?.category || '—' },
  ];
}

/**
 * The headline numbers on what a player shares (the card): notes found in place of games, so a
 * month's play never reads as a count of drinking sessions (#34, J4). The private screen keeps games.
 */
export function wrappedSharedStats(wrapped) {
  // An API from before notesFound sends none: leave the stat off rather than draw "undefined"
  const notes = typeof wrapped.notesFound === 'number'
    ? [{ key: 'notes', label: 'Notes found', value: String(wrapped.notesFound) }]
    : [];
  return wrappedStats(wrapped).flatMap((stat) => (stat.key === 'games' ? notes : [stat]));
}

/** The month's lines under the headline numbers, each { label, value, tone }: a tone of src/utils/highlightTones.js. */
export function wrappedHighlights(wrapped) {
  const { topFlavourHit, biggestMiss, mostScannedDrinkType, improvementTrend } = wrapped;
  return [
    topFlavourHit && { label: 'Top flavour', value: `${topFlavourHit.category} (found ${times(topFlavourHit.count)})`, tone: 'good' },
    biggestMiss && { label: 'Biggest miss', value: `${biggestMiss.category} (missed ${times(biggestMiss.count)})`, tone: 'bad' },
    mostScannedDrinkType && { label: 'Most played', value: titleCase(mostScannedDrinkType.type), tone: 'plain' },
    // The trend compares the month's first games with its last, so one game has none
    wrapped.gamesPlayed > 1 && { label: 'Accuracy trend', value: trend(improvementTrend), tone: improvementTrend < 0 ? 'bad' : 'good' },
  ].filter(Boolean);
}
