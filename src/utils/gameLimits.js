/**
 * Game setup limits (#34): the server accepts 1–20 rounds and a 45–300 s guess timer on create
 * and offline sync (miczagami/cincin_backend b2e2a7c), and answers anything else with a 400.
 */

export const MIN_ROUNDS = 1;
export const MAX_ROUNDS = 20;
export const MIN_GUESS_TIMER = 45;
export const MAX_GUESS_TIMER = 300;

export const ROUND_OPTIONS = [5, 10, 15, 20];
export const GUESS_TIMER_OPTIONS = [45, 60, 90, 120];
export const DEFAULT_ROUNDS = 20;
export const DEFAULT_GUESS_TIMER = 60;
/** A free player's guess timer is fixed (the server sets it too); Pro players pick their own. */
export const FREE_GUESS_TIMER = 60;

/** The guess timers game setup shows, each locked or not for this player. */
export function guessTimerChoices(isPro) {
  return GUESS_TIMER_OPTIONS.map((value) => ({ value, locked: !isPro && value !== FREE_GUESS_TIMER }));
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** The game's settings with its rounds and guess timer brought inside the server's limits. */
export function withinGameLimits(config) {
  return {
    ...config,
    maxRounds: clamp(config.maxRounds, MIN_ROUNDS, MAX_ROUNDS),
    roundTimerSecs: clamp(config.roundTimerSecs, MIN_GUESS_TIMER, MAX_GUESS_TIMER),
  };
}
