/**
 * The one place app errors are reported from. The recovery screens call it
 * for every error they catch, and it sends them to error monitoring (Sentry),
 * which does nothing until src/services/errorMonitoring.js has started it.
 * Errors no boundary catches (event handlers, unhandled promise rejections)
 * reach Sentry through its own global handlers.
 *
 * @param {unknown} error - what was thrown
 * @param {{ source: string }} context - which boundary caught it ('route' or 'app')
 */
import { captureException } from '@sentry/react';

export function reportError(error, { source }) {
  console.error('[reportError]', source, error);
  captureException(error, { tags: { boundary: source } });
}
