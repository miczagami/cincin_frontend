/**
 * SmartInstallBanner — Priority 6 (Phase 5)
 * Spec ref: Phase 5 Timeline — Install prompt UX refinement
 *
 * A non-intrusive install banner that slides up from the bottom.
 * Only shows when useInstallPrompt's `shouldShow` is true
 * (after first game or 3+ visits, respecting dismiss cooldown).
 *
 * Usage:
 *   import SmartInstallBanner from '../components/ui/SmartInstallBanner';
 *   <SmartInstallBanner />
 */

import { useInstallPrompt } from '../../hooks/useInstallPrompt';
import { colors, alpha } from '../../theme/brand';
import Logo from '../brand/Logo';

export default function SmartInstallBanner() {
  const { shouldShow, install, dismiss } = useInstallPrompt();

  if (!shouldShow) return null;

  return (
    <div
      className="fixed left-0 right-0 z-40 px-4 animate-slide-up"
      // Above the phone's tab bar (AppNav.jsx) and the home indicator
      style={{ bottom: 'calc(var(--cin-nav-h) + env(safe-area-inset-bottom, 0px) + 0.5rem)' }}
      role="complementary"
      aria-label="Install app banner"
    >
      <div
        className="max-w-[min(430px,100%)] mx-auto rounded-xl p-4 flex items-center gap-3"
        style={{
          background: `linear-gradient(135deg, ${colors.card} 0%, ${alpha(colors.merlot, 0.35)} 100%)`,
          border: `1px solid ${alpha(colors.gold, 0.25)}`,
          boxShadow: '0 -4px 24px rgba(0,0,0,0.4)',
        }}
      >
        {/* App icon */}
        <div className="w-10 h-10 rounded-[10px] bg-cin-espresso flex items-center justify-center flex-shrink-0">
          <Logo variant="mark" width={30} aria-hidden="true" />
        </div>

        {/* Text */}
        <div className="flex-1 min-w-0">
          <p className="text-cin-cream text-sm font-display font-bold leading-tight">
            Add CinCin to Home Screen
          </p>
          <p className="text-cin-muted text-xs mt-0.5">
            Faster access, works offline
          </p>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            onClick={dismiss}
            className="text-cin-muted text-xs hover:text-cin-cream transition-colors px-2 min-h-[44px]"
            aria-label="Dismiss install banner"
          >
            Later
          </button>
          <button
            onClick={install}
            className="bg-cin-gold text-cin-espresso text-xs font-bold px-4 min-h-[44px] rounded-lg hover:brightness-110 transition-all"
          >
            Install
          </button>
        </div>
      </div>
    </div>
  );
}
