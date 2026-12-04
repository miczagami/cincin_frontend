import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../context/authStore';
import { forgetReturnPath } from '../services/returnPath';
import useToast from './useToast';

/**
 * A player signing out on purpose: Log Out ends at the splash screen, Switch account at the
 * login form, so someone else at the table can sign in on this phone.
 *
 * Either way, the next sign-in ends at Home, not on the screen the last player left from.
 */
export default function useSignOut() {
  const navigate = useNavigate();
  const toast = useToast();
  const logout = useAuthStore((s) => s.logout);
  const [signingOut, setSigningOut] = useState(null); // 'logOut' | 'switchAccount' | null

  const signOut = async (kind) => {
    // Until logout has finished the player still counts as signed in, and /auth would
    // send them on to Home, whose calls would end the session with a full page load
    setSigningOut(kind);
    await logout();
    // Leaving a screen behind sign-in remembers it as where signing in should end
    forgetReturnPath();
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
  };
}
