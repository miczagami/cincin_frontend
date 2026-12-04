/**
 * Game setup limits (#34): the server accepts from 1 round up to `gameMaxRounds`, and a guess timer
 * from `gameMinTimerSecs` to `gameMaxTimerSecs`, on create and offline sync, and answers anything
 * else with a 400. A Free host's game always has the `freeRoundTimerSecs` guess timer. Staff change
 * these in the admin dashboard; the app reads them from the API (context/appConfigStore.js), so
 * each function here takes them as `limits`, the API's defaults when left out.
 */

import { DEFAULT_APP_SETTINGS } from './appSettings.js';

export const MIN_ROUNDS = 1;

/** The rounds and guess timers setup offers, those of them inside the limits */
const ROUND_STEPS = [5, 10, 15, 20];
const GUESS_TIMER_STEPS = [45, 60, 90, 120];

/** What setup starts on, or the nearest choice to it inside the limits */
export const DEFAULT_ROUNDS = 20;
export const DEFAULT_GUESS_TIMER = 60;

/** The choice in `options` nearest `value` (the lower of two as near). */
const nearest = (options, value) => options.reduce(
  (best, option) => (Math.abs(option - value) < Math.abs(best - value) ? option : best),
  options[0],
);

/** The numbers of rounds setup offers: the usual ones up to the most allowed, and that most. */
export function roundOptions(limits = DEFAULT_APP_SETTINGS) {
  const most = limits.gameMaxRounds;
  const options = ROUND_STEPS.filter((rounds) => rounds <= most);
  return options.includes(most) ? options : [...options, most];
}

/** The guess timers a Pro host can choose: the usual ones inside the limits, else the limits. */
export function guessTimerOptions(limits = DEFAULT_APP_SETTINGS) {
  const { gameMinTimerSecs: min, gameMaxTimerSecs: max } = limits;
  const options = GUESS_TIMER_STEPS.filter((secs) => secs >= min && secs <= max);
  return options.length > 0 ? options : [...new Set([min, max])];
}

/**
 * The guess timers game setup shows, each locked or not for this player: a Free host's game has
 * the Free guess timer, shown among the others; a Pro host picks any.
 */
export function guessTimerChoices(isPro, limits = DEFAULT_APP_SETTINGS) {
  const options = guessTimerOptions(limits);
  if (isPro) return options.map((value) => ({ value, locked: false }));
  const free = limits.freeRoundTimerSecs;
  const shown = options.includes(free) ? options : [...options, free].sort((a, b) => a - b);
  return shown.map((value) => ({ value, locked: value !== free }));
}

/** The rounds and guess timer setup starts on. */
export function defaultGameSetup(limits = DEFAULT_APP_SETTINGS) {
  return {
    maxRounds: nearest(roundOptions(limits), DEFAULT_ROUNDS),
    roundTimer: nearest(guessTimerOptions(limits), DEFAULT_GUESS_TIMER),
  };
}

/**
 * Game setup's rounds and guess timer (`maxRounds`, `roundTimer`) as choices it offers this host:
 * each one it no longer offers (the limits changed) becomes the nearest that it does. A Free
 * host's guess timer is the Free one.
 */
export function setupWithinLimits(config, isPro, limits = DEFAULT_APP_SETTINGS) {
  const rounds = roundOptions(limits);
  const timers = guessTimerOptions(limits);
  const within = (options, value, fallback) => (options.includes(value) ? value : nearest(options, value ?? fallback));
  return {
    ...config,
    maxRounds: within(rounds, config.maxRounds, DEFAULT_ROUNDS),
    roundTimer: isPro ? within(timers, config.roundTimer, DEFAULT_GUESS_TIMER) : limits.freeRoundTimerSecs,
  };
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** The game's settings with its rounds and guess timer brought inside the server's limits. */
export function withinGameLimits(config, limits = DEFAULT_APP_SETTINGS) {
  return {
    ...config,
    maxRounds: clamp(config.maxRounds, MIN_ROUNDS, limits.gameMaxRounds),
    roundTimerSecs: clamp(config.roundTimerSecs, limits.gameMinTimerSecs, limits.gameMaxTimerSecs),
  };
}
