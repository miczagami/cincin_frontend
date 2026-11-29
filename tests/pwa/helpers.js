// Shared by the pwa specs
import { execFileSync, spawn } from 'node:child_process';
import { test as base, expect } from '@playwright/test';
import { PWA_FIREBASE_ENV } from '../../playwright.config.js';
import { api, signIn } from '../e2e/helpers';

/**
 * A production build in `outDir` with no Firebase project (so no push), plus any `env` given.
 * The Firebase values are blank rather than unset: Vite would fill unset ones from a developer's .env.
 */
export function buildWithoutFirebase(outDir, env = {}) {
  const blankFirebase = Object.fromEntries(Object.keys(PWA_FIREBASE_ENV).map((name) => [name, '']));
  execFileSync('npx', ['vite', 'build', '--outDir', outDir], { env: { ...process.env, ...blankFirebase, ...env }, stdio: 'ignore' });
}

/** The script URL of the worker controlling the page, once one does. */
export async function controllingWorker(page) {
  return page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    }
    return new URL(navigator.serviceWorker.controller.scriptURL).pathname;
  });
}

/**
 * `vite preview` serving the build in `outDir` on `port`, once it says it is serving the port.
 * If the port is taken it exits instead, and this rejects rather than let a test run against
 * whatever already holds the port. Kill the returned process when done.
 */
export async function servePreview(outDir, port) {
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--outDir', outDir, '--port', String(port), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const serving = new Promise((resolve, reject) => {
    let output = '';
    const giveUp = setTimeout(() => reject(new Error(`vite preview did not start: ${output}`)), 20_000);
    server.stdout.on('data', (chunk) => {
      output += chunk;
      // eslint-disable-next-line no-control-regex
      if (output.replace(/\x1b\[[0-9;]*m/g, '').includes(`localhost:${port}`)) { clearTimeout(giveUp); resolve(); }
    });
    server.stderr.on('data', (chunk) => { output += chunk; });
    server.once('exit', (code) => { clearTimeout(giveUp); reject(new Error(`vite preview exited (code ${code}): ${output}`)); });
  });
  await serving.catch((error) => { server.kill(); throw error; });
  return server;
}

/** Wait until the worker has cached `path` (Workbox writes the cache after it answers the page). */
export async function cached(page, path) {
  await expect.poll(() => page.evaluate(async (path) => Boolean(await caches.match(path)), path)).toBe(true);
}

/** Fetch `paths` (under /api) as the signed-in player, and wait until the worker has cached each one. */
export async function fetchAndCache(page, paths) {
  for (const path of paths) {
    await api(page, 'GET', path.replace(/^\/api/, ''));
    await cached(page, path);
  }
}

/** Which of `paths` the worker can still answer while the device is offline. */
export async function servedOffline(page, paths) {
  await page.context().setOffline(true);
  const served = await page.evaluate(async (paths) => {
    const answered = [];
    for (const path of paths) {
      try { await fetch(path); answered.push(path); } catch { /* nothing cached to answer with */ }
    }
    return answered;
  }, paths);
  await page.context().setOffline(false);
  return served;
}

/** Playwright's `test` with `player`: the seeded host, signed in, in a page the worker controls. */
export const test = base.extend({
  player: async ({ browser }, use) => {
    const page = await signIn(browser, 'host@test.com');
    await controllingWorker(page);
    await use(page);
    await page.context().close();
  },
});
