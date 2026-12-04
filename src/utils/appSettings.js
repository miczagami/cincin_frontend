/**
 * The limits and flags staff change in the admin dashboard without a deploy, as the API serves
 * them to the app (GET /api/app-config: cincin_backend settingsService.publicSettings()). The API
 * always enforces them; the app reads them so its choices and wording agree with what it enforces.
 *
 * Until the API has answered, or when it can't be reached, the app uses DEFAULT_APP_SETTINGS: the
 * API's own defaults (cincin_backend src/config).
 */

export const DEFAULT_APP_SETTINGS = Object.freeze({
  /** Bottles a Free player can scan each calendar month */
  freeMonthlyScans: 5,
  /** Cellar Clubs a Free player can be in */
  freeMaxCellarClubs: 1,
  /** The guess timer a game a Free player hosts always uses (seconds) */
  freeRoundTimerSecs: 60,
  /** A host chooses from 1 up to this many rounds */
  gameMaxRounds: 20,
  /** The shortest and longest guess timer a Pro host can choose (seconds) */
  gameMinTimerSecs: 45,
  gameMaxTimerSecs: 300,
  /** A lobby nobody starts in this time expires. Not served by the API yet: the default holds */
  lobbyTimeoutMinutes: 10,
  /** The flat bonus for a sponsored bottle, once per player */
  sponsoredBonusPoints: 10,
  maintenanceMode: false,
  maintenanceMessage: 'CinCin is down for maintenance. Please try again shortly.',
});

const isValid = (fallback, value) => {
  switch (typeof fallback) {
    case 'number': return Number.isInteger(value) && value >= 0;
    case 'boolean': return typeof value === 'boolean';
    case 'string': return typeof value === 'string' && value.trim() !== '';
    default: return false;
  }
};

/**
 * The settings the app uses, from what the API served (`served`, the `settings` of its answer):
 * each one it served with the right type, the default for any other. A pair the API keeps in order
 * (the shortest guess timer no longer than the longest) that arrives out of order is ignored.
 */
export function readAppSettings(served) {
  const settings = { ...DEFAULT_APP_SETTINGS };
  if (served && typeof served === 'object') {
    for (const key of Object.keys(DEFAULT_APP_SETTINGS)) {
      if (isValid(DEFAULT_APP_SETTINGS[key], served[key])) settings[key] = served[key];
    }
  }
  if (settings.gameMinTimerSecs > settings.gameMaxTimerSecs) {
    settings.gameMinTimerSecs = DEFAULT_APP_SETTINGS.gameMinTimerSecs;
    settings.gameMaxTimerSecs = DEFAULT_APP_SETTINGS.gameMaxTimerSecs;
  }
  if (settings.gameMaxRounds < 1) settings.gameMaxRounds = DEFAULT_APP_SETTINGS.gameMaxRounds;
  return settings;
}

/**
 * The maintenance message when `err` (an API call's error) is the API turning players away for
 * maintenance (503 `{ error: "maintenance", message }`), or null when it isn't.
 */
export function maintenanceMessageOf(err) {
  const { status, data } = err?.response || {};
  if (status !== 503 || data?.error !== 'maintenance') return null;
  return isValid('', data.message) ? data.message : DEFAULT_APP_SETTINGS.maintenanceMessage;
}

/**
 * How many of this month's `monthlyScans` a Free `user` (their profile: monthlyScansUsed and
 * scanResetDate) has left, counted as the API counts them: the allowance starts afresh in a
 * calendar month after the last reset.
 */
export function freeScansLeft(user, monthlyScans, now = new Date()) {
  const reset = user?.scanResetDate ? new Date(user.scanResetDate) : null;
  if (!reset || Number.isNaN(reset.getTime())
    || reset.getMonth() !== now.getMonth() || reset.getFullYear() !== now.getFullYear()) {
    return monthlyScans;
  }
  return Math.max(0, monthlyScans - (user.monthlyScansUsed || 0));
}

/** What a Free player in as many Cellar Clubs as they can be in (`maxClubs`) is told. */
export function freeClubLimitText(maxClubs) {
  return `Free accounts can join ${maxClubs} ${maxClubs === 1 ? 'club' : 'clubs'}`;
}
