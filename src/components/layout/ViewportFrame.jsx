/**
 * ViewportFrame: the app shell every route renders in (see "Viewport lock" in src/styles/global.css).
 *
 *   .cin-stage   fills the visible screen, clear of the notch at the sides
 *   .cin-shell   the app: full width on a phone; from 600px wide, capped and centred. Its width
 *                class comes from the deepest matched route's handle.width: 'game' (480px, the
 *                default), 'content' (720px) or 'wide' (1080px, multi-column)
 *   ScrollArea   the one scrolling box, unless the route's layout (AppShell, handle.nav) brings
 *                its own with the bottom nav below it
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
  const width = [...matches].reverse().find((m) => m.handle?.width)?.handle.width ?? 'game';
  const ownLayout = matches.some((m) => m.handle?.nav);
  return (
    <div className="cin-stage">
      <div className="cin-shell" data-width={width}>
        {ownLayout ? <Outlet /> : <ScrollArea><Outlet /></ScrollArea>}
      </div>
    </div>
  );
}
