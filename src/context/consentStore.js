/**
 * Whether the signed-in player must agree to the current Terms and Privacy Policy before going on
 * (frontend #73). The API answers any call with 409 consent_required while they are behind on
 * either (backend#40); the API client reports it here, and ConsentGate shows the agreement step
 * over the app until the player agrees.
 */
import { create } from 'zustand';

const useConsentStore = create((set) => ({
  /** The documents the API asks the player to agree to ([{ type, version }]), or null */
  required: null,
  /** How many times the player has caught up: the app beneath the step loads afresh each time */
  acceptances: 0,

  /** The API turned a call away until the player agrees to `required`. */
  requireConsent: (required) => set({ required }),

  /** The player has agreed: the step goes, and the app reads again what it was refused. */
  accepted: () => set((s) => ({ required: null, acceptances: s.acceptances + 1 })),

  /** The player signed out: nothing is asked of whoever signs in next until the API says so. */
  reset: () => set({ required: null }),
}));

export default useConsentStore;
