/**
 * Renewing a session: a renewal the server has made counts, however long its answer takes, since
 * the server has already replaced the refresh token the device holds (#58).
 */
import { test, expect } from '@playwright/test';
import { signIn, fillLogin, openProfile, expireAccessToken, deviceTokens } from './helpers';

test('a renewal whose answer is slow to arrive keeps the player signed in', async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await signIn(browser, 'host@test.com');
  const settings = await openProfile(page);
  // The server renews the session at once (replacing the refresh token); its answer reaches the
  // app 16s later
  let answered;
  const slowAnswer = new Promise((resolve) => { answered = resolve; });
  await page.route('**/api/auth/refresh', async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 16_000));
    await route.fulfill({ response });
    answered();
  }, { times: 1 });

  await expireAccessToken(page);
  await settings.click();
  await slowAnswer;
  // The next renewal must use the token the slow answer brought
  await expireAccessToken(page);
  await page.goBack();

  await expect(page.getByRole('button', { name: 'Edit Profile' })).toBeVisible();
  const renewed = await page.request.post('/api/auth/refresh', {
    data: { refreshToken: (await deviceTokens(page))[1] },
  });
  expect(renewed.status()).toBe(200);
});

test('a renewal slow to answer as the app starts keeps the player signed in', async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await signIn(browser, 'host@test.com');
  await openProfile(page);
  // The server renews the session at once; its answer reaches the app 20s later
  await page.route('**/api/auth/refresh', async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 20_000));
    await route.fulfill({ response });
  }, { times: 1 });

  await expireAccessToken(page);
  // The app calls the API (/users/me) as it starts
  await page.reload();

  await expect(page.getByRole('button', { name: 'Edit Profile' })).toBeVisible({ timeout: 30_000 });
  const renewed = await page.request.post('/api/auth/refresh', { data: { refreshToken: (await deviceTokens(page))[1] } });
  expect(renewed.status()).toBe(200);
});

test('a renewal that answers after Log Out has finished leaves no tokens on the device', async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/settings');
  // The access token has expired; the renewal it needs answers only once Log Out has given up on it
  let logouts = 0;
  let retriedLogouts = 0;
  await page.route('**/api/auth/logout', async (route) => {
    logouts += 1;
    if (logouts === 1) return route.fulfill({ status: 401, json: { error: 'Token expired' } });
    await route.continue();
    retriedLogouts += 1;
  });
  await page.route('**/api/auth/refresh', async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 17_000));
    await route.fulfill({ response });
  });

  await page.getByRole('button', { name: 'Log Out' }).click();
  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible({ timeout: 17_000 });
  // The late renewal is handled before the logout it was for goes out again
  await expect.poll(() => retriedLogouts, { timeout: 15_000 }).toBe(1);

  expect(await deviceTokens(page)).toEqual([null, null]);
});

test("a renewal that answers once the next player has signed in on this tab ends the last player's session, not theirs", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/settings');
  // The access token has expired, the server is slow to say so to Log Out, and the renewal that
  // needs is answered only when the test releases it
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  let renewal;
  await page.route('**/api/auth/refresh', async (route) => {
    const response = await route.fetch();
    renewal = await response.json();
    await released;
    await route.fulfill({ response });
  });
  const logoutsAs = [];
  let logoutRetried;
  await page.route('**/api/auth/logout', async (route) => {
    logoutsAs.push(route.request().headers().authorization);
    if (logoutsAs.length === 1) {
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      return route.fulfill({ status: 401, json: { error: 'Token expired' } });
    }
    const response = await route.fetch();
    await route.fulfill({ response });
    logoutRetried = response.status();
  });
  await expireAccessToken(page);
  await page.getByRole('button', { name: 'Log Out' }).click();
  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible({ timeout: 17_000 });

  // The next player signs in on the same tab before the renewal answers
  await page.getByRole('button', { name: 'Already playing? Log in' }).click();
  await fillLogin(page, 'player4@test.com');
  await expect(page).not.toHaveURL(/\/auth/);
  const [, theirRefreshToken] = await deviceTokens(page);
  release();

  // Log Out's own call still goes out, as the last player, and ends their session on the server
  await expect.poll(() => logoutRetried).toBe(200);
  expect(logoutsAs[1]).toBe(`Bearer ${renewal.accessToken}`);
  expect((await page.request.post('/api/auth/refresh', { data: { refreshToken: renewal.refreshToken } })).status()).toBe(401);
  expect((await page.request.post('/api/auth/refresh', { data: { refreshToken: theirRefreshToken } })).status()).toBe(200);
});

/**
 * The last player's session, renewed (or refused) only once the next player has signed in on the
 * tab, with a call of theirs still waiting on it. Log Out's server logout is cut off, so the device
 * is handed over well inside the 15s the call waits.
 */
async function lateRenewalAfterHandover(browser, answer) {
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/settings');
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/auth/refresh', async (route) => { await released; await answer(route); });
  await page.route('**/api/auth/logout', (route) => route.abort(), { times: 1 });
  await expireAccessToken(page);
  const waiting = page.evaluate(() => import('/src/services/api.js')
    .then(({ default: api }) => api.get('/users/me'))
    .then(() => 'answered', () => 'turned away'))
    .catch(() => 'left the page');
  await page.getByRole('button', { name: 'Log Out' }).click();
  await expect(page.getByRole('button', { name: 'Get Started' })).toBeVisible();
  await page.getByRole('button', { name: 'Already playing? Log in' }).click();
  await fillLogin(page, 'player4@test.com');
  await expect(page).not.toHaveURL(/\/auth/);
  release();
  return { page, waiting };
}

test("a call of the last player's that a late renewal answers isn't made again as the next player", async ({ browser }) => {
  const { page, waiting } = await lateRenewalAfterHandover(browser, async (route) => route.fulfill({ response: await route.fetch() }));

  expect(await waiting).toBe('turned away');
  await expect(page).not.toHaveURL(/\/auth/);
});

test("a renewal refused once the next player has signed in on this tab doesn't sign them out", async ({ browser }) => {
  const { page, waiting } = await lateRenewalAfterHandover(browser, (route) => route.fulfill({ status: 401, json: { error: 'Session expired. Please log in again.' } }));

  expect(await waiting).toBe('turned away');
  await expect(page).not.toHaveURL(/\/auth/);
  expect((await deviceTokens(page))[1]).not.toBeNull();
});

test('a call waiting on a renewal that never answers gives up in the usual time, and the player stays signed in', async ({ browser }) => {
  const page = await signIn(browser, 'host@test.com');
  await page.goto('/settings');
  await page.route('**/api/auth/refresh', () => {});
  await expireAccessToken(page);

  const outcome = await page.evaluate(async () => {
    const { default: api } = await import('/src/services/api.js');
    const started = Date.now();
    const result = await Promise.race([
      api.get('/users/me').then(() => 'answered', () => 'gave up'),
      new Promise((resolve) => setTimeout(() => resolve('still waiting'), 20_000)),
    ]);
    return { result, seconds: (Date.now() - started) / 1000 };
  });

  expect(outcome.result).toBe('gave up');
  expect(outcome.seconds).toBeLessThan(17);
  await expect(page).toHaveURL(/\/settings$/);
  expect((await deviceTokens(page))[1]).not.toBeNull();
});

test('once a renewal that never answers is cut off, the next call renews the session', async ({ browser }) => {
  test.setTimeout(150_000);
  const page = await signIn(browser, 'host@test.com');
  const settings = await openProfile(page);
  // The first renewal's connection is dropped without a word; later ones reach the server
  await page.route('**/api/auth/refresh', () => {}, { times: 1 });
  const cutOff = [];
  page.on('requestfailed', (request) => { if (new URL(request.url()).pathname === '/api/auth/refresh') cutOff.push(request.url()); });

  await expireAccessToken(page);
  await settings.click();
  await expect.poll(() => cutOff.length, { timeout: 75_000 }).toBe(1);
  await page.goBack();

  await expect(page.getByRole('button', { name: 'Edit Profile' })).toBeVisible();
  await expect(page).toHaveURL(/\/profile$/);
});
