/**
 * AppShell: the layout of the app's screens (as against the focused flows: signing in, scanning,
 * a game), from ViewportFrame.jsx. The main navigation (AppNav.jsx: a bottom tab bar on a phone, a
 * rail on a tablet, a sidebar on a desktop), then the scroll area, which holds the page in one
 * container: every screen is the same width, so nothing jumps as the player moves between them.
 *
 *   handle.secondary  a screen reached from a tab (a club, Settings): its own Back on a phone, and
 *                     no tab bar there
 *   handle.narrow     a page of settings or a list of rows: kept to a readable width, at the same
 *                     left edge as the rest
 *
 * Initialises usePushNotifications — auto-registers push token if permission already granted.
 *
 * Toasts are rendered once for the whole app, in main.jsx, not here: most screens sit outside AppShell.
 */

import { Outlet, useMatches } from 'react-router-dom';
import AppNav from './AppNav';
import { ScrollArea } from './ViewportFrame';
import usePushNotifications from '../../hooks/usePushNotifications';

export default function AppShell() {
  // Initialise push notifications (Priority 3) — silently registers token if already granted
  usePushNotifications();
  const matches = useMatches();
  const secondary = matches.some((m) => m.handle?.secondary);
  const narrow = matches.some((m) => m.handle?.narrow);

  return (
    <>
      <AppNav secondary={secondary} />
      <ScrollArea>
        <div className="cin-page" data-narrow={narrow || undefined}>
          <Outlet />
        </div>
      </ScrollArea>
    </>
  );
}
