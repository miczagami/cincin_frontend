/**
 * AppShell — Priority 4 (Updated)
 * Root authenticated layout wrapper.
 *
 * Changes from Phase 4:
 * - Initialises usePushNotifications — auto-registers push token if permission already granted (Priority 3)
 *
 * Toasts are rendered once for the whole app, in main.jsx, not here: most screens sit outside AppShell.
 */

import { Outlet } from 'react-router-dom';
import BottomNav from './BottomNav';
import usePushNotifications from '../../hooks/usePushNotifications';

export default function AppShell() {
  // Initialise push notifications (Priority 3) — silently registers token if already granted
  usePushNotifications();

  return (
    <div className="min-h-dvh bg-cin-espresso">
      <main id="main-content" className="pb-24">
        <Outlet />
      </main>
      <BottomNav />
    </div>
  );
}
