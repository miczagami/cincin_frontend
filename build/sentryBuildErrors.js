/**
 * What the Sentry build plugin (vite.config.js) does when one of its steps fails: uploading the
 * source maps, creating the release or injecting debug IDs. Each failed step prints one warning line
 * that starts "SENTRY SOURCE MAP UPLOAD FAILED", so the deploy's build log shows it, and lets the
 * build go on. With Sentry unreachable, that is two lines: one for the release, one for the upload.
 * A revoked token or a Sentry outage shouldn't stop a deploy. That deploy's errors reach Sentry
 * with minified stack traces until a build uploads its maps.
 *
 * Source maps left in the output are still caught: `npm run build` fails on them
 * (build/sourceMapCheck.js).
 */

/** The plugin's `errorHandler`, warning through `warn` (console.warn by default). */
export function sentryBuildErrorHandler(warn = console.warn) {
  return (err) => {
    const reason = String(err?.message ?? err).replace(/\s+/g, ' ').trim();
    warn(`SENTRY SOURCE MAP UPLOAD FAILED: ${reason}. This deploy's errors will reach Sentry with minified stack traces.`);
  };
}
