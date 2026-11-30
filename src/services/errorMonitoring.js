/**
 * Starts error monitoring (Sentry) for a production build that has a DSN. Without one, or in
 * development, nothing starts and the app runs as it did: reportError only logs to the console.
 * The setup it follows is in research/error-monitoring.md, on the claude/sharp-gauss-5tdzpq branch.
 *
 * Started from src/errorMonitoringStart.js, the first import of src/main.jsx, so it sees errors
 * from everything after it.
 */
import * as Sentry from '@sentry/react';
import { scrubAddedBreadcrumb, scrubEvent } from './errorScrubbing.js';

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
    // Error text can carry a player's input at any length. With this set, the SDK (11) cuts an
    // exception's value and the request's URL to it before beforeSend sees them, which could cut a
    // phone number or an email in two. scrubEvent reads only the first 16384 characters of a string
    // and cuts what it sends itself, after scrubbing it, so the SDK cuts only far past what is read.
    maxValueLength: 65536,
    // No IP, cookies or query strings (tokens and Stripe session IDs travel in URLs), and of the
    // headers only the User-Agent, from which Sentry names the browser and OS
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: { allow: ['User-Agent'] }, response: false },
      urlQueryParams: false,
    },
    // The SDK cuts a breadcrumb's message to 2048 characters when it is added, before beforeSend
    // sees it, which could cut a phone number or an email in two: each message is scrubbed as it is
    // added, and cut short under that length itself. The rest of a crumb is scrubbed with its event.
    beforeBreadcrumb: scrubAddedBreadcrumb,
    // Errors only: no tracing, and no session replay (it records the screen, players' names included)
    beforeSend: scrubEvent,
  });
  return true;
}
