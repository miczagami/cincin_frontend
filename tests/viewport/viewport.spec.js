/**
 * Viewport acceptance test: every route × every viewport (viewports.js) in Chromium and WebKit.
 *
 * On each screen:
 *   - nothing reaches past the viewport's sides or the app shell's (documentElement.scrollWidth
 *     <= innerWidth, and no element's box past the edge), and nothing scrolls sideways unless marked
 *   - every text-entry control is 16px or more, and focusing it leaves visualViewport.scale at 1
 *   - the primary action is on screen, or reachable by scrolling, and not covered
 *   - with the on-screen keyboard up (touch viewports; emulated as the layout viewport shrinking,
 *     as interactive-widget=resizes-content does), the focused field, the main navigation and any
 *     bottom action bar stay in view
 *   - interactive elements are at least 44x44px
 *   - no style sets a fixed width over 320px; no negative margin pushes past the edge
 * and a screenshot goes to viewport-results/<browser>/<viewport>/<route>.png.
 */
import fs from 'node:fs';
import path from 'node:path';
import { test, expect, devices } from '@playwright/test';
import { VIEWPORTS, isShort, scaleFor } from './viewports.js';
import { ROUTES } from './routes.js';
import { FIXTURES_FILE, SHOTS_DIR } from './paths.js';
import * as probe from './probes.js';
import { rememberGuessBy } from '../e2e/helpers.js';

let fixtures;
const fx = () => (fixtures ??= JSON.parse(fs.readFileSync(FIXTURES_FILE, 'utf8')));

/** A user agent like the device each viewport stands for, so the app treats it as one would. */
function userAgentFor(vp, browserName) {
  if (!vp.touch) return undefined;
  const tablet = Math.min(vp.width, vp.height) >= 600;
  if (browserName === 'webkit') return (tablet ? devices['iPad (gen 7)'] : devices['iPhone 13']).userAgent;
  return (tablet ? devices['Galaxy Tab S4'] : devices['Pixel 7']).userAgent;
}

/** Wait for the screen to finish loading: no route spinner, the network quiet, fonts in. */
async function settle(page) {
  await page.locator('[aria-label="Loading page"], [aria-label="Loading CinCin"]').first()
    .waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(300);
}

/** The main navigation (a tab bar on a phone) and any bar pinned to the bottom of the screen ([data-bottom-bar]). */
const bottomBars = (page) => page.locator('nav[aria-label="Main"], [data-bottom-bar]');

for (const vp of VIEWPORTS) {
  test.describe(vp.name, () => {
    for (const route of ROUTES) {
      test(route.name, async ({ browser, browserName }) => {
        const context = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          deviceScaleFactor: scaleFor(vp),
          isMobile: vp.touch,
          hasTouch: vp.touch,
          userAgent: userAgentFor(vp, browserName),
        });
        if (!route.signedOut) {
          const { accessToken, refreshToken } = fx();
          await context.addInitScript(([access, refresh]) => {
            if (!sessionStorage.getItem('cin_access_token')) {
              sessionStorage.setItem('cin_access_token', access);
              sessionStorage.setItem('cin_refresh_token', refresh);
            }
          }, [accessToken, refreshToken]);
        }
        if (route.guessBy) await rememberGuessBy(context, route.guessBy);
        const page = await context.newPage();

        const target = typeof route.path === 'function' ? route.path(fx()) : route.path;
        await page.goto(target);
        await settle(page);
        if (route.prepare) {
          await route.prepare(page);
          await settle(page);
        }

        const record = { route: route.name, path: target, url: new URL(page.url()).pathname, viewport: vp.name, browser: browserName };
        const dir = path.join(SHOTS_DIR, browserName, vp.name);
        fs.mkdirSync(dir, { recursive: true });
        await page.screenshot({ path: path.join(dir, `${route.name}.png`), animations: 'disabled' });

        try {
          // ── Sideways overflow ──
          const overflow = await page.evaluate(probe.overflowProbe, vp.width);
          Object.assign(record, overflow);
          const unclipped = overflow.offenders.filter((o) => !o.clippedBy);
          // Content wider than a phone's screen widens its layout viewport (innerWidth) to fit
          expect.soft(overflow.innerWidth, 'innerWidth is the screen width (the layout viewport did not widen)').toBe(vp.width);
          expect.soft(overflow.scrollWidth, 'documentElement.scrollWidth <= innerWidth').toBeLessThanOrEqual(vp.width);
          expect.soft(overflow.bodyScrollWidth, 'body.scrollWidth <= innerWidth').toBeLessThanOrEqual(vp.width);
          expect.soft(unclipped, 'elements past the viewport or shell edge').toEqual([]);
          expect.soft(overflow.scrollers, 'boxes scrolling sideways').toEqual([]);

          // ── Fixed widths, negative margins ──
          record.fixedWidths = await page.evaluate(probe.fixedWidthsProbe);
          expect.soft(record.fixedWidths, 'fixed widths over 320px').toEqual([]);
          record.negativeMargins = await page.evaluate(probe.negativeMarginsProbe);
          expect.soft(record.negativeMargins, 'negative margins past the edge').toEqual([]);

          // ── Text entry: 16px, no zoom on focus ──
          record.inputs = await page.evaluate(probe.inputsProbe);
          for (const input of record.inputs) {
            expect.soft(input.fontSize, `font-size of ${input.element}`).toBeGreaterThanOrEqual(16);
            const { scale } = await page.evaluate(probe.focusAndScale, input.index);
            input.scale = scale;
            expect.soft(scale, `visualViewport.scale after focusing ${input.element}`).toBe(1);
          }

          // ── Touch targets ──
          record.smallTargets = await page.evaluate(probe.touchTargetsProbe);
          expect.soft(record.smallTargets, 'interactive elements under 44x44px').toEqual([]);

          // ── Primary action reachable ──
          if (!route.noCta) {
            // Unnamed, it is the screen's primary button or, on a screen with none, the nav's Scan
            const cta = route.cta
              ? route.cta(page).first()
              : page.locator('.cin-btn-primary').or(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /scan/i })).first();
            const found = await cta.count() > 0;
            expect.soft(found, 'the screen has its primary action').toBe(true);
            if (found) {
              await cta.scrollIntoViewIfNeeded();
              await page.waitForTimeout(150);
              const seen = await cta.evaluate(probe.onScreen);
              record.cta = { short: isShort(vp), ...seen };
              expect.soft(seen.inside, `primary action within the viewport after scrolling (${JSON.stringify(seen.rect)})`).toBe(true);
              expect.soft(seen.onTop, `primary action not covered (hit ${seen.hit})`).toBe(true);
            }
          }

          // ── Keyboard up (touch only): the focused field and the bottom bars stay in view ──
          const firstField = page.locator('input:not([type=checkbox]):not([type=radio]):not([type=hidden]):visible, textarea:visible').first();
          if (vp.touch && await firstField.count() > 0) {
            const keyboard = Math.round(vp.height * (vp.width > vp.height ? 0.5 : 0.4));
            await firstField.focus();
            await page.setViewportSize({ width: vp.width, height: vp.height - keyboard });
            await page.waitForTimeout(300);
            // As the browser does when the keyboard opens
            await firstField.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
            await page.waitForTimeout(150);
            const field = await firstField.evaluate(probe.onScreen);
            const bars = [];
            for (const bar of await bottomBars(page).all()) {
              if (await bar.isVisible()) bars.push(await bar.evaluate(probe.onScreen));
            }
            const after = await page.evaluate(probe.overflowProbe, vp.width);
            record.keyboard = { height: keyboard, field, bars, scrollWidth: after.scrollWidth, innerWidth: after.innerWidth };
            expect.soft(field.inside, 'focused field in view with the keyboard up').toBe(true);
            for (const bar of bars) {
              expect.soft(bar.inside && bar.rect.bottom <= bar.viewport.height + 1, `bottom bar above the keyboard (${JSON.stringify(bar.rect)})`).toBe(true);
            }
            expect.soft(after.scrollWidth, 'no sideways overflow with the keyboard up').toBeLessThanOrEqual(vp.width);
            await page.setViewportSize({ width: vp.width, height: vp.height });
          }
        } finally {
          fs.writeFileSync(path.join(dir, `${route.name}.json`), JSON.stringify(record, null, 2));
          await context.close();
        }
      });
    }
  });
}
