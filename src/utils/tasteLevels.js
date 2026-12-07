/**
 * Taste levels (Priority 10): how much of a drink's flavour taxonomy a game offers on the wheel and
 * in the guess box's suggestions. Each level shows its own flavours and those of the levels before
 * it. The host picks one at game setup; scoring is the same at every level.
 */
export const TASTE_LEVELS = [
  { value: 'CASUAL', label: 'Casual', desc: 'Everyday flavours' },
  { value: 'ENTHUSIAST', label: 'Enthusiast', desc: 'More notes, and faults' },
  { value: 'EXPERT', label: 'Expert', desc: 'Every note we know' },
];

export const DEFAULT_TASTE_LEVEL = 'CASUAL';

/** `value` if it is a taste level, else the default. */
export function tasteLevelOf(value) {
  const level = String(value || '').toUpperCase();
  return TASTE_LEVELS.some((l) => l.value === level) ? level : DEFAULT_TASTE_LEVEL;
}
