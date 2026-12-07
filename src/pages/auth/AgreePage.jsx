/**
 * The agreement step of sign-up (frontend #73): after the sign-up form, and after a first Apple or
 * Google sign-in (backend#46, #55). The account is created only once the player agrees, with the
 * consents they gave.
 *
 * The sign-up waiting here is authStore's pendingSignUp. Without one (the page reloaded, which
 * forgets it on purpose: it can hold a password) the player starts again at the sign-up form.
 */

import { useRef } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import AgreementStep from '../../components/consent/AgreementStep';
import useAuthStore from '../../context/authStore';
import useToast from '../../hooks/useToast';

/** Whether a failed sign-up failed on its way to the server, or there, rather than on what was sent. */
const notTheForm = ({ status }) => !status || status >= 500;

export default function AgreePage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const toast = useToast();
  const pending = useAuthStore((s) => s.pendingSignUp);
  const isSubmitting = useAuthStore((s) => s.isSubmitting);
  // Set while the account is being made: making it forgets the pending sign-up, and the page then
  // goes on to the age check rather than back to the form
  const finishing = useRef(false);

  if (!pending) return finishing.current ? null : <Navigate to="/auth/signup" replace />;

  const backToForm = (error) => {
    useAuthStore.getState().backToSignUpForm(error);
    navigate('/auth/signup', { replace: true });
  };

  const onAgree = async (consents) => {
    const { register, completeSocialSignUp } = useAuthStore.getState();
    finishing.current = true;
    const result = pending.kind === 'email'
      ? await register({ ...pending.form, consents })
      : await completeSocialSignUp({ signupToken: pending.signupToken, consents });
    if (result.success) {
      navigate('/auth/age-verify', { replace: true });
      return {};
    }
    finishing.current = false;
    if (result.stale) return { stale: true };
    if (notTheForm(result)) {
      toast.error(result.error || t('consent.saveFailed'));
    } else if (pending.kind === 'email') {
      // Something on the form to fix (an email that already has an account, say): back to it, which
      // shows why and keeps what the player typed
      backToForm(result.error);
    } else {
      // An Apple or Google sign-up whose token has run out (10 minutes) or been used: sign in again
      toast.error(result.status === 401 ? t('consent.signUpExpired') : result.error);
      backToForm();
    }
    return {};
  };

  return (
    <AgreementStep
      withMarketing
      submitLabel={t('consent.agreeAndCreate')}
      busy={isSubmitting}
      onAgree={onAgree}
      onBack={() => (pending.kind === 'email' ? navigate('/auth/signup') : backToForm())}
    />
  );
}
