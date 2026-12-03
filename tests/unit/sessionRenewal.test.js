// Unit tests: npm run test:unit
// Renewing the session when the API answers 401 (src/services/api.js), against a fake API in place
// of the network. Refresh tokens are single-use and rotate, so every renewal the app doesn't need
// spends one, and races any other call or tab holding the same refresh token.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import axios, { AxiosError } from 'axios';

// Loads the app's modules as Vite does: an import may leave out its .js, and import.meta.env (which
// Node doesn't have) reads as Vite's empty one
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    try {
      return await nextResolve(specifier, context);
    } catch (err) {
      if (err.code !== 'ERR_MODULE_NOT_FOUND' || !specifier.startsWith('.')) throw err;
      return nextResolve(specifier + '.js', context);
    }
  }
  export async function load(url, context, nextLoad) {
    const result = await nextLoad(url, context);
    if (!url.includes('/src/') || result.format !== 'module') return result;
    return { ...result, source: String(result.source).replaceAll('import.meta.env', '({})') };
  }
`)}`);

// The tab's session, as the app keeps it
const stored = new Map();
globalThis.sessionStorage = {
  getItem: (key) => (stored.has(key) ? stored.get(key) : null),
  setItem: (key, value) => { stored.set(key, String(value)); },
  removeItem: (key) => { stored.delete(key); },
};

// The waits on a renewal would otherwise hold the test process open long after it has finished
mock.timers.enable({ apis: ['setTimeout'] });

const { default: client, endSessionOnDevice } = await import('../../src/services/api.js');

/**
 * The API: it accepts only the access token it last issued, and renews a session only with the
 * refresh token it last issued, replacing both. `holdResponse(path, token)` may return a promise
 * the answer to that call waits for.
 */
function fakeApi({ holdResponse = () => null } = {}) {
  const server = { accessToken: null, refreshToken: 'refresh-0', renewals: 0, calls: [] };
  const answer = (config, status, data) => {
    const response = { data, status, statusText: String(status), headers: {}, config, request: {} };
    if (status === 200) return response;
    throw new AxiosError(`Request failed with status code ${status}`, AxiosError.ERR_BAD_REQUEST, config, {}, response);
  };
  const adapter = async (config) => {
    if (config.url.endsWith('/auth/refresh')) {
      server.renewals += 1;
      if (JSON.parse(config.data).refreshToken !== server.refreshToken) return answer(config, 401, {});
      server.accessToken = `access-${server.renewals}`;
      server.refreshToken = `refresh-${server.renewals}`;
      return answer(config, 200, { accessToken: server.accessToken, refreshToken: server.refreshToken });
    }
    const token = config.headers.Authorization?.replace(/^Bearer /, '');
    server.calls.push(config.url);
    await holdResponse(config.url, token);
    return token === server.accessToken ? answer(config, 200, { path: config.url }) : answer(config, 401, {});
  };
  axios.defaults.adapter = adapter; // the renewal
  client.defaults.adapter = adapter; // every other call
  return server;
}

test('a 401 that arrives after the session was renewed makes the call again with the renewed token, without renewing again', async () => {
  // Signed in with an access token that has expired
  stored.set('cin_access_token', 'access-expired');
  stored.set('cin_refresh_token', 'refresh-0');
  // The answer to one call made with the expired token is slow: it arrives after another call's
  // 401 has renewed the session and that renewal has finished
  let answerLateCall;
  const lateAnswer = new Promise((resolve) => { answerLateCall = resolve; });
  const server = fakeApi({
    holdResponse: (path, token) => (path === '/clubs' && token === 'access-expired' ? lateAnswer : null),
  });

  const lateCall = client.get('/clubs');
  assert.deepEqual(await client.get('/users/me'), { path: '/users/me' });
  answerLateCall();

  assert.deepEqual(await lateCall, { path: '/clubs' });
  assert.equal(server.renewals, 1);
  assert.equal(stored.get('cin_refresh_token'), 'refresh-1');
});

test('a 401 that arrives after the session has ended on this device goes to sign-in, without making the call again', async () => {
  globalThis.window = { location: { href: '/' }, addEventListener: () => {} };
  stored.set('cin_access_token', 'access-expired');
  stored.set('cin_refresh_token', 'refresh-0');
  let answerCall;
  const answer = new Promise((resolve) => { answerCall = resolve; });
  const server = fakeApi({ holdResponse: () => answer });

  let outcome = 'waiting';
  client.get('/users/me').then(() => { outcome = 'answered'; }, () => { outcome = 'failed'; });
  // The player logs out while the call's 401 is on the way
  await endSessionOnDevice();
  answerCall();
  for (let turn = 0; turn < 50 && window.location.href !== '/auth' && outcome === 'waiting'; turn += 1) {
    await new Promise((resolve) => { setImmediate(resolve); });
  }

  assert.equal(window.location.href, '/auth');
  // It waits while the browser loads sign-in, so no caller reacts to it in the page
  assert.equal(outcome, 'waiting');
  assert.deepEqual(server.calls, ['/users/me']);
  assert.equal(server.renewals, 0);
});
