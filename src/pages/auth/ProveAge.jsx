import { useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { Button, ScreenHeader } from '../../components/ui';
import useAuthStore from '../../context/authStore';
import { ageVerify, consents } from '../../services/api';
import { mountIdCheck } from '../../services/idCheck';
import { reportError } from '../../services/errorReporting';
import { POLL_INTERVAL_MS, CHECK_TIMEOUT_MS } from '../../utils/idCheckTiming';

// A player who must prove their age (backend ADR 0001: they declared a date under their region's
// age, or staff asked for proof) can do it with an Onfido ID check, or by contacting us.
//
// ask → consent → starting → capture → sending → checking; any of them can end in failed.
// Verified, the store's ageVerified moves AgeVerifyPage on.

const SUPPORT_EMAIL = 'hello@playcincin.com';


/** Why the check failed: what the player is told, and whether starting again could help. */
const FAILURES = {
  start: { message: 'ageVerify.idStartFailed', retry: true },
  capture: { message: 'ageVerify.idCaptureFailed', retry: true },
  send: { message: 'ageVerify.idSendFailed', retry: true },
  unconfirmed: { message: 'ageVerify.idUnconfirmed', retry: false },
};

function ContactUs({ label }) {
  return (
    <p className="text-xs text-cin-muted font-body text-center leading-relaxed">
      {label}{' '}
      <a className="text-cin-gold underline" href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Proving my age')}`}>
        {SUPPORT_EMAIL}
      </a>
    </p>
  );
}

export default function ProveAge({ region }) {
  const { t } = useTranslation();
  const checkAgeVerifyStatus = useAuthStore((s) => s.checkAgeVerifyStatus);
  const [stage, setStage] = useState('ask');
  const [agreed, setAgreed] = useState(false);
  const [sdkToken, setSdkToken] = useState(null);
  const [failure, setFailure] = useState(null);
  const container = useRef(null);

  const fail = useCallback((why, error) => {
    if (error) reportError(error, { source: `id_check_${why}` });
    setFailure(why);
    setStage('failed');
  }, []);

  // What the player is shown and agrees to, recorded word for word with their consent
  const consentWording = [t('ageVerify.idConsentWho'), t('ageVerify.idConsentKeep'), t('ageVerify.idConsentAgree')].join('\n');

  const start = async () => {
    setStage('starting');
    try {
      const { versions } = await consents.current();
      await consents.give([{
        type: 'biometric_id_check', version: versions.biometric_id_check, granted: true, wording: consentWording, region: region.code,
      }], 'age_check');
      const result = await ageVerify.initiate({ region: region.code });
      // Verified meanwhile (staff, or a check started elsewhere): the store moves the page on
      if (result.status === 'already_verified') { await checkAgeVerifyStatus(); return; }
      setSdkToken(result.sdkToken);
      setStage('capture');
    } catch (error) {
      fail('start', error);
    }
  };

  // The SDK goes into the page's container while the player captures their ID, and out after
  useEffect(() => {
    if (stage !== 'capture') return undefined;
    let live = true;
    let handle;
    mountIdCheck({
      token: sdkToken,
      container: container.current,
      countryCode: region.code,
      onComplete: () => { if (live) setStage('sending'); },
      onError: (error) => { if (live) fail('capture', error); },
      onUserExit: () => { if (live) setStage('ask'); },
    }).then((mounted) => {
      if (live) handle = mounted;
      else mounted.tearDown().catch(() => {});
    }).catch((error) => { if (live) fail('capture', error); });
    return () => {
      live = false;
      handle?.tearDown().catch(() => {});
    };
  }, [stage, sdkToken, region.code, fail]);

  // The ID is uploaded: ask Onfido to check it
  useEffect(() => {
    if (stage !== 'sending') return undefined;
    let live = true;
    ageVerify.submit()
      .then(() => { if (live) setStage('checking'); })
      .catch((error) => { if (live) fail('send', error); });
    return () => { live = false; };
  }, [stage, fail]);

  // Onfido's result reaches the backend by webhook: read the player's status until it's verified
  useEffect(() => {
    if (stage !== 'checking') return undefined;
    let live = true;
    const deadline = Date.now() + CHECK_TIMEOUT_MS;
    let timer;
    const poll = async () => {
      const status = await checkAgeVerifyStatus();
      if (!live || status?.verified) return;
      if (Date.now() >= deadline) { fail('unconfirmed'); return; }
      timer = setTimeout(poll, POLL_INTERVAL_MS);
    };
    timer = setTimeout(poll, POLL_INTERVAL_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [stage, checkAgeVerifyStatus, fail]);

  if (stage === 'capture') {
    return (
      <div className="h-dvh bg-cin-espresso flex flex-col">
        <div className="relative flex-1">
          <Loader2 aria-hidden className="absolute inset-0 m-auto w-10 h-10 text-cin-gold animate-spin" />
          <div ref={container} data-testid="id-check" className="relative h-full" />
        </div>
        {/* A way out while the SDK loads, or if it never does */}
        <button className="cin-btn-ghost w-full py-3" onClick={() => setStage('ask')}>{t('common.cancel')}</button>
      </div>
    );
  }

  const busy = stage === 'starting' || stage === 'sending' || stage === 'checking';
  const failed = stage === 'failed' && FAILURES[failure];

  return (
    <div className="min-h-dvh bg-cin-espresso px-5 pt-5 pb-10 flex flex-col animate-fade-in">
      <ScreenHeader title={t(stage === 'consent' ? 'ageVerify.idConsentTitle' : 'ageVerify.title')} />
      <div className="flex-1 flex flex-col items-center justify-center gap-5 mt-4">
        {stage !== 'consent' && (
          <div className={`w-28 h-28 rounded-full flex items-center justify-center ${failed ? 'bg-cin-red/15' : 'bg-cin-gold-dim'}`}>
            {busy ? <Loader2 className="w-12 h-12 text-cin-gold animate-spin" /> : <span className="text-5xl">🪪</span>}
          </div>
        )}

        {stage === 'ask' && (
          <div className="text-center">
            <p className="text-sm text-cin-cream font-display font-bold">{t('ageVerify.proofTitle')}</p>
            <p className="text-sm text-cin-text font-body mt-2 leading-relaxed">{t('ageVerify.proofBody')}</p>
          </div>
        )}

        {stage === 'consent' && (
          <div className="w-full space-y-3 text-sm text-cin-text font-body leading-relaxed">
            <p>{t('ageVerify.idConsentWho')}</p>
            <p>{t('ageVerify.idConsentKeep')}</p>
            <label className="flex gap-3 items-start rounded-xl border border-cin-gold/30 p-3 text-cin-cream">
              <input type="checkbox" className="mt-1 accent-cin-gold" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>{t('ageVerify.idConsentAgree')}</span>
            </label>
          </div>
        )}

        {stage === 'starting' && <p className="text-sm text-cin-gold font-body">{t('ageVerify.idStarting')}</p>}

        {(stage === 'sending' || stage === 'checking') && (
          <div className="text-center" role="status">
            <p className="text-sm text-cin-cream font-display font-bold">{t('ageVerify.idCheckingTitle')}</p>
            <p className="text-sm text-cin-text font-body mt-2 leading-relaxed">{t('ageVerify.idCheckingBody')}</p>
          </div>
        )}

        {failed && (
          <div className="text-center" role="alert">
            <p className="text-sm text-cin-red font-display font-bold">{t(failure === 'unconfirmed' ? 'ageVerify.idUnconfirmedTitle' : 'ageVerify.idFailedTitle')}</p>
            <p className="text-sm text-cin-text font-body mt-2 leading-relaxed">{t(failed.message)}</p>
          </div>
        )}
      </div>

      <div className="mt-6 space-y-3">
        {stage === 'ask' && (
          <>
            <Button onClick={() => { setAgreed(false); setStage('consent'); }}>{t('ageVerify.checkMyId')}</Button>
            <ContactUs label={t('ageVerify.orContactUs')} />
          </>
        )}
        {stage === 'consent' && (
          <>
            <Button disabled={!agreed} onClick={start}>{t('ageVerify.agreeAndStart')}</Button>
            <button className="cin-btn-ghost w-full" onClick={() => setStage('ask')}>{t('ageVerify.notNow')}</button>
          </>
        )}
        {failed && (
          <>
            {failed.retry
              ? <Button onClick={() => setStage('ask')}>{t('common.retry')}</Button>
              : <Button onClick={() => setStage('checking')}>{t('ageVerify.checkAgain')}</Button>}
            <ContactUs label={t('ageVerify.contactUs')} />
          </>
        )}
      </div>
    </div>
  );
}
