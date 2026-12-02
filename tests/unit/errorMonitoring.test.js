// Unit tests: npm run test:unit
// Each test file runs in its own process, so this one's Sentry client is its own
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Sentry from '@sentry/react';
import { startErrorMonitoring } from '../../src/services/errorMonitoring.js';
import { reportError } from '../../src/services/errorReporting.js';

// The events the SDK hands its transport, in place of sending them to Sentry
const sent = [];
const fakeTransport = () => ({
  send: async (envelope) => { sent.push(...envelope[1].filter(([item]) => item.type === 'event').map(([, event]) => event)); return {}; },
  flush: async () => true,
});

const PRODUCTION_BUILD = {
  PROD: true,
  VITE_SENTRY_DSN: 'https://0123456789abcdef@o123.ingest.de.sentry.io/4567',
  VITE_SENTRY_ENVIRONMENT: 'staging',
  VITE_SENTRY_RELEASE: 'cincin-app@1.2.3',
};

startErrorMonitoring(PRODUCTION_BUILD, { transport: fakeTransport });

test("an error a boundary reports reaches Sentry, scrubbed, with the build's environment and release and the boundary that caught it", async () => {
  reportError(new Error('Sign-up failed for jane.citizen@example.com'), { source: 'route' });
  await Sentry.flush(2000);
  const event = sent.at(-1);
  assert.equal(event?.exception.values[0].value, 'Sign-up failed for [email]');
  assert.equal(event.tags?.boundary, 'route');
  assert.equal(event.environment, 'staging');
  assert.equal(event.release, 'cincin-app@1.2.3');
});

test('session replay stays off', () => {
  assert.ok(Sentry.getClient(), 'Sentry started');
  assert.equal(Sentry.getClient().getIntegrationByName('Replay'), undefined);
});

test('a build with no environment set reports under the host it is served from, so preview sites are told apart', async () => {
  // Sevalla gives preview builds the same build variables as production
  globalThis.location = { hostname: 'cincin-app-preview.sevalla.page' };
  startErrorMonitoring({ ...PRODUCTION_BUILD, VITE_SENTRY_ENVIRONMENT: '' }, { transport: fakeTransport });
  reportError(new Error('boom'), { source: 'app' });
  await Sentry.flush(2000);
  assert.equal(sent.at(-1)?.environment, 'cincin-app-preview.sevalla.page');
});

test("an event carries the browser's User-Agent, so Sentry can name the browser and OS, and no other header's value", async () => {
  // Node has a navigator too: the SDK reads the User-Agent from it, as it would in a browser
  globalThis.document = { referrer: 'https://app.playcincin.com/auth/verify-email?token=abc' };
  startErrorMonitoring(PRODUCTION_BUILD, { transport: fakeTransport });
  reportError(new Error('boom'), { source: 'app' });
  await Sentry.flush(2000);
  const { 'User-Agent': userAgent, ...others } = sent.at(-1)?.request?.headers ?? {};
  assert.equal(userAgent, navigator.userAgent);
  assert.deepEqual(Object.values(others).filter((value) => value !== '[Filtered]'), []);
});

test('a long error message is sent cut short, after it is scrubbed, so no shape the cut would split is sent', async () => {
  // The SDK cuts values at its own length before scrubbing sees them, in two where it cuts, so it
  // must cut only past what is sent. Emails before the phone number scrub shorter than they are.
  for (const at of [1000, 4096, 8000, 8192, 16384]) {
    const before = 'guest.number.one@example.com, '.repeat(Math.floor((at - 6) / 30)).padEnd(at - 6, ' ');
    reportError(new Error(`${before}+61 412 345 678 and more`), { source: 'app' });
    await Sentry.flush(2000);
    const value = sent.at(-1)?.exception.values[0].value;
    assert.ok(value.length <= 8192, `${value.length} characters`);
    assert.deepEqual(['+61 4', '412', '345', '678'].filter((part) => value.includes(part)), [], `cut at ${at}`);
  }
});

test("the SDK cuts an error's value only past what scrubEvent reads, so what is sent is as long as scrubEvent sends", async () => {
  // scrubEvent reads 16384 characters of a string: a cut the SDK makes before it may split a shape
  assert.ok(Sentry.getClient().getOptions().maxValueLength > 16384, `${Sentry.getClient().getOptions().maxValueLength}`);
  reportError(new Error(`Failed: ${'x '.repeat(10000)}`), { source: 'app' });
  await Sentry.flush(2000);
  const value = sent.at(-1)?.exception.values[0].value;
  assert.ok(value.length > 8000 && value.endsWith('[cut]'), `${value.length} characters`);
});

test('a console line is scrubbed before the SDK cuts its breadcrumb to 2048 characters, so no part of a shape that cut would split is sent', async () => {
  // The SDK cuts a breadcrumb's message to 2048 characters and "..." when it is added, long before
  // beforeSend sees it
  const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEyMyJ9.c2lnbmF0dXJlLWJ5dGVz';
  const shapes = {
    phone: ['+61 412 345 678', ['412', '345', '678']],
    email: ['jane.citizen@example.com', ['jane', 'citizen', 'exampl']],
    card: ['4242 4242 4242 4242', ['4242']],
    jwt: [jwt, ['eyJ', 'c2ln']],
    iban: ['DE89 3704 0044 0532 0130 00', ['DE89', '3704', '0044', '0532', '0130']],
    link: ['postgresql://cincin:s3cretpass@db/x', ['s3cret', 'cretpass']],
  };
  for (const [name, [shape, parts]] of Object.entries(shapes)) {
    Sentry.getIsolationScope().clearBreadcrumbs();
    Sentry.getCurrentScope().clearBreadcrumbs();
    // The shape at each place from wholly before the cut to wholly after it
    for (let at = 2048 - shape.length; at <= 2048; at += 1) Sentry.addBreadcrumb({ category: 'console', message: `${'x'.repeat(at - 1)} ${shape} and more` });
    // An error of its own each time, as the SDK drops one the same as the last
    reportError(new Error(`Failed with a ${name} in a console line`), { source: 'app' });
    await Sentry.flush(2000);
    const messages = sent.at(-1).breadcrumbs.map((crumb) => crumb.message).filter((message) => message?.startsWith('xxx'));
    assert.equal(messages.length, shape.length + 1, name);
    for (const message of messages) {
      assert.ok(message.length <= 2048, `${name}: ${message.length} characters`);
      assert.deepEqual(parts.filter((part) => message.includes(part)), [], `${name}: ${message.slice(-40)}`);
    }
  }
});

test('a console line of an object that refers to itself is added without its data being read, and its data is sent scrubbed', async () => {
  // A console breadcrumb carries the arguments as they were logged: the SDK makes them safe to read
  // (no cycles, a few levels deep) only before beforeSend, so what reads them as a crumb is added
  // must not walk them
  const guest = { email: 'jane.citizen@example.com', game: 'g-42' };
  for (let i = 0; i < 4; i += 1) guest[`self${i}`] = guest;
  // Each read of the object's fields or keys is counted
  let reads = 0;
  const logged = new Proxy(guest, {
    get: (target, key, receiver) => { reads += 1; return Reflect.get(target, key, receiver); },
    ownKeys: (target) => { reads += 1; return Reflect.ownKeys(target); },
  });
  Sentry.getIsolationScope().clearBreadcrumbs();
  Sentry.getCurrentScope().clearBreadcrumbs();
  Sentry.addBreadcrumb({ category: 'console', level: 'log', message: 'guest [object Object]', data: { arguments: ['guest', logged], logger: 'console' } });
  const readsAsAdded = reads;
  reportError(new Error('Failed after a console line of an object'), { source: 'app' });
  await Sentry.flush(2000);
  assert.equal(readsAsAdded, 0);
  const crumb = sent.at(-1).breadcrumbs.find((c) => c.message === 'guest [object Object]');
  const data = JSON.stringify(crumb.data);
  assert.ok(data.includes('g-42'), data);
  assert.ok(!data.includes('jane') && !data.includes('citizen'), data);
});
