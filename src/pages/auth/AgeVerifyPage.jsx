import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ShieldCheck, Loader2 } from 'lucide-react';
import { Button, Card, ScreenHeader } from '../../components/ui';
import useAuthStore from '../../context/authStore';
import { dateOfBirthFrom } from '../../utils/dateOfBirth';

// The player declares their date of birth (backend docs/adr/0001-self-declared-age-gate.md). The
// screen never shows the age a region requires, so it doesn't tell a player which date would pass,
// and a date under it can't be entered again: the player must then prove their age.

const SUPPORT_EMAIL = 'hello@playcincin.com';

function detectRegion() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  if (tz.includes('Australia')) return { code: 'AU', name: 'Australia' };
  if (tz.includes('Auckland')) return { code: 'NZ', name: 'New Zealand' };
  if (tz.includes('London')) return { code: 'GB', name: 'United Kingdom' };
  if (tz.includes('America')) return { code: 'US', name: 'United States' };
  return { code: 'AU', name: 'Australia' };
}

const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat(undefined, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, i, 1))));

const longDate = (iso) =>
  new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${iso}T00:00:00Z`));

export default function AgeVerifyPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { declareAge, checkAgeVerifyStatus, ageVerified } = useAuthStore();
  const [region] = useState(detectRegion);
  // declare → confirm → (submitting) → success | proof; 'loading' while the status is read
  const [step, setStep] = useState('loading');
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState(null);
  const [error, setError] = useState(null);

  // Move on once, however verification finished: a second move would bring a player who
  // already tapped through the next step back to it
  const movedOn = useRef(false);
  const moveOn = useCallback(() => {
    if (movedOn.current) return;
    movedOn.current = true;
    navigate('/auth/notifications', { replace: true });
  }, [navigate]);

  useEffect(() => { if (ageVerified) moveOn(); }, [ageVerified, moveOn]);

  // A player who must prove their age (declared under it, or reported) sees that, not the form
  useEffect(() => {
    let live = true;
    checkAgeVerifyStatus().then((status) => {
      if (live) setStep(status?.proofRequired ? 'proof' : 'declare');
    });
    return () => { live = false; };
  }, [checkAgeVerifyStatus]);

  const handleNext = () => {
    const dob = dateOfBirthFrom({ day, month, year });
    if (!dob) { setError(t('ageVerify.invalidDate')); return; }
    setError(null);
    setDateOfBirth(dob);
    setStep('confirm');
  };

  const handleConfirm = async () => {
    setStep('submitting');
    const result = await declareAge(dateOfBirth, region.code);
    if (!result.success) { setError(result.error || t('common.error')); setStep('confirm'); return; }
    if (result.status === 'proof_required') { setStep('proof'); return; }
    setStep('success');
    setTimeout(moveOn, 1000);
  };

  const field = 'cin-input text-center';

  return (
    <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-10 flex flex-col animate-fade-in">
      <ScreenHeader title={t('ageVerify.title')} subtitle={step === 'proof' ? null : t('ageVerify.subtitle')} />
      <div className="flex-1 flex flex-col items-center justify-center gap-6 mt-6">
        <div className={`w-28 h-28 rounded-full flex items-center justify-center transition-all duration-500 ${
          step === 'success' ? 'bg-cin-green/15' : step === 'proof' ? 'bg-cin-red/15' : 'bg-cin-gold-dim'
        }`}>
          {step === 'loading' || step === 'submitting' ? <Loader2 className="w-12 h-12 text-cin-gold animate-spin" />
            : step === 'success' ? <ShieldCheck className="w-12 h-12 text-cin-green" />
            : <span className="text-5xl">🎂</span>}
        </div>

        {step === 'declare' && (
          <div className="w-full">
            <p className="cin-label text-center">{t('ageVerify.dateOfBirth')}</p>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1.4fr)] gap-2">
              <input className={field} inputMode="numeric" maxLength={2} placeholder={t('ageVerify.day')}
                aria-label={t('ageVerify.day')} value={day} onChange={(e) => setDay(e.target.value.replace(/\D/g, ''))} />
              <select className={field} aria-label={t('ageVerify.month')} value={month} onChange={(e) => setMonth(e.target.value)}>
                <option value="" disabled>{t('ageVerify.month')}</option>
                {MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
              </select>
              <input className={field} inputMode="numeric" maxLength={4} placeholder={t('ageVerify.year')}
                aria-label={t('ageVerify.year')} value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, ''))} />
            </div>
            {error && <p role="alert" className="text-xs text-cin-red mt-2 text-center">{error}</p>}
            <p className="text-xs text-cin-muted font-body mt-3 text-center leading-relaxed">{t('ageVerify.honesty')}</p>
          </div>
        )}

        {(step === 'confirm' || step === 'submitting') && (
          <div className="text-center">
            <p className="text-sm text-cin-text font-body">{t('ageVerify.confirmQuestion')}</p>
            <p className="text-lg text-cin-cream font-display font-bold mt-1">{longDate(dateOfBirth)}</p>
            <p className="text-xs text-cin-muted font-body mt-2 leading-relaxed">{t('ageVerify.confirmNote')}</p>
            {error && <p role="alert" className="text-xs text-cin-red mt-2">{error}</p>}
          </div>
        )}

        {step === 'success' && <p className="text-sm text-cin-green font-display font-bold">{t('ageVerify.verified')}</p>}

        {step === 'proof' && (
          <div className="text-center">
            <p className="text-sm text-cin-cream font-display font-bold">{t('ageVerify.proofTitle')}</p>
            <p className="text-sm text-cin-text font-body mt-2 leading-relaxed">{t('ageVerify.proofBody')}</p>
            <a className="text-sm text-cin-gold underline mt-3 inline-block" href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Proving my age')}`}>
              {SUPPORT_EMAIL}
            </a>
          </div>
        )}

        {step !== 'proof' && (
          <Card className="w-full flex justify-between items-center">
            <span className="text-sm text-cin-text">{t('ageVerify.yourRegion')}</span>
            <span className="text-sm text-cin-cream font-display font-bold">{region.name}</span>
          </Card>
        )}
      </div>
      <div className="mt-6 space-y-2">
        {step === 'declare' && <Button onClick={handleNext} disabled={!day || !month || year.length !== 4}>{t('common.next')}</Button>}
        {(step === 'confirm' || step === 'submitting') && (
          <>
            <Button loading={step === 'submitting'} onClick={handleConfirm}>{t('ageVerify.confirmYes')}</Button>
            <button className="cin-btn-ghost w-full" disabled={step === 'submitting'} onClick={() => { setError(null); setStep('declare'); }}>
              {t('ageVerify.confirmChange')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
