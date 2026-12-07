import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../context/authStore';
import { forgetReturnPath } from '../services/returnPath';
import { offlineSync } from '../services/api';
import {
  getPendingGames, getGamesInProgress, markGameSynced, markGameRefused, clearSyncedGames,
} from '../utils/offlineGame';
import { syncOfflineGames } from '../utils/offlineSync';
import { gamesLogOutDiscards } from '../utils/logOutGames';
import useToast from './useToast';

// The games kept on this device, as gamesLogOutDiscards reads and syncs them
const device = {
  online: () => navigator.onLine,
  waiting: getPendingGames,
  inProgress: getGamesInProgress,
  sync: (games, signedInId) => syncOfflineGames(games, {
    send: (game) => offlineSync.sync({ ...game, localId: game.localId }),
    markSynced: markGameSynced,
    markRefused: markGameRefused,
    signedInId,
  }).then(() => clearSyncedGames().catch(() => {})),
};

/**
 * The steps of signing out on purpose, with no screen to go to after: a screen outside the router
 * (ConsentGate) uses them as they are, and useSignOut goes on to the splash screen or the login form.
 *
 * Signing out deletes what the app kept on the device (#84). The player's games played offline
 * sync first, if the device is online; any game that would still be lost (offline, a sync that
 * failed, a game in progress) is discarded only once the player says so (`discardPrompt`, which
 * the screen shows as LogOutDiscardDialog).
 *
 * `endSession()` resolves true once the player is signed out, false if they kept their games.
 */
export function useEndSession() {
  const logout = useAuthStore((s) => s.logout);
  // { count, answer(discard) } while the player is asked whether to discard their unsynced games
  const [discardPrompt, setDiscardPrompt] = useState(null);

  const askToDiscard = (count) => new Promise((resolve) => {
    setDiscardPrompt({ count, answer: (discard) => { setDiscardPrompt(null); resolve(discard); } });
  });

  const endSession = async () => {
    const lost = await gamesLogOutDiscards(useAuthStore.getState().user?.id, device);
    if (lost > 0 && !(await askToDiscard(lost))) return false;
    await logout();
    // Leaving a screen behind sign-in remembers it as where signing in should end
    forgetReturnPath();
    return true;
  };

  return { endSession, discardPrompt };
}

/**
 * A player signing out on purpose: Log Out ends at the splash screen, Switch account at the
 * login form, so someone else at the table can sign in on this phone. The steps are useEndSession's.
 *
 * Either way, the next sign-in ends at Home, not on the screen the last player left from.
 */
export default function useSignOut() {
  const navigate = useNavigate();
  const toast = useToast();
  const { endSession, discardPrompt } = useEndSession();
  const [signingOut, setSigningOut] = useState(null); // 'logOut' | 'switchAccount' | null

  const signOut = async (kind) => {
    // Until logout has finished the player still counts as signed in, and /auth would
    // send them on to Home, whose calls would end the session with a full page load
    setSigningOut(kind);
    if (!(await endSession())) {
      setSigningOut(null);
      return;
    }
    if (kind === 'switchAccount') {
      toast.info('Signed out. Sign in to another account.');
      navigate('/auth/login');
    } else {
      toast.info('Logged out.');
      navigate('/auth');
    }
  };

  return {
    logOut: () => signOut('logOut'),
    switchAccount: () => signOut('switchAccount'),
    signingOut,
    discardPrompt,
  };
}
