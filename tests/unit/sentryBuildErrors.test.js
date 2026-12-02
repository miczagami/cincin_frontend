// Unit tests: npm run test:unit
// A Sentry step that fails during the build (#43) is a warning anyone can find in the build log,
// and never stops the deploy: a Sentry outage shouldn't block one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sentryBuildErrorHandler } from '../../build/sentryBuildErrors.js';

test('a failed source map upload prints one warning line that says so, and lets the build go on', () => {
  const lines = [];
  const handle = sentryBuildErrorHandler((line) => lines.push(line));

  assert.doesNotThrow(() => handle(new Error('API request failed: 401 Unauthorized\n  Check that the auth token is valid')));

  assert.equal(lines.length, 1);
  assert.match(lines[0], /^SENTRY SOURCE MAP UPLOAD FAILED: API request failed: 401 Unauthorized Check that the auth token is valid\b/);
  assert.ok(!lines[0].includes('\n'), 'one line, so a grep of the build log shows all of it');
});
