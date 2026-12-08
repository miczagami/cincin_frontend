/**
 * RecoveryScreen: what a player sees when a screen fails to render, in place
 * of a blank page or a raw stack. It offers a way back: reload, or go home
 * (or sign out, when Home itself is the broken screen).
 *
 * Every action loads the page afresh rather than navigating in-app, so it
 * still works when the router or app state is what broke.
 */

import { useState } from 'react';
import Logo from '../brand/Logo';
import { Button } from '../ui';
import useAuthStore from '../../context/authStore';
import { endSessionOnDevice } from '../../services/api';
import { waitAtMost } from '../../utils/waitAtMost';

// How long Sign out waits for the server before ending the session on this device anyway
const SIGN_OUT_WAIT_MS = 5000;

/** End the session (on the server if it answers in time, on this device always), then load the auth screen afresh. */
async function signOut() {
  try {
    await waitAtMost(useAuthStore.getState().logout(), SIGN_OUT_WAIT_MS);
  } finally {
    // Logout may not have got this far, and loading /auth would cut it off
    await endSessionOnDevice();
    window.location.assign('/auth');
  }
}

export default function RecoveryScreen() {
  const [signingOut, setSigningOut] = useState(false);

  // Home is where "Go home" leads, so when Home itself is broken, signing out is the way back
  const wayBack = window.location.pathname === '/'
    ? {
      hint: 'Try again, or sign out and back in.',
      button: <Button variant="outline" loading={signingOut} onClick={() => { setSigningOut(true); signOut(); }}>Sign out</Button>,
    }
    : {
      hint: 'Try again, or head back home.',
      button: <Button variant="outline" onClick={() => window.location.assign('/')}>Go home</Button>,
    };

  return (
    // Its own scroll area: it also shows outside the app shell, when the whole app fails (AppErrorBoundary)
    <div className="h-full overflow-y-auto overscroll-contain bg-cin-espresso px-gutter py-8 flex flex-col items-center cin-center-safe text-center animate-fade-in">
      <Logo variant="mark" width={64} aria-hidden="true" />
      <h1 className="font-display font-bold text-xl text-cin-cream mt-6">Something went wrong</h1>
      <p className="text-sm text-cin-muted font-body mt-2 max-w-xs">
        This screen couldn't load. {wayBack.hint}
      </p>
      <div className="w-full max-w-xs mt-8 flex flex-col gap-3">
        {/* Reloading mid-sign-out would cancel it, so Try again waits for Sign out */}
        <Button disabled={signingOut} onClick={() => window.location.reload()}>Try again</Button>
        {wayBack.button}
      </div>
    </div>
  );
}
