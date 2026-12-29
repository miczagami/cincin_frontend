/**
 * Subscription Store — Phase 4
 * Zustand store for subscription state management.
 *
 * Handles:
 * - Subscription status fetching
 * - Stripe checkout session creation
 * - Billing portal session creation
 * - Cancel / reactivate flows
 * - Trial eligibility checking
 *
 * Spec ref: Sections 8.1, 8.2
 * Timeline: Weeks 14–16
 */

import { create } from 'zustand';
import { subscription } from '../services/api';
import { rememberCheckout } from '../services/checkoutTracking';
import { analyticsClientId } from '../services/analytics';

/**
 * Settle an action the server refused: keep its reason as the store's error and hand it to the
 * screen. Each action answers { success: true, ...the server's answer } or { success: false, error }.
 */
function failed(set, err, fallback) {
  const error = err.response?.data?.error || fallback;
  set({ error, isLoading: false });
  return { success: false, error };
}

const useSubscriptionStore = create((set, get) => ({
  // ─── State ───
  status: null,         // { tier, status, plan, currentPeriodEnd, trialUsed, trialEligible, ... }
  trial: null,          // { eligible, trialDays, message }
  isLoading: false,
  error: null,

  // ─── Computed helpers ───
  isPro: () => get().status?.tier === 'PRO',
  isTrialing: () => get().status?.status === 'trialing',
  isCanceling: () => get().status?.status === 'canceling',
  // Pro given by CinCin staff without payment, until currentPeriodEnd: nothing to bill or cancel
  isComped: () => get().status?.status === 'comped',

  // ─── Actions ───

  /**
   * Fetch current subscription status from backend.
   */
  fetchStatus: async () => {
    set({ isLoading: true, error: null });
    try {
      const data = await subscription.getStatus();
      set({ status: data, isLoading: false });
      return data;
    } catch (err) {
      set({ error: err.response?.data?.error || 'Failed to load subscription', isLoading: false });
      return null;
    }
  },

  /**
   * Create Stripe checkout session and redirect user.
   * @param {'monthly'|'annual'} plan
   */
  startCheckout: async (plan = 'monthly') => {
    set({ isLoading: true, error: null });
    try {
      // The API sets where Stripe returns the player (the app's /subscription screens)
      const data = await subscription.createCheckout({ plan, gaClientId: analyticsClientId() });

      // Redirect to Stripe Checkout (or mock URL in dev)
      if (data.url) {
        rememberCheckout({ plan, trialApplied: data.trialApplied });
        window.location.href = data.url;
      }

      set({ isLoading: false });
      return { success: true, ...data };
    } catch (err) {
      return failed(set, err, 'Failed to start checkout');
    }
  },

  /**
   * Open Stripe billing portal for self-service management.
   */
  openBillingPortal: async () => {
    set({ isLoading: true, error: null });
    try {
      // The API sets where the portal returns the player (Settings)
      const data = await subscription.createPortal({});
      if (data.url) {
        window.location.href = data.url;
      }
      set({ isLoading: false });
      return { success: true, ...data };
    } catch (err) {
      return failed(set, err, 'Failed to open billing portal');
    }
  },

  /**
   * Cancel subscription at end of billing period.
   */
  cancelSubscription: async () => {
    set({ isLoading: true, error: null });
    try {
      const result = await subscription.cancel();
      // Refresh status after cancel
      await get().fetchStatus();
      set({ isLoading: false });
      return { success: true, ...result };
    } catch (err) {
      return failed(set, err, 'Failed to cancel subscription');
    }
  },

  /**
   * Reactivate a subscription set to cancel.
   */
  reactivateSubscription: async () => {
    set({ isLoading: true, error: null });
    try {
      const result = await subscription.reactivate();
      await get().fetchStatus();
      set({ isLoading: false });
      return { success: true, ...result };
    } catch (err) {
      return failed(set, err, 'Failed to reactivate');
    }
  },

  /**
   * Check if user is eligible for the 7-day trial.
   * Called after first game completion (Section 8.2).
   */
  checkTrialEligibility: async () => {
    try {
      const data = await subscription.checkTrial();
      set({ trial: data });
      return data;
    } catch {
      return { eligible: false };
    }
  },

  /**
   * Clear error state.
   */
  clearError: () => set({ error: null }),
}));

export default useSubscriptionStore;
