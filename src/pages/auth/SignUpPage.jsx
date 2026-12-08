/**
 * SignUpPage — Priority 4 (Updated)
 * Spec ref: Section 7.1
 *
 * The form, then the agreement step (AgreePage), which creates the account once the player agrees
 * (frontend #73). Apple and Google sign-up go through the same step. What the server turns down
 * there (an email that already has an account, say) comes back here, shown inline, with the form
 * kept; network and server errors show as a toast.
 */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Apple, Chrome } from 'lucide-react';
import { Button, Input, ScreenHeader, Divider } from '../../components/ui';
import useAuthStore from '../../context/authStore';
import useToast from '../../hooks/useToast';
import Logo from '../../components/brand/Logo';

export default function SignUpPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { startSignUp, socialLogin } = useAuthStore();
  const toast = useToast();

  // Back from the agreement step: the form as the player left it, with what the server said was wrong
  const [form, setForm] = useState(() => {
    const { pendingSignUp } = useAuthStore.getState();
    return pendingSignUp?.kind === 'email' ? pendingSignUp.form : { displayName: '', email: '', password: '' };
  });
  const [errors, setErrors] = useState(() => {
    const { pendingSignUp } = useAuthStore.getState();
    return pendingSignUp?.error ? { general: pendingSignUp.error } : {};
  });

  const validate = () => {
    const e = {};
    if (!form.displayName.trim()) e.displayName = 'Required';
    if (!form.email.includes('@')) e.email = 'Enter a valid email';
    if (form.password.length < 8) e.password = 'At least 8 characters';
    else if (!/\d/.test(form.password) || !/[a-zA-Z]/.test(form.password)) {
      e.password = 'Must include a letter and a number';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  // On to the agreement step, which creates the account once the player agrees (frontend #73)
  const handleSubmit = () => {
    if (!validate()) return;
    startSignUp(form);
    navigate('/auth/agree');
  };

  const handleSocial = async (provider) => {
    const result = await socialLogin(provider, 'PLACEHOLDER_TOKEN');
    if (result.needsConsent) {
      navigate('/auth/agree');
    } else if (result.success) {
      navigate('/auth/age-verify');
    } else {
      toast.error(result.error || `${provider} sign-up failed. Please try again.`);
    }
  };

  return (
    <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-10 animate-fade-in">
      <div className="px-gutter pt-2 pb-2"><Logo variant="mark" width={64} /></div>
      <ScreenHeader title={t('auth.createAccount')} subtitle={t('auth.subtitle')} />
      <div className="mt-6 space-y-3">
        <button
          onClick={() => handleSocial('apple')}
          className="cin-btn-outline"
        >
          <Apple className="w-5 h-5" /> {t('auth.continueApple')}
        </button>
        <button
          onClick={() => handleSocial('google')}
          className="cin-btn-outline"
        >
          <Chrome className="w-5 h-5" /> {t('auth.continueGoogle')}
        </button>
        <Divider text={t('common.or')} />
        <Input
          label={t('auth.displayName')}
          placeholder="Your name"
          value={form.displayName}
          onChange={(e) => setForm({ ...form, displayName: e.target.value })}
          error={errors.displayName}
        />
        <Input
          label={t('auth.email')}
          type="email"
          placeholder="you@example.com"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          error={errors.email}
        />
        <Input
          label={t('auth.password')}
          type="password"
          placeholder="••••••••"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          error={errors.password}
        />
        {errors.general && <p className="text-xs text-cin-red text-center">{errors.general}</p>}
        <div className="pt-2">
          <Button onClick={handleSubmit}>{t('consent.continue')}</Button>
        </div>
        <p className="text-[11px] text-cin-muted text-center leading-relaxed mt-2">{t('consent.nextStep')}</p>
        <button onClick={() => navigate('/auth/login')} className="cin-btn-ghost w-full mt-2">
          {t('auth.alreadyHaveAccount')}
        </button>
      </div>
    </div>
  );
}
