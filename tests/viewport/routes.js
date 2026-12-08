/**
 * Every route of the app (src/AppRouter.jsx), with what to do to reach the screen it is meant to
 * show and its primary action. `fx` is the fixtures globalSetup made (games, a club, a season).
 *
 *   signedOut  open the route with no session (the auth screens send a signed-in player on)
 *   prepare    run after the route opens, to reach the state worth checking
 *   cta        the screen's primary action (a locator); without it, the first primary button
 *   noCta      the screen has no primary action to check (e.g. a read-only list)
 */
import { BOTTLE, PASSWORD, agreeToTerms } from '../e2e/helpers.js';

const button = (name) => (page) => page.getByRole('button', { name });

/** Fill in the sign-up form (a new address each time) and go on to the agreement step. */
async function toAgreement(page) {
  await page.getByPlaceholder('Your name').fill('Viewport Tester');
  await page.getByPlaceholder('you@example.com').fill(`viewport-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.com`);
  await page.getByPlaceholder('••••••••').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.waitForURL(/\/auth\/agree/);
}

/** Scan search → confirm, for the seeded Penfolds bottle. */
async function toConfirm(page) {
  await page.locator('input').first().fill('Penfolds');
  await page.getByText(BOTTLE).first().click();
  await page.waitForURL(/\/scan\/confirm/);
}

export const ROUTES = [
  // ── Auth (signed out) ──
  { name: 'auth-splash', path: '/auth', signedOut: true, cta: button(/get started/i) },
  { name: 'auth-signup', path: '/auth/signup', signedOut: true, cta: button(/^continue$/i) },
  { name: 'auth-login', path: '/auth/login', signedOut: true, cta: button(/^sign in$/i) },
  { name: 'auth-forgot-password', path: '/auth/forgot-password', signedOut: true },
  { name: 'auth-verify-email', path: '/auth/verify-email?token=viewport-test', signedOut: true },
  { name: 'auth-agree', path: '/auth/signup', signedOut: true, prepare: toAgreement, cta: button(/agree and create account/i) },
  {
    name: 'auth-age-verify',
    path: '/auth/signup',
    signedOut: true,
    prepare: async (page) => {
      await toAgreement(page);
      await agreeToTerms(page);
      await page.waitForURL(/\/auth\/age-verify/);
    },
    cta: button(/^next$/i),
  },
  { name: 'auth-notifications', path: '/auth/notifications', cta: button(/^next$/i) },

  // ── App screens: the tabs (with the navigation) ──
  { name: 'home', path: '/', cta: (page) => page.getByRole('main').getByText('Scan a Bottle') },
  { name: 'clubs', path: '/clubs', cta: button(/create club/i) },
  { name: 'clubs-join', path: '/clubs/join?code=ABC123', cta: button(/create club/i) },
  { name: 'cellar', path: '/cellar' },
  // A Pro player (the seeded host) is sent on to their Palate Profile, which has no primary action
  { name: 'palate', path: '/palate', noCta: true },
  { name: 'profile', path: '/profile', noCta: true },
  { name: 'notifications', path: '/notifications', noCta: true },

  // ── Scan ──
  { name: 'scan', path: '/scan', cta: (page) => page.locator('.cin-btn-primary, [data-primary-action]').first() },
  { name: 'scan-search', path: '/scan/search', noCta: true },
  { name: 'scan-confirm', path: '/scan/search', prepare: toConfirm, cta: button(/confirm|play|start/i) },

  // ── Game ──
  {
    name: 'game-setup',
    path: '/scan/search',
    prepare: async (page) => {
      await toConfirm(page);
      await page.getByRole('button', { name: /confirm|play|start/i }).first().click();
      await page.waitForURL(/\/game\/setup/);
    },
  },
  { name: 'game-join', path: '/game/join', noCta: true },
  { name: 'game-open', path: '/game/open', noCta: true },
  { name: 'game-lobby', path: (fx) => `/game/lobby/${fx.lobbyGameId}`, noCta: true },
  { name: 'game-play-ready', path: (fx) => `/game/play/${fx.playGameId}`, cta: button(/i'm ready/i) },
  {
    name: 'game-play-guess',
    path: (fx) => `/game/play/${fx.playGameId}`,
    guessBy: 'type',
    prepare: async (page) => { await page.getByRole('button', { name: /i'm ready/i }).click(); },
    cta: (page) => page.getByPlaceholder('Type a tasting note...'),
  },
  {
    name: 'game-play-wheel',
    path: (fx) => `/game/play/${fx.playGameId}`,
    prepare: async (page) => { await page.getByRole('button', { name: /i'm ready/i }).click(); },
  },
  { name: 'game-results', path: (fx) => `/game/results/${fx.resultsGameId}`, cta: (page) => page.getByRole('button').filter({ hasText: /share|play again|home/i }).first() },
  { name: 'game-history', path: '/game/history', noCta: true },

  // ── Clubs ──
  { name: 'club-create', path: '/clubs/create' },
  { name: 'club-detail', path: (fx) => `/clubs/${fx.clubId}`, noCta: true },
  { name: 'club-season-end', path: (fx) => `/clubs/${fx.endedClubId}/season-end/${fx.endedSeasonId}`, noCta: true },

  // ── Palate, profile, settings, commerce ──
  { name: 'palate-profile', path: '/palate/profile', noCta: true },
  { name: 'palate-wrapped', path: '/palate/wrapped', noCta: true },
  { name: 'settings', path: '/settings', noCta: true },
  { name: 'settings-cached-bottles', path: '/settings/cached-bottles', noCta: true },
  { name: 'subscription', path: '/subscription', noCta: true },
  { name: 'discover', path: '/discover', noCta: true },
  { name: 'not-found', path: '/no-such-page', signedOut: true, cta: button(/get started/i) },
];
