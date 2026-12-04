/**
 * The app's settings from the API (GET /api/app-config, no sign-in): the limits and flags staff
 * change in the admin dashboard without a deploy (utils/appSettings.js), and whether the API is
 * down for maintenance.
 *
 * Read at startup (main.jsx, with services/appConfigApi.js) and every REFRESH_MS after. Until the API answers, or while it can't
 * be reached, the app uses the last settings it read (the API's defaults, before the first).
 *
 * Maintenance: the API turns players away with 503 `{ error: "maintenance", message }` (the API
 * client reports each one here), and app-config says so too. While it lasts, the app shows the
 * maintenance screen (MaintenanceGate) and reads app-config every MAINTENANCE_REFRESH_MS, past the
 * browser's cache, to see it end. When it ends, `recoveries` counts up, and the screens under it
 * load afresh.
 */

import { create } from 'zustand';
import { DEFAULT_APP_SETTINGS, readAppSettings } from '../utils/appSettings.js';

/** How often the app reads its settings again */
export const REFRESH_MS = 5 * 60 * 1000;
/** How often it looks whether maintenance has ended */
export const MAINTENANCE_REFRESH_MS = 20 * 1000;

/**
 * A store of the app's settings that reads them with `load({ fresh })` (which resolves to the
 * settings the API served: services/appConfigApi.js, given here or to start), on timers set with
 * `setTimer` and `clearTimer`.
 */
export function createAppConfigStore({
  load,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  let loader = load;
  let started = false;
  let timer = null;
  let reading = null;
  // Counts the times the API has said maintenance is on, so that a read that set out before the
  // latest of them can't end it: the API's instances can take a while to agree
  let maintenanceReports = 0;
  let waiting = [];

  return create((set, get) => {
    const scheduleNextRead = () => {
      clearTimer(timer);
      timer = started
        ? setTimer(() => { get().refresh(); }, get().maintenance ? MAINTENANCE_REFRESH_MS : REFRESH_MS)
        : null;
    };

    return {
      /** The settings in use (utils/appSettings.js) */
      settings: DEFAULT_APP_SETTINGS,
      /** Whether they have come from the API (rather than being the defaults) */
      loaded: false,
      /** `{ message }` while the API is down for maintenance, else null */
      maintenance: null,
      /** How many times maintenance has ended */
      recoveries: 0,

      /**
       * Read the settings again. One read at a time: a call made while one is under way shares it.
       * A failed read keeps the settings in use. `fresh` skips the browser's cached copy, as every
       * read during maintenance does.
       */
      refresh: ({ fresh = false } = {}) => {
        if (!reading) {
          const reportsBefore = maintenanceReports;
          reading = (async () => {
            try {
              if (!loader) throw new Error('Nothing to read the settings with yet');
              const settings = readAppSettings(await loader({ fresh: fresh || Boolean(get().maintenance) }));
              set({ settings, loaded: true });
              if (settings.maintenanceMode) get().reportMaintenance(settings.maintenanceMessage);
              else if (maintenanceReports === reportsBefore) get().endMaintenance();
            } catch {
              // Not reached, or not understood: the settings in use stay
            } finally {
              reading = null;
              scheduleNextRead();
            }
          })();
        }
        return reading;
      },

      /** Read the settings now (with `load`, when given), and every so often from now on. */
      start: ({ load: startLoad } = {}) => {
        if (startLoad) loader = startLoad;
        started = true;
        return get().refresh();
      },

      /** Stop reading the settings every so often. */
      stop: () => {
        started = false;
        scheduleNextRead();
      },

      /** The API said it is down for maintenance, with `message` for players. */
      reportMaintenance: (message) => {
        maintenanceReports += 1;
        const already = Boolean(get().maintenance);
        set({ maintenance: { message: message || get().settings.maintenanceMessage } });
        // Look again soon, to see it end
        if (!already) scheduleNextRead();
      },

      /** Maintenance is over: the app carries on. */
      endMaintenance: () => {
        if (!get().maintenance) return;
        set((s) => ({ maintenance: null, recoveries: s.recoveries + 1 }));
        const resume = waiting;
        waiting = [];
        resume.forEach((resolve) => resolve());
        scheduleNextRead();
      },

      /** Resolves once the API is no longer down for maintenance (at once, when it isn't). */
      untilMaintenanceEnds: () => (get().maintenance
        ? new Promise((resolve) => { waiting.push(resolve); })
        : Promise.resolve()),
    };
  });
}

const useAppConfigStore = createAppConfigStore();

export default useAppConfigStore;

/** The settings in use, outside React (for a component, use useAppSettings). */
export const appSettings = () => useAppConfigStore.getState().settings;

/** The settings in use, for a component: it renders again when they change. */
export const useAppSettings = () => useAppConfigStore((s) => s.settings);
