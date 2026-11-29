/**
 * The tones a Palate Wrapped highlight is shown in (src/utils/wrappedSummary.js, #52): good, bad or
 * plain. The on-screen card and the shared image both read them from here, so they can't disagree.
 */
import { colors } from '../theme/brand.js';

/** Each tone: its Tailwind class on screen, and its colour on the card's canvas. */
export const HIGHLIGHT_TONES = {
  good: { className: 'text-cin-green', color: colors.green },
  bad: { className: 'text-cin-red', color: colors.red },
  plain: { className: 'text-cin-cream', color: colors.cream },
};
