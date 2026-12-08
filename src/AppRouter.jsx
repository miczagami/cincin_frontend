/**
 * CinCin App Router — Priority 6 (Phase 5)
 *
 * Priority 6 changes:
 * - ALL page-level imports converted to React.lazy() for code splitting.
 *   Vite/Rollup will now produce separate chunks for each page group
 *   (auth, scan, game, club, palate, commerce, profile, settings).
 * - Added global Suspense boundary with CinCin-branded loading spinner.
 * - Added route for /settings/cached-bottles (Priority 5 integration).
 * - Preserved all existing route structure and auth guards.
 *
 * Expected bundle impact:
 *   - Initial JS bundle reduced by ~40-60% (only auth + home loaded eagerly)
 *   - Each route group loads on demand (~5-20KB per chunk)
 *   - Lighthouse Performance score improvement: 10-20 points from reduced TBT/FCP
 */

import { lazy, Suspense } from 'react';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';

// Layout — loaded eagerly (always needed)
import AppShell from './components/layout/AppShell';
import ViewportFrame, { PassToAppBoundary } from './components/layout/ViewportFrame';
import { RequireAuth, RedirectIfAuth } from './components/layout/AuthGuard';
import RouteErrorBoundary from './components/layout/RouteErrorBoundary';

// ── Lazy-loaded page groups ──

// Auth pages (first interaction — loaded early but still split)
const SplashPage = lazy(() => import('./pages/auth/SplashPage'));
const SignUpPage = lazy(() => import('./pages/auth/SignUpPage'));
const AgreePage = lazy(() => import('./pages/auth/AgreePage'));
const LoginPage = lazy(() => import('./pages/auth/LoginPage'));
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage'));
const VerifyEmailPage = lazy(() => import('./pages/auth/VerifyEmailPage'));
const AgeVerifyPage = lazy(() => import('./pages/auth/AgeVerifyPage'));
const NotificationsOnboardPage = lazy(() => import('./pages/auth/NotificationsOnboardPage'));

// Core pages
const HomePage = lazy(() => import('./pages/home/HomePage'));

// Scan pages
const ScanPage = lazy(() => import('./pages/scan/ScanPage'));
const ScanConfirmPage = lazy(() => import('./pages/scan/ScanConfirmPage'));
const ScanSearchPage = lazy(() => import('./pages/scan/ScanSearchPage'));

// Game pages
const GameSetupPage = lazy(() => import('./pages/game/GameSetupPage'));
const GameLobbyPage = lazy(() => import('./pages/game/GameLobbyPage'));
const GamePlayPage = lazy(() => import('./pages/game/GamePlayPage'));
const GameResultsPage = lazy(() => import('./pages/game/GameResultsPage'));
const JoinGamePage = lazy(() => import('./pages/game/JoinGamePage'));
const OpenGamesPage = lazy(() => import('./pages/game/OpenGamesPage'));
const GameHistoryPage = lazy(() => import('./pages/game/GameHistoryPage'));

// Club pages
const ClubsListPage = lazy(() => import('./pages/clubs/ClubsListPage'));
const ClubDetailPage = lazy(() => import('./pages/clubs/ClubDetailPage'));
const ClubCreatePage = lazy(() => import('./pages/clubs/ClubCreatePage'));
const SeasonEndPage = lazy(() => import('./pages/clubs/SeasonEndPage'));

// Palate pages
const PalateLockedPage = lazy(() => import('./pages/palate/PalateLockedPage'));
const PalateProfilePage = lazy(() => import('./pages/palate/PalateProfilePage'));
const PalateWrappedPage = lazy(() => import('./pages/palate/PalateWrappedPage'));

// Commerce pages
const CellarPage = lazy(() => import('./pages/commerce/CellarPage'));
const DiscoveryPage = lazy(() => import('./pages/commerce/DiscoveryPage'));

// Profile pages
const ProfilePage = lazy(() => import('./pages/profile/ProfilePage'));
const SettingsPage = lazy(() => import('./pages/profile/SettingsPage'));
const SubscriptionPage = lazy(() => import('./pages/profile/SubscriptionPage'));
const NotificationsPage = lazy(() => import('./pages/profile/NotificationsPage'));

// Priority 5: Cached bottles list
const CachedBottlesPage = lazy(() => import('./pages/settings/CachedBottlesPage'));

// ── Loading fallback ──
function RouteSpinner() {
  return (
    <div
      className="min-h-full bg-cin-espresso flex flex-col items-center justify-center"
      role="status"
      aria-label="Loading page"
    >
      <div className="w-8 h-8 border-2 border-cin-gold border-t-transparent rounded-full animate-spin" />
      <p className="text-cin-muted text-xs mt-3">Loading…</p>
    </div>
  );
}

// ── Suspense wrapper for route elements ──
function S({ children }) {
  return <Suspense fallback={<RouteSpinner />}>{children}</Suspense>;
}

// The shell's width per screen (ViewportFrame.jsx), from 600px wide: game screens and forms stay
// phone-sized (480px, the default); content screens get 720px; lists that go to two columns on a
// desktop get 1080px.
const CONTENT = { width: 'content' };
const WIDE = { width: 'wide' };

const router = createBrowserRouter([
  // Every route renders in the app shell, sized to the visible screen
  {
    element: <ViewportFrame />,
    // Errors the route-level boundary below can't show go on to the app-level one, not React Router's default screen
    errorElement: <PassToAppBoundary />,
    children: [
      {
        // Every route sits under this one, so a screen that throws while rendering
        // shows the recovery screen (in the shell) instead of a blank page or a raw stack.
        errorElement: <RouteErrorBoundary />,
        children: [
          // ── Public auth routes ──
          {
            path: '/auth',
            children: [
              { index: true, element: <RedirectIfAuth><S><SplashPage /></S></RedirectIfAuth> },
              { path: 'signup', element: <RedirectIfAuth><S><SignUpPage /></S></RedirectIfAuth> },
              // Not RedirectIfAuth: the account is made here, and the step then goes on to the age check
              { path: 'agree', element: <S><AgreePage /></S> },
              { path: 'login', element: <RedirectIfAuth><S><LoginPage /></S></RedirectIfAuth> },
              { path: 'forgot-password', element: <S><ForgotPasswordPage /></S> },
              { path: 'verify-email', element: <S><VerifyEmailPage /></S> },
              { path: 'age-verify', element: <S><AgeVerifyPage /></S> },
              { path: 'notifications', element: <S><NotificationsOnboardPage /></S> },
            ],
          },

          // ── Authenticated routes (with bottom nav via AppShell) ──
          {
            element: <RequireAuth><AppShell /></RequireAuth>,
            handle: { nav: true, ...CONTENT },
            children: [
              { path: '/', element: <S><HomePage /></S>, handle: WIDE },
              { path: '/clubs', element: <S><ClubsListPage /></S> },
              { path: '/clubs/join', element: <S><ClubsListPage /></S> }, // invite links: ?code=…
              { path: '/cellar', element: <S><CellarPage /></S> },
              // The Cellar was the Buy tab (#115): old links and installed shortcuts still land there
              { path: '/buy', element: <Navigate to="/cellar" replace /> },
              { path: '/palate', element: <S><PalateLockedPage /></S> },
              { path: '/profile', element: <S><ProfilePage /></S> },
              { path: '/notifications', element: <S><NotificationsPage /></S> },
            ],
          },

          // ── Scan routes (full-screen, no bottom nav) ──
          {
            path: '/scan',
            children: [
              { index: true, element: <RequireAuth><S><ScanPage /></S></RequireAuth> },
              { path: 'confirm', element: <RequireAuth><S><ScanConfirmPage /></S></RequireAuth> },
              { path: 'search', element: <RequireAuth><S><ScanSearchPage /></S></RequireAuth> },
            ],
          },

          // ── Game routes (full-screen, no bottom nav) ──
          {
            path: '/game',
            children: [
              { path: 'setup', element: <RequireAuth><S><GameSetupPage /></S></RequireAuth> },
              { path: 'join', element: <RequireAuth><S><JoinGamePage /></S></RequireAuth> },
              { path: 'open', element: <RequireAuth><S><OpenGamesPage /></S></RequireAuth>, handle: WIDE },
              { path: 'lobby/:gameId', element: <RequireAuth><S><GameLobbyPage /></S></RequireAuth> },
              { path: 'play/:gameId', element: <RequireAuth><S><GamePlayPage /></S></RequireAuth> },
              { path: 'results/:gameId', element: <RequireAuth><S><GameResultsPage /></S></RequireAuth> },
              { path: 'history', element: <RequireAuth><S><GameHistoryPage /></S></RequireAuth>, handle: WIDE },
            ],
          },

          // ── Club routes (full-screen, no bottom nav) ──
          {
            path: '/clubs',
            children: [
              { path: 'create', element: <RequireAuth><S><ClubCreatePage /></S></RequireAuth> },
              { path: ':clubId', element: <RequireAuth><S><ClubDetailPage /></S></RequireAuth>, handle: CONTENT },
              { path: ':clubId/season-end/:seasonId', element: <RequireAuth><S><SeasonEndPage /></S></RequireAuth>, handle: CONTENT },
              { path: ':clubId/season-end', element: <RequireAuth><S><SeasonEndPage /></S></RequireAuth>, handle: CONTENT },
            ],
          },

          // ── Palate routes (full-screen) ──
          {
            path: '/palate',
            children: [
              { path: 'profile', element: <RequireAuth><S><PalateProfilePage /></S></RequireAuth>, handle: CONTENT },
              { path: 'wrapped', element: <RequireAuth><S><PalateWrappedPage /></S></RequireAuth>, handle: CONTENT },
            ],
          },

          // ── Profile sub-routes (full-screen) ──
          {
            path: '/settings',
            element: <RequireAuth><S><SettingsPage /></S></RequireAuth>,
            handle: CONTENT,
          },
          {
            path: '/settings/cached-bottles',
            element: <RequireAuth><S><CachedBottlesPage /></S></RequireAuth>,
            handle: CONTENT,
          },
          {
            path: '/subscription',
            element: <RequireAuth><S><SubscriptionPage /></S></RequireAuth>,
            handle: CONTENT,
          },
          {
            path: '/subscription/success',
            element: <RequireAuth><S><SubscriptionPage /></S></RequireAuth>,
            handle: CONTENT,
          },
          {
            path: '/subscription/cancel',
            element: <RequireAuth><S><SubscriptionPage /></S></RequireAuth>,
            handle: CONTENT,
          },

          // ── Discovery feed (full-screen) ──
          {
            path: '/discover',
            element: <RequireAuth><S><DiscoveryPage /></S></RequireAuth>,
            handle: WIDE,
          },

          // ── Fallback ──
          { path: '*', element: <S><SplashPage /></S> },
        ],
      },
    ],
  },
]);

export default function AppRouter() {
  return <RouterProvider router={router} />;
}
