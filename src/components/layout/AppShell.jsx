/**
 * AppShell — the layout of the screens with the bottom nav: the scroll area, and the nav below it
 * in the shell's last row (ViewportFrame.jsx), so the nav always sits at the bottom of the visible
 * screen, above the keyboard too, and never covers the page.
 *
 * Initialises usePushNotifications — auto-registers push token if permission already granted.
 *
 * Toasts are rendered once for the whole app, in main.jsx, not here: most screens sit outside AppShell.
 */

import { Outlet } from 'react-router-dom';
import BottomNav from './BottomNav';
import { ScrollArea } from './ViewportFrame';
import usePushNotifications from '../../hooks/usePushNotifications';

export default function AppShell() {
  // Initialise push notifications (Priority 3) — silently registers token if already granted
  usePushNotifications();

  return (
    <>
      <ScrollArea>
        <Outlet />
      </ScrollArea>
      <BottomNav />
    </>
  );
}
