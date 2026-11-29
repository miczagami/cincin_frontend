// Unit tests: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scrubEvent } from '../../src/services/errorScrubbing.js';

// A JWT as the API issues them (header and payload are base64url JSON)
const JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEyMyJ9.c2lnbmF0dXJlLWJ5dGVz';

/** An error event as the SDK would send it after a crash on the age-verification screen. */
function sampleEvent() {
  return {
    event_id: '0123456789abcdef0123456789abcdef',
    platform: 'javascript',
    message: 'Sign-up failed for jane.citizen@example.com',
    exception: {
      values: [{
        type: 'TypeError',
        value: `Cannot read properties of undefined (dateOfBirth=1990-04-12, token=${JWT})`,
        stacktrace: { frames: [{ filename: 'https://app.playcincin.com/assets/index-abc123.js', function: 'submit', lineno: 1, colno: 2345 }] },
      }],
    },
    user: { id: 'user-123', email: 'jane.citizen@example.com', username: 'Jane Citizen', ip_address: '203.0.113.7' },
    request: {
      url: `https://app.playcincin.com/auth/verify-email?token=${JWT}`,
      headers: { 'User-Agent': 'Mozilla/5.0', Cookie: 'cincin_refresh=c00k13', Referer: 'https://app.playcincin.com/subscription/success?session_id=cs_live_a1b2c3' },
      cookies: { refreshToken: 'r3fr3sh' },
    },
    breadcrumbs: [
      { category: 'console', level: 'log', message: `Logged in as jane.citizen@example.com (${JWT}), born 12/04/1990` },
      { category: 'xhr', data: { method: 'POST', url: '/api/auth/age-verify/manual?dob=1990-04-12', status_code: 500 } },
      { category: 'navigation', data: { from: '/auth/verify-email?token=abc', to: '/' } },
      { category: 'console', level: 'error', message: 'GET https://api.playcincin.com/api/auth/verify-email?token=v3r1fy failed' },
      { category: 'console', level: 'warn', message: 'Retry 2 of game=g-42 at 1732870000001 (status: 503)' },
      { category: 'ui.input', message: 'card 4242 4242 4242 4242, cvc 123, or IBAN GB33 BUKB 2020 1555 5555 55', data: { cardNumber: '4242424242424242', cvc: '123', expiry: '12/30' } },
    ],
    extra: {
      player: { id: 'user-123', name: 'Jane Citizen', displayName: 'Jane', firstName: 'Jane', lastName: 'Citizen', dateOfBirth: '1990-04-12', email: 'jane.citizen@example.com' },
      authorization: `Bearer ${JWT}`,
      score: 42,
    },
    contexts: {
      browser: { name: 'Chrome', version: '131.0.0' },
      os: { name: 'Android', version: '15' },
      react: { componentStack: '\n    at AgeVerifyPage\n    at RouteErrorBoundary' },
      form: { email: 'jane.citizen@example.com', pushToken: 'fcm-token-value', iban: 'GB33BUKB20201555555555' },
    },
    tags: { boundary: 'route', note: 'Bearer abc.def.ghi' },
  };
}

const PERSONAL = ['jane.citizen@example.com', 'Jane', 'Citizen', '1990-04-12', '12/04/1990', JWT, 'cs_live_a1b2c3',
  'r3fr3sh', '203.0.113.7', '4242 4242 4242 4242', '4242424242424242', 'fcm-token-value', 'GB33BUKB20201555555555', 'abc.def.ghi', 'v3r1fy',
  'GB33 BUKB 2020 1555 5555 55', 'c00k13'];

test('a scrubbed event holds no email, name, date of birth, token or payment detail anywhere', () => {
  const sent = JSON.stringify(scrubEvent(sampleEvent()));
  assert.deepEqual(PERSONAL.filter((value) => sent.includes(value)), []);
});

test('a scrubbed event keeps what debugging needs: the error, its stack, the player ID, the browser and the page path', () => {
  const event = scrubEvent(sampleEvent());
  assert.equal(event.exception.values[0].type, 'TypeError');
  assert.match(event.exception.values[0].value, /^Cannot read properties of undefined/);
  assert.deepEqual(event.exception.values[0].stacktrace, sampleEvent().exception.values[0].stacktrace);
  assert.deepEqual(event.user, { id: 'user-123' });
  assert.deepEqual(event.contexts.browser, { name: 'Chrome', version: '131.0.0' });
  assert.equal(event.contexts.react.componentStack, sampleEvent().contexts.react.componentStack);
  assert.equal(event.request.url, 'https://app.playcincin.com/auth/verify-email');
  assert.equal(event.breadcrumbs[1].data.url, '/api/auth/age-verify/manual');
  assert.equal(event.breadcrumbs[1].data.status_code, 500);
  // Neither a 13-digit timestamp (no card number: it fails the Luhn check) nor game=g-42 is personal
  assert.equal(event.breadcrumbs[4].message, 'Retry 2 of game=g-42 at 1732870000001 (status: 503)');
  assert.equal(event.extra.score, 42);
  assert.equal(event.tags.boundary, 'route');
});
