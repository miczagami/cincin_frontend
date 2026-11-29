/**
 * Starts error monitoring (Sentry) for a production build that has a DSN. Without one, or in
 * development, nothing starts and the app runs as it did: reportError only logs to the console.
 * The setup it follows is in research/error-monitoring.md, on the claude/sharp-gauss-5tdzpq branch.
 *
 * Started from src/errorMonitoringStart.js, the first import of src/main.jsx, so it sees errors
 * from everything after it.
 */
import * as Sentry from '@sentry/react';
import { scrubEvent } from './errorScrubbing.js';

/**
 * @param {Record<string, string | boolean | undefined>} env - the build variables (import.meta.env)
 * @param {{ transport?: Function }} [overrides] - for tests: where events go in place of Sentry
 * @returns {boolean} whether monitoring started
 */
export function startErrorMonitoring(env, { transport } = {}) {
  const dsn = env.VITE_SENTRY_DSN;
  if (!dsn || !env.PROD) return false;
  Sentry.init({
    dsn,
    // Sevalla's build variables apply to preview builds too: unset, each site reports under its host
    environment: env.VITE_SENTRY_ENVIRONMENT || globalThis.location?.hostname,
    // Unset, the release the Sentry build plugin injects (the git commit, when it can tell) is used
    release: env.VITE_SENTRY_RELEASE || undefined,
    ...(transport && { transport }),
    // Error text can carry a player's input at any length. The SDK cuts a value before beforeSend
    // sees it, which could cut a phone number or an email in two and leave half unread, so it cuts
    // only far past what scrubEvent reads: scrubEvent cuts each string itself, after scrubbing it.
    maxValueLength: 65536,
    // No IP, cookies or query strings (tokens and Stripe session IDs travel in URLs), and of the
    // headers only the User-Agent, from which Sentry names the browser and OS
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: { allow: ['User-Agent'] }, response: false },
      urlQueryParams: false,
    },
    // Errors only: no tracing, and no session replay (it records the screen, players' names included)
    beforeSend: scrubEvent,
  });
  return true;
}
