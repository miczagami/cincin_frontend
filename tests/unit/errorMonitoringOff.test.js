// Unit tests: npm run test:unit
// Each test file runs in its own process, so nothing here sees another file's Sentry client
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Sentry from '@sentry/react';
import { startErrorMonitoring } from '../../src/services/errorMonitoring.js';
import { reportError } from '../../src/services/errorReporting.js';

const sent = [];
const fakeTransport = () => ({ send: async (envelope) => { sent.push(envelope); return {}; }, flush: async () => true });
const DSN = 'https://0123456789abcdef@o123.ingest.de.sentry.io/4567';

test('a production build with no DSN starts no monitoring, and a reported error is only logged', async (t) => {
  assert.equal(startErrorMonitoring({ PROD: true, VITE_SENTRY_DSN: '' }, { transport: fakeTransport }), false);
  const logged = t.mock.method(console, 'error', () => {});
  const error = new Error('boom');
  reportError(error, { source: 'app' });
  await Sentry.flush(500);
  assert.deepEqual(sent, []);
  assert.deepEqual(logged.mock.calls.map((call) => call.arguments), [['[reportError]', 'app', error]]);
});

test('a development build sends nothing, even with a DSN', async (t) => {
  assert.equal(startErrorMonitoring({ PROD: false, DEV: true, VITE_SENTRY_DSN: DSN }, { transport: fakeTransport }), false);
  t.mock.method(console, 'error', () => {});
  reportError(new Error('boom'), { source: 'route' });
  await Sentry.flush(500);
  assert.deepEqual(sent, []);
});
