import { useNavigate, useLocation } from 'react-router-dom';
import { Home, Trophy, ScanLine, ShoppingBag, User } from 'lucide-react';

const NAV = [
  { path: '/', icon: Home, label: 'Home' },
  { path: '/clubs', icon: Trophy, label: 'Clubs' },
  { path: '/scan', icon: ScanLine, label: 'Scan', accent: true },
  { path: '/buy', icon: ShoppingBag, label: 'Buy' },
  { path: '/profile', icon: User, label: 'Profile' },
];

export default function BottomNav() {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  return (
    // In the shell's last row (AppShell.jsx), not fixed: it stays at the bottom of the visible screen,
    // above the keyboard, and clear of the home indicator
    <nav
      aria-label="Main"
      className="relative z-40 bg-cin-surface border-t border-cin-border flex items-start pt-1.5 short:pt-1"
      style={{ minHeight: 'calc(var(--cin-nav-h) + env(safe-area-inset-bottom))', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {NAV.map((item) => {
        const active = item.path === '/' ? pathname === '/' : pathname.startsWith(item.path);
        const Icon = item.icon;
        return (
          <button key={item.path} onClick={() => navigate(item.path)}
            aria-current={active ? 'page' : undefined}
            className="flex-1 min-w-0 min-h-[44px] flex flex-col items-center gap-1 short:gap-0.5 bg-transparent border-none cursor-pointer">
            {item.accent ? (
              <div className="w-12 h-12 short:w-10 short:h-10 rounded-full bg-cin-gold flex items-center justify-center -mt-5 short:-mt-3 shadow-[0_6px_20px_rgba(203,161,53,0.35)]">
                <Icon className="w-5 h-5 text-cin-espresso" strokeWidth={2.5} />
              </div>
            ) : (
              <Icon className={`w-5 h-5 transition-colors ${active ? 'text-cin-gold' : 'text-cin-muted'}`} strokeWidth={active ? 2.2 : 1.8} />
            )}
            <span className={`max-w-full truncate text-[10px] font-display font-semibold tracking-[0.04em] uppercase ${active ? 'text-cin-gold' : 'text-cin-muted'}`}>
              {item.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
