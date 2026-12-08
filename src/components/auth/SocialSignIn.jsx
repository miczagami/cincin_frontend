/**
 * The "Continue with Apple" and "Continue with Google" buttons of the sign-up and login pages,
 * with the "or" before the email form. Each shows only when the build offers that provider
 * (services/socialSignIn.js); with neither, nothing shows.
 *
 * The provider's ID token goes to authStore.socialLogin, and `onResult(result, providerName)` gets
 * what it returns, for the page to go on from: `needsConsent` for a new player (on to the agreement
 * step), `success`, or `error`.
 */

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Divider } from '../ui';
import useAuthStore from '../../context/authStore';
import useToast from '../../hooks/useToast';
import { offeredProviders, prepareApple, renderGoogleButton, signInWithApple } from '../../services/socialSignIn';

export default function SocialSignIn({ onResult }) {
  const { t } = useTranslation();
  const { apple, google } = offeredProviders();
  if (!apple && !google) return null;
  return (
    <>
      {apple && <AppleButton onResult={onResult} />}
      {google && <GoogleButton onResult={onResult} />}
      <Divider text={t('common.or')} />
    </>
  );
}

/** Signs in to the app with the provider's `token`, and hands what comes back to `onResult`. */
function useSignIn(provider, providerName, onResult) {
  const socialLogin = useAuthStore((s) => s.socialLogin);
  // The page's latest handler, for a token that arrives from a callback set up earlier
  const latest = useRef(onResult);
  latest.current = onResult;
  return async (token, displayName) => {
    latest.current(await socialLogin(provider, token, displayName), providerName);
  };
}

function AppleButton({ onResult }) {
  const { t } = useTranslation();
  const toast = useToast();
  const isSubmitting = useAuthStore((s) => s.isSubmitting);
  const signIn = useSignIn('apple', 'Apple', onResult);
  const [state, setState] = useState('loading');

  const prepare = () => {
    setState('loading');
    return prepareApple().then(() => setState('ready'), () => setState('failed'));
  };
  useEffect(() => {
    let cancelled = false;
    prepareApple().then(() => !cancelled && setState('ready'), () => !cancelled && setState('failed'));
    return () => { cancelled = true; };
  }, []);

  const handleClick = async () => {
    if (state === 'failed') {
      toast.error("Apple sign-in couldn't load. Check your connection and try again.");
      prepare();
      return;
    }
    try {
      // Opens Apple's popup straight from the tap
      const answer = await signInWithApple();
      if (answer) await signIn(answer.token, answer.displayName);
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <button onClick={handleClick} disabled={state === 'loading' || isSubmitting} className="cin-btn-outline">
      <AppleLogo /> {t('auth.continueApple')}
    </button>
  );
}

function GoogleButton({ onResult }) {
  const { t } = useTranslation();
  const toast = useToast();
  const signIn = useSignIn('google', 'Google', onResult);
  const slot = useRef(null);
  const [state, setState] = useState('loading');
  // A new attempt at drawing Google's button, after its script couldn't load
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let stop;
    renderGoogleButton(slot.current, { width: slot.current.offsetWidth || 320, onCredential: (token) => signIn(token) })
      .then((stopCallback) => {
        if (cancelled) return stopCallback();
        stop = stopCallback;
        setState('ready');
      }, () => !cancelled && setState('failed'));
    return () => { cancelled = true; stop?.(); };
    // signIn reads the page's latest handler itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  return (
    <>
      {/* Google's own button is drawn in here; it keeps its height while loading */}
      <div ref={slot} className={state === 'failed' ? 'hidden' : 'flex justify-center min-h-[44px]'} />
      {state === 'failed' && (
        <button
          onClick={() => {
            toast.error("Google sign-in couldn't load. Check your connection and try again.");
            setState('loading');
            setAttempt((n) => n + 1);
          }}
          className="cin-btn-outline"
        >
          {t('auth.continueGoogle')}
        </button>
      )}
    </>
  );
}

/** The Apple logo, as Apple's guidelines ask of a "Continue with Apple" button. */
function AppleLogo() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor" aria-hidden="true">
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}
