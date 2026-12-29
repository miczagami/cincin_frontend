import { create } from 'zustand';
import { auth as authApi, ageVerify as ageApi, setAuth, endSessionOnDevice, getToken, API_TIMEOUT_MS } from '../services/api';
import { clearPlayerCaches, clearLeftPlayerCaches, holdPlayerCaches } from '../services/workerCaches';
import { waitAtMost } from '../utils/waitAtMost';
import { deleteOfflineData, reopenOfflineData } from '../utils/offlineGame';
import { maintenanceMessageOf } from '../utils/appSettings';
import useAppConfigStore from './appConfigStore';
import useConsentStore from './consentStore';
import { consentErrorOf } from '../utils/consents';
import { track } from '../services/analytics';

/**
 * A player is signing in on this tab. A tab left open signed out may have outlived the last
 * player's, so their responses go first (unless a tab still has a player signed in).
 */
async function signingIn() {
  try { await clearLeftPlayerCaches(); } catch {}
  holdPlayerCaches();
  // The device's offline data, deleted as the last player left, is kept again, for this one
  reopenOfflineData();
}

/**
 * How a sign-up or sign-in the server turned away failed, for the screen to show: `{ success: false,
 * error, status, stale }`. `stale`: its consents were to a document version that has since changed.
 */
function failure(err) {
  return {
    success: false,
    error: err.response?.data?.error || err.message,
    status: err.response?.status,
    stale: consentErrorOf(err)?.kind === 'stale',
  };
}

const useAuthStore = create((set, get) => {
  /** The server has signed the player in (`result`: its user and tokens). */
  const signedIn = async (result) => {
    await signingIn();
    setAuth({ accessToken: result.accessToken, refreshToken: result.refreshToken });
    set({ user: result.user, token: result.accessToken, isAuthenticated: true, ageVerified: result.user.ageVerified || false, isSubmitting: false, pendingSignUp: null });
    return { success: true };
  };

  return {
    user: null,
    token: null,
    // Reading the session as the app starts: the route guards wait for it (AuthGuard)
    isLoading: true,
    // A sign-up or sign-in is waiting for the server. Not isLoading: the guards would swap the screen
    // for a spinner, and the form that comes back would be a new, empty one, without the server's answer
    isSubmitting: false,
    isAuthenticated: false,
    ageVerified: false,
    ageVerifyStatus: null,
    /**
     * A sign-up waiting on the agreement step (frontend #73), kept in memory only (it can hold a
     * password): `{ kind: 'email', form, error? }` after the sign-up form, or `{ kind: 'social',
     * provider, signupToken }` after a first Apple or Google sign-in. Null once the account exists.
     */
    pendingSignUp: null,

    /** The sign-up form is filled in: on to the agreement step with it. */
    startSignUp: (form) => set({ pendingSignUp: { kind: 'email', form } }),

    /** The agreement step sends the player back to the sign-up form, to fix what `error` names. */
    backToSignUpForm: (error) => set((s) => ({
      pendingSignUp: s.pendingSignUp?.kind === 'email' ? { ...s.pendingSignUp, error } : null,
    })),

    init: async () => {
      const token = getToken();
      if (!token) {
        // Closing the app clears the tokens but not the worker's caches: the last player's responses
        // go unless another tab still has a player signed in
        try { await clearLeftPlayerCaches(); } catch {}
        set({ isLoading: false, isAuthenticated: false });
        return;
      }
      // Before the profile call: a tab starting signed out meanwhile must leave this player's caches alone
      holdPlayerCaches();
      try {
        // Its failure signs the player out, so it waits out a renewal the server may be slow to answer
        const user = await authApi.me({ waitsOutRenewal: true });
        set({ user, token, isAuthenticated: true, ageVerified: user.ageVerified || false, isLoading: false });
      } catch (err) {
        // The API is down for maintenance, which doesn't end the session: the maintenance screen
        // shows meanwhile, and the profile is read again once it's over
        if (maintenanceMessageOf(err)) {
          await useAppConfigStore.getState().untilMaintenanceEnds();
          return get().init();
        }
        // Signed out on this device, so the player's cached API responses go with the tokens
        await endSessionOnDevice();
        set({ isLoading: false, isAuthenticated: false, token: null, user: null });
      }
    },

    /** Create an email account with the `consents` the agreement step gives. */
    register: async ({ displayName, email, password, consents }) => {
      set({ isSubmitting: true });
      try {
        const result = await signedIn(await authApi.register({ displayName, email, password, consents }));
        track('sign_up', { method: 'email' });
        return result;
      } catch (err) {
        set({ isSubmitting: false });
        return failure(err);
      }
    },

    login: async (email, password) => {
      set({ isSubmitting: true });
      try {
        return await signedIn(await authApi.login({ email, password }));
      } catch (err) {
        set({ isSubmitting: false });
        return failure(err);
      }
    },

    /**
     * Sign in with Apple or Google. A new identity gets no account yet (backend#46, #55): resolves to
     * `{ success: true, needsConsent: true }`, and the agreement step finishes the sign-up.
     * `providerToken` is the ID token the provider gave. `displayName` is the name Apple gives
     * outside its token, on a player's first sign-in; without one the backend takes the token's.
     */
    socialLogin: async (provider, providerToken, displayName) => {
      set({ isSubmitting: true });
      try {
        const result = await authApi.socialLogin({ provider: provider.toUpperCase(), token: providerToken, ...(displayName && { displayName }) });
        if (result.needsConsent) {
          set({ isSubmitting: false, pendingSignUp: { kind: 'social', provider, signupToken: result.signupToken } });
          return { success: true, needsConsent: true };
        }
        return await signedIn(result);
      } catch (err) {
        set({ isSubmitting: false });
        return failure(err);
      }
    },

    /** Finish an Apple or Google sign-up from the agreement step, with the `consents` it gives. */
    completeSocialSignUp: async ({ signupToken, consents }) => {
      set({ isSubmitting: true });
      try {
        const method = get().pendingSignUp?.provider?.toLowerCase(); // signing in forgets it
        const result = await signedIn(await authApi.completeSocialSignUp({ signupToken, consents }));
        track('sign_up', { method });
        return result;
      } catch (err) {
        set({ isSubmitting: false });
        return failure(err);
      }
    },

    /**
     * The player declares their date of birth (YYYY-MM-DD) for a region. `status` is 'verified',
     * 'already_verified' or 'proof_required' (under age for the region, or they must prove it).
     */
    declareAge: async (dateOfBirth, region) => {
      try {
        const { status } = await ageApi.declare({ dateOfBirth, region });
        const verified = status !== 'proof_required';
        set({ ageVerified: verified, ageVerifyStatus: verified ? 'verified' : 'proof_required',
          user: get().user ? { ...get().user, ageVerified: verified } : null });
        return { success: true, status };
      } catch (err) {
        return { success: false, error: err.response?.data?.error || err.message };
      }
    },

    /** The player's age check: { verified, method, proofRequired }, or null when it can't be read. */
    checkAgeVerifyStatus: async () => {
      try {
        const result = await ageApi.status();
        const verified = result.verified === true;
        const status = verified ? 'verified' : result.proofRequired ? 'proof_required' : 'pending';
        set({ ageVerified: verified, ageVerifyStatus: status, user: get().user ? { ...get().user, ageVerified: verified } : null });
        return result;
      } catch { return null; }
    },

    logout: async () => {
      // The worker's cached API responses are this player's: the next one on this device mustn't get
      // them. Emptied before the server logout, which can hang until the app is closed, and again
      // after it, for what the app fetched while the player was still signed in
      try { await clearPlayerCaches(); } catch {}
      // So is what the app kept on the device for offline use: deleted, and kept shut until the next
      // player signs in (#84). A player logging out on purpose was asked first about any games played
      // offline that would go with it (useSignOut)
      const deleting = deleteOfflineData().catch(() => {});
      // The server logout, with any renewal it needs first, gets the API's usual time in all: after
      // that the player is signed out on this device whatever the server has said
      try {
        await waitAtMost(authApi.logout(), API_TIMEOUT_MS);
      } catch {}
      await endSessionOnDevice();
      await deleting;
      useConsentStore.getState().reset();
      set({ user: null, token: null, isAuthenticated: false, ageVerified: false, ageVerifyStatus: null });
    },

    setUser: (user) => set({ user }),
  };
});

if (typeof window !== 'undefined') {
  window.addEventListener('cin:auth-expired', () => useAuthStore.getState().logout());
}

export default useAuthStore;