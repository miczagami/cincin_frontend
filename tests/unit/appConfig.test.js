// Unit tests: npm test
// The app's settings from the API (GET /api/app-config, src/context/appConfigStore.js): the limits
// and flags staff change in the admin dashboard, with the API's defaults until it answers or when it
// can't be reached, and maintenance, which the app shows until it's over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAppConfigStore, REFRESH_MS, MAINTENANCE_REFRESH_MS } from '../../src/context/appConfigStore.js';
import {
  DEFAULT_APP_SETTINGS, readAppSettings, maintenanceMessageOf, freeScansLeft, freeClubLimitText,
} from '../../src/utils/appSettings.js';

/**
 * A store reading from a fake API: `answers` are what its reads get, in turn (an Error fails the
 * read). Its timers only run when the test says (`runTimer`).
 */
function storeWith(...answers) {
  const reads = [];
  const timers = new Map();
  let nextTimer = 0;
  const store = createAppConfigStore({
    load: async ({ fresh }) => {
      reads.push({ fresh });
      const answer = answers.length > 1 ? answers.shift() : answers[0];
      if (answer instanceof Error) throw answer;
      return answer;
    },
    setTimer: (fn, ms) => { nextTimer += 1; timers.set(nextTimer, { fn, ms }); return nextTimer; },
    clearTimer: (id) => { timers.delete(id); },
  });
  const pending = () => [...timers.values()];
  const runTimer = async () => {
    const [[id, { fn }]] = timers;
    timers.delete(id);
    fn();
    await store.getState().refresh(); // the read the timer started
  };
  return { store, reads, pending, runTimer };
}

const SERVED = {
  freeMonthlyScans: 8, freeMaxCellarClubs: 3, freeRoundTimerSecs: 90,
  gameMaxRounds: 30, gameMinTimerSecs: 30, gameMaxTimerSecs: 240, sponsoredBonusPoints: 25,
  maintenanceMode: false, maintenanceMessage: 'Back soon.',
};

test('before the API answers, the app uses the API\'s defaults', () => {
  const { store } = storeWith(SERVED);
  assert.deepEqual(store.getState().settings, DEFAULT_APP_SETTINGS);
  assert.equal(store.getState().loaded, false);
  assert.equal(DEFAULT_APP_SETTINGS.freeMonthlyScans, 5);
  assert.equal(DEFAULT_APP_SETTINGS.freeMaxCellarClubs, 1);
  assert.equal(DEFAULT_APP_SETTINGS.freeRoundTimerSecs, 60);
  assert.equal(DEFAULT_APP_SETTINGS.gameMaxRounds, 20);
  assert.equal(DEFAULT_APP_SETTINGS.gameMinTimerSecs, 45);
  assert.equal(DEFAULT_APP_SETTINGS.gameMaxTimerSecs, 300);
});

test('the settings the API serves replace the defaults', async () => {
  const { store } = storeWith(SERVED);
  await store.getState().refresh();
  assert.equal(store.getState().loaded, true);
  assert.deepEqual(store.getState().settings, { ...DEFAULT_APP_SETTINGS, ...SERVED });
});

test('when the API can\'t be reached, the app keeps the defaults', async () => {
  const { store } = storeWith(new Error('Failed to fetch'));
  await store.getState().refresh();
  assert.deepEqual(store.getState().settings, DEFAULT_APP_SETTINGS);
  assert.equal(store.getState().loaded, false);
});

test('a read that fails after one that worked keeps the settings last read', async () => {
  const { store } = storeWith(SERVED, new Error('Failed to fetch'));
  await store.getState().refresh();
  await store.getState().refresh();
  assert.equal(store.getState().settings.freeMonthlyScans, 8);
});

test('a setting served missing or of the wrong type keeps its default', () => {
  const settings = readAppSettings({ freeMonthlyScans: '8', freeMaxCellarClubs: 2.5, gameMaxRounds: null, maintenanceMessage: '  ' });
  assert.deepEqual(settings, DEFAULT_APP_SETTINGS);
  assert.deepEqual(readAppSettings(undefined), DEFAULT_APP_SETTINGS);
});

test('a shortest guess timer served longer than the longest keeps both timers at their defaults', () => {
  const settings = readAppSettings({ gameMinTimerSecs: 200, gameMaxTimerSecs: 100 });
  assert.equal(settings.gameMinTimerSecs, 45);
  assert.equal(settings.gameMaxTimerSecs, 300);
});

test('reads that overlap share one call to the API', async () => {
  const { store, reads } = storeWith(SERVED);
  await Promise.all([store.getState().refresh(), store.getState().refresh()]);
  assert.equal(reads.length, 1);
});

test('once started, the app reads its settings again every few minutes and picks up a change', async () => {
  const { store, reads, pending, runTimer } = storeWith(SERVED, { ...SERVED, freeMaxCellarClubs: 2 });
  await store.getState().start();
  assert.deepEqual(pending().map((t) => t.ms), [REFRESH_MS]);
  await runTimer();
  assert.equal(store.getState().settings.freeMaxCellarClubs, 2);
  assert.equal(reads.length, 2);
  // Within the minute the browser may keep a copy for
  assert.deepEqual(reads.map((r) => r.fresh), [false, false]);
  store.getState().stop();
  assert.deepEqual(pending(), []);
});

test('the API saying maintenance is on shows it, with its message', async () => {
  const { store } = storeWith({ ...SERVED, maintenanceMode: true, maintenanceMessage: 'Upgrading the cellar.' });
  await store.getState().refresh();
  assert.deepEqual(store.getState().maintenance, { message: 'Upgrading the cellar.' });
});

test('during maintenance the app looks every 20 seconds, past the browser\'s cache, and carries on once it\'s over', async () => {
  const on = { ...SERVED, maintenanceMode: true };
  const { store, reads, pending, runTimer } = storeWith(SERVED, on, SERVED);
  await store.getState().start();
  store.getState().reportMaintenance('Back soon.'); // a call answered 503
  assert.deepEqual(pending().map((t) => t.ms), [MAINTENANCE_REFRESH_MS]);
  let ended = false;
  store.getState().untilMaintenanceEnds().then(() => { ended = true; });

  await runTimer(); // still on
  assert.ok(store.getState().maintenance);
  await runTimer(); // over
  await Promise.resolve();

  assert.equal(store.getState().maintenance, null);
  assert.equal(store.getState().recoveries, 1);
  assert.equal(ended, true);
  assert.deepEqual(reads.map((r) => r.fresh), [false, true, true]);
  assert.deepEqual(pending().map((t) => t.ms), [REFRESH_MS]);
  store.getState().stop();
});

test('a read that set out before a call was answered 503 doesn\'t end maintenance', async () => {
  const answers = [];
  const store = createAppConfigStore({ load: () => new Promise((resolve) => { answers.push(resolve); }) });
  const reading = store.getState().refresh();
  store.getState().reportMaintenance('Back soon.');
  answers[0](SERVED); // maintenance off, as the API had it when the read set out
  await reading;
  assert.deepEqual(store.getState().maintenance, { message: 'Back soon.' });

  // A read that sets out after the 503 ends it
  const next = store.getState().refresh();
  answers[1](SERVED);
  await next;
  assert.equal(store.getState().maintenance, null);
});

test('with no maintenance on, waiting for it to end doesn\'t wait', async () => {
  const { store } = storeWith(SERVED);
  await store.getState().untilMaintenanceEnds();
  assert.equal(store.getState().recoveries, 0);
});

test('only a 503 that says maintenance is maintenance; one without its message gets the default message', () => {
  const response = (status, data) => ({ response: { status, data } });
  assert.equal(maintenanceMessageOf(response(503, { error: 'maintenance', message: 'Back at 3pm.' })), 'Back at 3pm.');
  assert.equal(maintenanceMessageOf(response(503, { error: 'maintenance' })), DEFAULT_APP_SETTINGS.maintenanceMessage);
  assert.equal(maintenanceMessageOf(response(503, { error: 'Service unavailable' })), null);
  assert.equal(maintenanceMessageOf(response(500, { error: 'maintenance' })), null);
  assert.equal(maintenanceMessageOf(new Error('Network Error')), null);
});

test('a Free player\'s scans left this month are counted as the API counts them', () => {
  const now = new Date(2026, 11, 4);
  assert.equal(freeScansLeft({ monthlyScansUsed: 2, scanResetDate: new Date(2026, 11, 1) }, 5, now), 3);
  assert.equal(freeScansLeft({ monthlyScansUsed: 2, scanResetDate: new Date(2026, 11, 1) }, 8, now), 6);
  // Over a limit staff lowered: none left, not fewer than none
  assert.equal(freeScansLeft({ monthlyScansUsed: 7, scanResetDate: new Date(2026, 11, 1) }, 5, now), 0);
  // Last reset in an earlier month, or never: the whole allowance
  assert.equal(freeScansLeft({ monthlyScansUsed: 5, scanResetDate: new Date(2026, 10, 30) }, 5, now), 5);
  assert.equal(freeScansLeft({ monthlyScansUsed: 5, scanResetDate: new Date(2025, 11, 2) }, 5, now), 5);
  assert.equal(freeScansLeft({ monthlyScansUsed: 0, scanResetDate: null }, 5, now), 5);
});

test('a Free player at their club limit is told how many clubs that is', () => {
  assert.equal(freeClubLimitText(1), 'Free accounts can join 1 club');
  assert.equal(freeClubLimitText(3), 'Free accounts can join 3 clubs');
});
