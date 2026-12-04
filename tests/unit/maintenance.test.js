// Unit tests: npm test
// Maintenance mode: the API answers players' calls 503 { error: "maintenance", message } while staff
// have it on. The API client (src/services/api.js) reports it, so the app shows the maintenance
// screen in place of the call's error, and starting up during it keeps the player signed in, carrying
// on once it's over (src/context/authStore.js).
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { AxiosError } from 'axios';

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

const { default: client } = await import('../../src/services/api.js');
const { default: useAppConfigStore } = await import('../../src/context/appConfigStore.js');
const { default: useAuthStore } = await import('../../src/context/authStore.js');
const { fetchAppConfig } = await import('../../src/services/appConfigApi.js');

// As the app does at startup: it reads app-config with the API's call to it
await useAppConfigStore.getState().start({ load: fetchAppConfig });
after(() => { useAppConfigStore.getState().stop(); });

const PLAYER = { id: 'u1', displayName: 'Sam', ageVerified: true };

/** The API, down for maintenance until `maintenance.on` is false: then it answers as usual. */
function fakeApi({ message = 'Back at 3pm.', body } = {}) {
  const maintenance = { on: true, calls: [] };
  const answer = (config, status, data) => {
    const response = { data, status, statusText: String(status), headers: {}, config, request: {} };
    if (status === 200) return response;
    throw new AxiosError(`Request failed with status code ${status}`, AxiosError.ERR_BAD_RESPONSE, config, {}, response);
  };
  client.defaults.adapter = async (config) => {
    maintenance.calls.push(config.url);
    if (maintenance.on) return answer(config, 503, body ?? { error: 'maintenance', message });
    return answer(config, 200, config.url === '/users/me' ? PLAYER : {});
  };
  // GET /api/app-config, which stays open during maintenance and says whether it's on
  globalThis.fetch = async (url) => {
    assert.equal(url, '/api/app-config');
    return { ok: true, json: async () => ({ settings: { maintenanceMode: maintenance.on, maintenanceMessage: message } }) };
  };
  return maintenance;
}

/** Let the promises waiting on each other run. */
const settle = () => new Promise((resolve) => { setImmediate(resolve); });

beforeEach(async () => {
  stored.clear();
  // No maintenance from an earlier test
  const was = fakeApi();
  was.on = false;
  await useAppConfigStore.getState().refresh();
});

test('a call answered 503 for maintenance fails, and the app shows the maintenance screen with its message', async () => {
  fakeApi({ message: 'Upgrading the cellar. Back at 3pm.' });
  await assert.rejects(client.get('/games/history'), (err) => err.response.status === 503);
  assert.deepEqual(useAppConfigStore.getState().maintenance, { message: 'Upgrading the cellar. Back at 3pm.' });
});

test('a 503 that isn\'t maintenance is an error as before, with no maintenance screen', async () => {
  fakeApi({ body: { error: 'Service unavailable' } });
  await assert.rejects(client.get('/games/history'), (err) => err.response.status === 503);
  assert.equal(useAppConfigStore.getState().maintenance, null);
});

test('the maintenance screen goes once app-config says maintenance is over', async () => {
  const maintenance = fakeApi();
  await assert.rejects(client.get('/games/history'));
  const { recoveries } = useAppConfigStore.getState();
  maintenance.on = false;
  await useAppConfigStore.getState().refresh();
  assert.equal(useAppConfigStore.getState().maintenance, null);
  assert.equal(useAppConfigStore.getState().recoveries, recoveries + 1);
  // And the app's calls work again
  assert.deepEqual(await client.get('/games/history'), {});
});

test('starting up during maintenance keeps the player signed in, and signs them in once it\'s over', async () => {
  stored.set('cin_access_token', 'access-1');
  stored.set('cin_refresh_token', 'refresh-1');
  const maintenance = fakeApi();

  let started = false;
  const init = useAuthStore.getState().init().then(() => { started = true; });
  for (let turn = 0; turn < 20 && !useAppConfigStore.getState().maintenance; turn += 1) await settle();

  // Shown the maintenance screen, still signed in on this device, and waiting
  assert.ok(useAppConfigStore.getState().maintenance);
  assert.equal(stored.get('cin_access_token'), 'access-1');
  assert.equal(stored.get('cin_refresh_token'), 'refresh-1');
  await settle();
  assert.equal(started, false);
  assert.equal(useAuthStore.getState().isLoading, true);

  maintenance.on = false;
  await useAppConfigStore.getState().refresh();
  await init;

  assert.equal(useAuthStore.getState().isAuthenticated, true);
  assert.deepEqual(useAuthStore.getState().user, PLAYER);
  assert.deepEqual(maintenance.calls, ['/users/me', '/users/me']);
});
