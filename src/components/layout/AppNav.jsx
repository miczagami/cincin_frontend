/**
 * AppNav: the app's main navigation, one <nav> laid out three ways by width (src/styles/global.css,
 * "App navigation"), as the platforms' own apps do:
 *
 *   mobile  (< 600px)   a bottom tab bar, Scan raised in the middle: in reach of a thumb
 *   tablet  (600–1023)  a rail down the left side, icons over labels, Scan on top: a phone in
 *                       landscape keeps its height for the page, an iPad its width
 *   desktop (>= 1024)   a sidebar with the wordmark, a "Scan a bottle" button and the tabs as rows
 *
 * The tabs are links, so a desktop can open one in a new tab or window. A secondary screen (a club,
 * Settings: `secondary` from the route's handle) has its own Back on a phone and no tab bar there;
 * from a tablet up the rail or sidebar stays, so the player always sees where they are.
 */

import { Link, useLocation } from 'react-router-dom';
import { Home, Trophy, ScanLine, Wine, User } from 'lucide-react';
import Logo from '../brand/Logo';

/** The tabs, in their bottom-bar order. `match`: the screens under each, so its tab lights up there too. */
const NAV = [
  { path: '/', icon: Home, label: 'Home', match: ['/game', '/discover', '/notifications'] },
  { path: '/clubs', icon: Trophy, label: 'Clubs' },
  { path: '/scan', icon: ScanLine, label: 'Scan', scan: true },
  { path: '/cellar', icon: Wine, label: 'Cellar' },
  { path: '/profile', icon: User, label: 'Profile', match: ['/palate', '/settings', '/subscription'] },
];

const isActive = (item, pathname) => (
  item.path === '/'
    ? pathname === '/' || item.match.some((p) => pathname.startsWith(p))
    : [item.path, ...(item.match ?? [])].some((p) => pathname === p || pathname.startsWith(`${p}/`))
);

export default function AppNav({ secondary = false }) {
  const { pathname } = useLocation();

  return (
    <nav aria-label="Main" className="cin-nav" data-secondary={secondary || undefined}>
      {/* The sidebar's wordmark and the rail's mark; the tabs below say where each goes */}
      <div className="cin-nav-brand" aria-hidden="true">
        <Logo variant="horizontal" height={28} className="cin-nav-wordmark" title="" />
        <Logo variant="mark" height={28} className="cin-nav-mark" title="" />
      </div>
      <ul className="cin-nav-list">
        {NAV.map((item) => {
          const active = isActive(item, pathname);
          const Icon = item.icon;
          return (
            <li key={item.path} className={item.scan ? 'cin-nav-scan-slot' : undefined}>
              <Link
                to={item.path}
                aria-current={active ? 'page' : undefined}
                className={item.scan ? 'cin-nav-scan' : 'cin-nav-item'}
              >
                <span className="cin-nav-icon" aria-hidden="true">
                  <Icon strokeWidth={item.scan ? 2.5 : active ? 2.2 : 1.8} />
                </span>
                <span className="cin-nav-label">
                  {item.scan ? <><span className="cin-nav-label-long">Scan a bottle</span><span className="cin-nav-label-short">{item.label}</span></> : item.label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
