// Unit tests: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startAnalytics, track, analyticsClientId, GTM_SCRIPT } from '../../src/services/analytics.js';

/** A window on `hostname` that keeps the scripts added to it. */
function fakeWindow(hostname = 'app.playcincin.com') {
  const scripts = [];
  return {
    scripts,
    location: { hostname },
    document: { createElement: () => ({}), head: { appendChild: (script) => scripts.push(script) } },
  };
}

/** A router at `search`, with the parts of React Router's that analytics uses. */
function fakeRouter(search = '') {
  const listeners = new Set();
  return {
    state: { location: { search } },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    go(to) { for (const listener of [...listeners]) listener({ location: { search: to } }); },
  };
}

test('the live app loads the container once, with its start command queued', () => {
  const win = fakeWindow();
  startAnalytics(fakeRouter('?code=A7K3M2'), win);
  assert.deepEqual(win.scripts.map((script) => [script.src, script.async]), [[GTM_SCRIPT, true]]);
  const [command] = win.dataLayer;
  assert.equal(Object.prototype.toString.call(command), '[object Arguments]');
  assert.equal(command[0], 'js');
  assert.ok(command[1] instanceof Date);
});

test('development, tests and preview builds load nothing', () => {
  for (const host of ['localhost', 'cincinfrontend-fg3fi.kinsta.page']) {
    const win = fakeWindow(host);
    startAnalytics(fakeRouter(), win);
    assert.deepEqual(win.scripts, [], host);
    assert.equal(win.dataLayer, undefined, host);
  }
});

test('a URL with a token or Stripe session is never seen: the container loads once the player leaves it', () => {
  for (const search of ['?token=secret', '?session_id=cs_live_1']) {
    const win = fakeWindow();
    const router = fakeRouter(search);
    startAnalytics(router, win);
    router.go(search);
    assert.equal(win.scripts.length, 0, search);
    router.go('');
    router.go('?tab=clubs');
    assert.equal(win.scripts.length, 1, search);
  }
});

test('an event recorded while the container waits is queued after its start command', () => {
  const win = fakeWindow();
  startAnalytics(fakeRouter('?session_id=cs_live_1'), win);
  track('sign_up', { method: 'email' }, win);
  assert.equal(win.dataLayer[0][0], 'js');
  assert.equal(Object.prototype.toString.call(win.dataLayer[1]), '[object Arguments]');
  assert.deepEqual([...win.dataLayer[1]], ['event', 'sign_up', { method: 'email' }]);
});

test('no event is recorded off the live site', () => {
  const win = fakeWindow('localhost');
  track('sign_up', { method: 'email' }, win);
  assert.equal(win.dataLayer, undefined);
});

test("the browser's client ID is read from Google's cookie, when there is one", () => {
  assert.equal(analyticsClientId('a=1; _ga_1CKXF0V9GF=GS2.1.s1767$o1; _ga=GA1.1.123456789.1767000000; b=2'), '123456789.1767000000');
  assert.equal(analyticsClientId('_ga=GA1.2.1.2'), '1.2');
  for (const cookies of ['', '_ga_1CKXF0V9GF=GS2.1.s1767', '_ga=nonsense']) assert.equal(analyticsClientId(cookies), undefined);
});
