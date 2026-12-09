/**
 * The frame holds still: at each viewport, moving between screens doesn't change where the page
 * sits or how wide it is (src/styles/global.css, "Viewport lock").
 *
 *   - every app screen (a tab, or a screen reached from one) has its page container (.cin-page) at
 *     the same left edge and width, and the main navigation at the same place and size
 *   - every focused flow (scanning, joining a game, making a club) has its column (.cin-focus) at
 *     the same left edge and width
 *
 * Whether a page is long enough to scroll mustn't move it either. That part is the CSS's
 * (scrollbar-gutter on .cin-scroll keeps a desktop scrollbar's room on every screen) and isn't
 * measured here: headless browsers hide their scrollbars.
 */
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { VIEWPORTS } from './viewports.js';
import { ROUTES } from './routes.js';
import { FIXTURES_FILE } from './paths.js';

let fixtures;
const fx = () => (fixtures ??= JSON.parse(fs.readFileSync(FIXTURES_FILE, 'utf8')));

const APP_SCREENS = ['home', 'clubs', 'cellar', 'profile', 'notifications', 'game-open', 'game-history', 'discover', 'club-detail', 'palate-profile', 'settings', 'subscription'];
const FOCUSED_FLOWS = ['scan-search', 'game-join', 'club-create', 'game-lobby'];

const byName = (names) => names.map((name) => ROUTES.find((r) => r.name === name));

/**
 * Where the page container, or a flow's column, and the main navigation are, rounded to the pixel.
 * Not the page's height: on a phone a secondary screen has no tab bar, so its page runs to the bottom.
 */
function frameProbe() {
  const box = (el, { height = false } = {}) => {
    if (!el || getComputedStyle(el).display === 'none') return null;
    const r = el.getBoundingClientRect();
    return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), ...(height && { height: Math.round(r.height) }) };
  };
  const shell = document.querySelector('.cin-shell');
  return {
    mode: shell?.dataset.mode,
    page: box(document.querySelector('.cin-page')),
    focus: box(document.querySelector('.cin-focus')),
    // A secondary screen hides it on a phone; where it shows, it is in the same place
    nav: box(document.querySelector('.cin-shell > nav[aria-label="Main"]'), { height: true }),
  };
}

for (const vp of VIEWPORTS) {
  test.describe(`${vp.name} frame`, () => {
    /** A signed-in page at this viewport (the projects leave the viewport to each test). */
    const openPage = async (browser) => {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.touch, hasTouch: vp.touch });
      const { accessToken, refreshToken } = fx();
      await context.addInitScript(([access, refresh]) => {
        if (!sessionStorage.getItem('cin_access_token')) {
          sessionStorage.setItem('cin_access_token', access);
          sessionStorage.setItem('cin_refresh_token', refresh);
        }
      }, [accessToken, refreshToken]);
      return context.newPage();
    };

    const measure = async (page, routes, mode) => {
      const frames = [];
      for (const route of routes) {
        await page.goto(typeof route.path === 'function' ? route.path(fx()) : route.path);
        await page.locator(mode === 'app' ? '.cin-page' : '.cin-focus').waitFor();
        await page.locator('[aria-label="Loading page"]').waitFor({ state: 'detached' }).catch(() => {});
        await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
        const frame = await page.evaluate(frameProbe);
        expect.soft(frame.mode, `${route.name} is laid out as ${mode === 'app' ? 'an app screen' : 'a focused flow'}`).toBe(mode);
        frames.push({ route: route.name, ...frame });
      }
      return frames;
    };

    test('every app screen has the page at the same place and width, and the navigation too', async ({ browser }) => {
      const page = await openPage(browser);
      const frames = await measure(page, byName(APP_SCREENS), 'app');
      const [first] = frames;
      for (const f of frames.slice(1)) {
        expect.soft(f.page, `${f.route}'s page container, as ${first.route}'s`).toEqual(first.page);
        if (f.nav && first.nav) expect.soft(f.nav, `${f.route}'s navigation, as ${first.route}'s`).toEqual(first.nav);
      }
      // From a tablet up the navigation shows on every app screen, secondary ones too
      if (vp.width >= 600) {
        expect.soft(frames.filter((f) => !f.nav).map((f) => f.route), 'app screens without the navigation').toEqual([]);
      }
    });

    test('every focused flow has its column at the same place and width', async ({ browser }) => {
      const page = await openPage(browser);
      const frames = await measure(page, byName(FOCUSED_FLOWS), 'focus');
      const [first] = frames;
      for (const f of frames.slice(1)) {
        expect.soft(f.focus, `${f.route}'s column, as ${first.route}'s`).toEqual(first.focus);
      }
      expect.soft(frames.filter((f) => f.nav).map((f) => f.route), 'focused flows showing the navigation').toEqual([]);
    });
  });
}
