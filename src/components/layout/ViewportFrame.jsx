/**
 * ViewportFrame: the frame every route renders in (see "Viewport lock" in src/styles/global.css).
 * It fills the browser window at every width; what changes with the width is the arrangement:
 *
 *   .cin-stage   fills the visible screen
 *   .cin-shell   data-mode="app": the app's screens (AppShell.jsx: the navigation, and the page in
 *                its container), from the route's handle.layout
 *                data-mode="focus": a flow with no navigation (signing in, scanning, a game), in
 *                one centred column (.cin-focus) from a tablet up; a short form
 *                (handle.center: signing in) also centred top to bottom
 *   ScrollArea   the one scrolling box
 */

import { useEffect, useRef } from 'react';
import { Outlet, useLocation, useMatches, useRouteError } from 'react-router-dom';

/** The page's scroll area: back to the top on each new screen, as a page load would be. */
export function ScrollArea({ children }) {
  const ref = useRef(null);
  const { pathname } = useLocation();
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
  }, [pathname]);
  return (
    <main id="main-content" ref={ref} tabIndex={-1} className="cin-scroll focus:outline-none">
      {children}
    </main>
  );
}

/**
 * The frame's own errorElement. Without one, React Router catches at its root route with its
 * default "Unexpected Application Error" screen; rethrowing hands the error on to the app-level
 * boundary (AppErrorBoundary in main.jsx) instead, as when the route-level recovery screen itself
 * fails, or the frame does.
 */
export function PassToAppBoundary() {
  throw useRouteError();
}

export default function ViewportFrame() {
  const matches = useMatches();
  const app = matches.some((m) => m.handle?.layout === 'app');
  const center = matches.some((m) => m.handle?.center);
  return (
    <div className="cin-stage">
      <div className="cin-shell" data-mode={app ? 'app' : 'focus'}>
        {app ? <Outlet /> : (
          <ScrollArea>
            <div className="cin-focus" data-center={center || undefined}><Outlet /></div>
          </ScrollArea>
        )}
      </div>
    </div>
  );
}
