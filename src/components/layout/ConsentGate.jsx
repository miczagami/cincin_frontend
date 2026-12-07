/**
 * ConsentGate: while the signed-in player is behind on the Terms or the Privacy Policy (the API
 * answered 409 consent_required, context/consentStore.js), the agreement step over the app, as
 * MaintenanceGate shows its screen (frontend #73). Once they agree, the step goes and the app
 * beneath loads afresh, reading again what it was refused.
 *
 * A player who won't agree can log out. The API still lets them stop billing, take a copy of their
 * data or delete their account (backend#40), from the app once they agree, or by asking support.
 * Logging out here asks first, as everywhere, before discarding games played offline that haven't
 * synced (#84). With the player behind on the documents the API refuses their sync too, so any
 * such game is one they would lose.
 */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import AgreementStep from '../consent/AgreementStep';
import LogOutDiscardDialog from './LogOutDiscardDialog';
import useConsentStore from '../../context/consentStore';
import useAuthStore from '../../context/authStore';
import { useEndSession } from '../../hooks/useSignOut';
import useToast from '../../hooks/useToast';
import { consents as consentsApi } from '../../services/api';
import { consentErrorOf } from '../../utils/consents';

function ConsentScreen() {
  const { t } = useTranslation();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const { endSession, discardPrompt } = useEndSession();

  const onAgree = async (consents) => {
    setBusy(true);
    try {
      await consentsApi.give({ consents, source: 'consent_step' });
      useConsentStore.getState().accepted();
      return {};
    } catch (err) {
      if (consentErrorOf(err)?.kind === 'stale') return { stale: true };
      toast.error(t('consent.saveFailed'));
      return {};
    } finally {
      setBusy(false);
    }
  };

  // A full page load, not a route change: the gate sits outside the router
  const logOut = async () => {
    setLeaving(true);
    if (await endSession()) window.location.assign('/auth');
    else setLeaving(false);
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={t('consent.updatedTitle')} className="fixed inset-0 z-[90] overflow-y-auto bg-cin-espresso">
      <AgreementStep
        updated
        submitLabel={t('consent.agreeAndContinue')}
        busy={busy}
        onAgree={onAgree}
        footer={<button type="button" onClick={logOut} disabled={leaving} aria-busy={leaving} className="cin-btn-ghost w-full">{t('consent.logOut')}</button>}
      />
      <LogOutDiscardDialog prompt={discardPrompt} />
    </div>
  );
}

export default function ConsentGate({ children }) {
  const required = useConsentStore((s) => s.required);
  const acceptances = useConsentStore((s) => s.acceptances);
  const signedIn = useAuthStore((s) => s.isAuthenticated);
  const asking = Boolean(required && signedIn);

  return (
    <>
      {/* Keyed by the acceptances, so the app loads afresh once the player has agreed */}
      <div key={acceptances} className="contents" inert={asking ? '' : undefined} aria-hidden={asking ? 'true' : undefined}>
        {children}
      </div>
      {asking && <ConsentScreen />}
    </>
  );
}
