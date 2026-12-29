/**
 * Tells analytics how a Pro checkout went. Stripe's page is on another site, so what was being
 * bought is kept in this tab (sessionStorage, like the login) until Stripe returns the player.
 */
import { track } from './analytics.js';

const KEY = 'cin_checkout';
const CURRENCY = 'AUD';
// What the first payment is, GST included: the annual plan is billed once a year ($9.99 a month)
const PRICES = { monthly: 12.99, annual: 119.88 };

/** The player is leaving for Stripe. `trialApplied`: they start on the free trial, paying nothing yet. */
export function rememberCheckout({ plan, trialApplied }) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ plan, trialApplied: Boolean(trialApplied) })); } catch { /* not counted */ }
}

/** Stripe returned the player. Counts a completed checkout once: a reload finds nothing kept. */
export function trackCheckoutReturn(completed) {
  let checkout = null;
  try {
    checkout = JSON.parse(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
  } catch { /* nothing to count */ }
  if (!completed || !checkout) return;
  const { plan, trialApplied } = checkout;
  if (trialApplied) {
    track('start_trial', { plan });
    return;
  }
  const value = PRICES[plan];
  track('purchase', {
    currency: CURRENCY,
    value,
    items: [{ item_id: `pro_${plan}`, item_name: 'CinCin Pro', item_variant: plan, price: value, quantity: 1 }],
  });
}
