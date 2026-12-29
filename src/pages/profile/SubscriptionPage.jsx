/**
 * SubscriptionPage — Priority 4 (Updated)
 * Spec ref: Sections 8.1, 8.2
 *
 * Changes from Phase 4:
 * - handleCheckout: toast 'Redirecting to checkout…' (info) before Stripe redirect
 * - handleCheckout: toast error on failure instead of alert()
 * - handleCheckout: email verification gate now uses toast instead of alert()
 * - handleCancel: toast on success/error
 * - handleReactivate: toast on success/error
 * - handleBillingPortal: toast 'Opening billing portal…' and on error
 * - clearError: no longer needed for display — errors go to toast
 */

import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import useSubscriptionStore from '../../context/subscriptionStore';
import useAuthStore from '../../context/authStore';
import useToast from '../../hooks/useToast';
import { trackCheckoutReturn } from '../../services/checkoutTracking';
import { ScreenHeader, Button, Card, Pill, Spinner } from '../../components/ui';

const PRO_FEATURES = [
  'Unlimited bottle scans',
  'Full Palate Profile & analytics',
  'Unlimited Cellar Club memberships',
  'Custom game settings',
  'Game history & replay',
  'Global leaderboards',
  'Ad-free experience',
  'Priority AI scanning',
];

/** Where checkout returns the player (the backend's appLinks), and how it went. */
const CHECKOUT_RETURNS = {
  '/subscription/success': 'success',
  '/subscription/cancel': 'cancel',
};

export default function SubscriptionPage() {
  const navigate = useNavigate();
  const toast = useToast();

  const {
    status, trial, isLoading,
    fetchStatus, checkTrialEligibility, startCheckout,
    cancelSubscription, reactivateSubscription, openBillingPortal,
    isPro, isTrialing, isCanceling, isComped, clearError,
  } = useSubscriptionStore();
  const { user } = useAuthStore();

  const [selectedPlan, setSelectedPlan] = useState('monthly');
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);

  useEffect(() => {
    fetchStatus();
    checkTrialEligibility();
  }, [fetchStatus, checkTrialEligibility]);

  // Checkout returns the player to /subscription/success or /subscription/cancel. Say how it went
  // once, though React runs this twice in development.
  const { pathname, search } = useLocation();
  const checkoutReturn = CHECKOUT_RETURNS[pathname];
  const toldCheckoutReturn = useRef(false);
  useEffect(() => {
    if (!checkoutReturn || toldCheckoutReturn.current) return;
    toldCheckoutReturn.current = true;
    trackCheckoutReturn(checkoutReturn === 'success');
    if (checkoutReturn === 'success') toast.success('Subscription activated! Welcome to Pro.');
    else toast.info('Checkout cancelled — you can upgrade any time.');
    // Analytics doesn't load while the URL has Stripe's session ID, which nothing here needs
    if (search) navigate(pathname, { replace: true });
  }, [checkoutReturn, pathname, search, navigate]);

  const handleCheckout = async () => {
    // Email verification gate
    if (!user?.emailVerified) {
      toast.warning('Please verify your email before subscribing. Check your inbox for a verification link.');
      return;
    }

    toast.info('Redirecting to checkout…');
    const result = await startCheckout(selectedPlan);
    if (!result?.success) {
      toast.error(result?.error || 'Could not start checkout. Please try again.');
    }
    // On success Stripe redirects the browser, so no toast needed here
  };

  const handleCancel = async () => {
    const result = await cancelSubscription();
    setShowCancelConfirm(false);
    if (result?.success) {
      toast.info('Subscription cancelled. You will retain Pro access until the end of your billing period.');
    } else {
      toast.error(result?.error || 'Could not cancel subscription. Please try again.');
    }
  };

  const handleReactivate = async () => {
    const result = await reactivateSubscription();
    if (result?.success) {
      toast.success('Subscription reactivated! Pro access continues as normal.');
    } else {
      toast.error(result?.error || 'Could not reactivate subscription. Please try again.');
    }
  };

  const handleBillingPortal = async () => {
    toast.info('Opening billing portal…');
    const result = await openBillingPortal();
    if (!result?.success) {
      toast.error(result?.error || 'Could not open billing portal. Please try again.');
    }
  };

  if (isLoading && !status) {
    return (
      <div className="min-h-full bg-cin-espresso flex items-center justify-center">
        <Spinner />
      </div>
    );
  }

  const isActivePro = isPro?.();
  const isCancellingState = isCanceling?.();
  const isOnTrial = isTrialing?.();
  const isCompedState = isComped?.();

  return (
    <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-8">
      <ScreenHeader title="Subscription" onBack={() => navigate('/profile')} />

      {/* Active subscription state */}
      {isActivePro && (
        <>
          <Card className="mt-4 bg-cin-gold/10 border-cin-gold/30">
            <div className="flex items-center gap-3">
              <span className="text-2xl">👑</span>
              <div className="flex-1">
                <p className="text-sm font-bold text-cin-cream">
                  {isOnTrial ? 'Pro Trial' : isCompedState ? 'Pro (complimentary)' : 'Pro'} — Active
                </p>
                {status?.currentPeriodEnd && (
                  <p className="text-xs text-cin-muted">
                    {isCancellingState || isCompedState
                      ? `Access until ${new Date(status.currentPeriodEnd).toLocaleDateString()}`
                      : `Renews ${new Date(status.currentPeriodEnd).toLocaleDateString()}`}
                  </p>
                )}
              </div>
              <Pill color="gold">PRO</Pill>
            </div>
          </Card>

          {/* Complimentary Pro from CinCin: no payment to manage or cancel */}
          {isCompedState ? (
            <p className="mt-4 text-xs text-cin-muted text-center">
              CinCin gave you Pro free until then. When it ends you're back on Free, and can subscribe then to keep Pro.
            </p>
          ) : (
          <div className="mt-4 space-y-2">
            <Button variant="outline" fullWidth onClick={handleBillingPortal}>
              Manage Billing
            </Button>

            {isCancellingState ? (
              <Button variant="outline" fullWidth onClick={handleReactivate} loading={isLoading}>
                Reactivate Subscription
              </Button>
            ) : (
              showCancelConfirm ? (
                <Card className="border-cin-red/30">
                  <p className="text-sm text-cin-text mb-3">
                    Cancel Pro? Your subscription will remain active until the end of the current billing period.
                  </p>
                  <div className="flex gap-2">
                    <Button variant="outline" className="flex-1" onClick={() => setShowCancelConfirm(false)}>
                      Keep Pro
                    </Button>
                    <Button
                      variant="primary"
                      className="flex-1 !bg-cin-red"
                      onClick={handleCancel}
                      loading={isLoading}
                    >
                      Cancel
                    </Button>
                  </div>
                </Card>
              ) : (
                <button
                  onClick={() => setShowCancelConfirm(true)}
                  className="w-full min-h-[44px] text-xs text-cin-muted text-center py-2"
                >
                  Cancel subscription
                </button>
              )
            )}
          </div>
          )}
        </>
      )}

      {/* Free / upgrade state */}
      {!isActivePro && (
        <>
          <div className="mt-5 text-center">
            <h2 className="text-2xl font-display font-extrabold text-cin-cream">Go Pro</h2>
            <p className="text-sm text-cin-muted mt-1">Unlock the full CinCin experience</p>
          </div>

          {/* Plan toggle */}
          <div className="flex gap-2 mt-5">
            {[
              { value: 'monthly', label: 'Monthly', price: '$12.99/mo' },
              { value: 'annual', label: 'Annual', price: '$9.99/mo', badge: 'Save ~20%' },
            ].map((plan) => (
              <button
                key={plan.value}
                onClick={() => setSelectedPlan(plan.value)}
                className={`flex-1 py-3 rounded-xl border text-center transition-all
                  ${selectedPlan === plan.value
                    ? 'bg-cin-gold/15 border-cin-gold'
                    : 'bg-cin-card border-cin-border'}`}
              >
                <p className={`text-sm font-bold ${selectedPlan === plan.value ? 'text-cin-gold' : 'text-cin-cream'}`}>
                  {plan.label}
                </p>
                <p className="text-xs text-cin-muted">{plan.price}</p>
                {plan.badge && (
                  <span className="text-[10px] text-cin-green font-semibold">{plan.badge}</span>
                )}
              </button>
            ))}
          </div>

          {/* Feature list */}
          <Card className="mt-4">
            <p className="text-xs text-cin-muted font-semibold uppercase tracking-wider mb-3">What you get</p>
            <div className="space-y-2">
              {PRO_FEATURES.map((feature) => (
                <div key={feature} className="flex items-center gap-2">
                  <span className="text-cin-gold text-sm">✓</span>
                  <span className="text-sm text-cin-cream">{feature}</span>
                </div>
              ))}
            </div>
          </Card>

          {/* CTA */}
          <div className="mt-5">
            {trial?.eligible ? (
              <>
                <Button fullWidth onClick={handleCheckout} loading={isLoading}>
                  Start 7-Day Free Trial
                </Button>
                <p className="text-[11px] text-cin-muted text-center mt-2">
                  Trial starts after your first game. Cancel anytime.
                </p>
              </>
            ) : (
              <Button fullWidth onClick={handleCheckout} loading={isLoading}>
                Subscribe — {selectedPlan === 'annual' ? '$9.99/mo' : '$12.99/mo'}
              </Button>
            )}
          </div>

          {!user?.emailVerified && (
            <p className="text-[11px] text-cin-orange text-center mt-3">
              ⚠️ Email verification required before subscribing.{' '}
              <button className="underline text-cin-gold" onClick={() => navigate('/settings')}>
                Verify now →
              </button>
            </p>
          )}
        </>
      )}
    </div>
  );
}
