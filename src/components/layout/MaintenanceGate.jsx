/**
 * MaintenanceGate: while the API is down for maintenance (context/appConfigStore.js), a full-screen
 * message over the app, in place of the errors its calls would otherwise show. The app stays
 * mounted beneath it, out of reach, so a game still running over the live connection carries on.
 *
 * The store looks every so often whether maintenance has ended (Try again looks at once). When it
 * has, the screen goes, and the app beneath loads afresh: its screens read again what they couldn't
 * read meanwhile.
 */

import { useState } from 'react';
import Logo from '../brand/Logo';
import { Button } from '../ui';
import useAppConfigStore from '../../context/appConfigStore';

export function MaintenanceScreen({ message }) {
  const [checking, setChecking] = useState(false);

  const check = async () => {
    setChecking(true);
    try {
      await useAppConfigStore.getState().refresh({ fresh: true });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="maintenance-title"
      aria-describedby="maintenance-message"
      className="fixed inset-0 z-[100] overflow-y-auto overscroll-contain bg-cin-espresso cin-overlay-pad flex flex-col items-center cin-center-safe text-center animate-fade-in"
    >
      <Logo variant="mark" width={64} aria-hidden="true" />
      <h1 id="maintenance-title" className="font-display font-bold text-xl text-cin-cream mt-6">
        We&apos;ll be right back
      </h1>
      <p id="maintenance-message" className="text-sm text-cin-text font-body mt-2 max-w-xs whitespace-pre-line">
        {message}
      </p>
      <p className="text-xs text-cin-muted font-body mt-4 max-w-xs">
        CinCin carries on by itself once we&apos;re back.
      </p>
      <div className="w-full max-w-xs mt-8">
        {/* The screen takes the focus from the app it covers */}
        <Button autoFocus loading={checking} onClick={check}>Try again</Button>
      </div>
    </div>
  );
}

export default function MaintenanceGate({ children }) {
  const maintenance = useAppConfigStore((s) => s.maintenance);
  const recoveries = useAppConfigStore((s) => s.recoveries);

  return (
    <>
      {/* Keyed by the recoveries, so the app loads afresh as maintenance ends */}
      <div
        key={recoveries}
        className="contents"
        inert={maintenance ? '' : undefined}
        aria-hidden={maintenance ? 'true' : undefined}
      >
        {children}
      </div>
      {maintenance && <MaintenanceScreen message={maintenance.message} />}
    </>
  );
}
