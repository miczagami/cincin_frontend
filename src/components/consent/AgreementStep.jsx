/**
 * The agreement step, "Two quick things" (frontend #73, decision 1 B in #28): a three-line summary
 * of the Terms of Use and of the Privacy Policy, each with a link to read it in full and its own
 * tick. Nothing goes on until both are ticked.
 *
 * Every sign-up passes through it (email, Apple and Google), with an unticked marketing-email box
 * (`withMarketing`). A signed-in player sees it again, without that box, when a document changes
 * (ConsentGate).
 *
 * It reads the documents' current versions from the API, and gives `onAgree` the consents to them.
 * `onAgree` resolves to `{ stale: true }` when a version changed meanwhile: the step reads them again
 * and asks the player to agree afresh.
 */

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, ScreenHeader } from '../ui';
import { consents as consentsApi } from '../../services/api';
import { agreementConsents, DOCUMENT_URLS } from '../../utils/consents';

function Summary({ title, points, url, children }) {
  const { t } = useTranslation();
  return (
    <Card className="space-y-2">
      <h2 className="text-sm text-cin-cream font-body font-semibold">{title}</h2>
      <ul className="list-disc pl-5 space-y-1 text-xs text-cin-text font-body">
        {points.map((point) => <li key={point}>{point}</li>)}
      </ul>
      <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-[44px] text-xs text-cin-gold font-body font-semibold">
        {t('consent.readInFull', { document: title })} ›
      </a>
      {children}
    </Card>
  );
}

function Tick({ checked, onChange, children }) {
  return (
    // The whole row is the hit area, not only the box
    <label className="flex items-start gap-3 py-2.5 min-h-[44px] cursor-pointer">
      <input
        type="checkbox"
        className="mt-0.5 w-5 h-5 shrink-0 accent-cin-gold"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="text-sm text-cin-cream font-body cin-wrap">{children}</span>
    </label>
  );
}

export default function AgreementStep({ updated = false, withMarketing = false, submitLabel, busy = false, onAgree, onBack, footer }) {
  const { t } = useTranslation();
  const [versions, setVersions] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [marketingEmail, setMarketingEmail] = useState(false);
  const [stale, setStale] = useState(false);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      setVersions((await consentsApi.current()).versions);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const agree = async () => {
    const result = await onAgree(agreementConsents(versions, withMarketing ? { marketingEmail } : {}));
    if (result?.stale) {
      // Agreed to a version that has since changed: read the current ones, and agree to those
      setTerms(false);
      setPrivacy(false);
      setStale(true);
      setVersions(null);
      await load();
    }
  };

  const ready = terms && privacy && versions;

  return (
    <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-10 flex flex-col animate-fade-in">
      <ScreenHeader
        title={updated ? t('consent.updatedTitle') : t('consent.title')}
        subtitle={updated ? t('consent.updatedSubtitle') : t('consent.subtitle')}
        back={onBack ? t('common.back') : undefined}
        onBack={onBack}
      />
      <div className="mt-4 space-y-3">
        {stale && <p role="alert" className="text-xs text-cin-gold font-body">{t('consent.stale')}</p>}
        <Summary
          title={t('consent.termsTitle')}
          points={[t('consent.termsPoint1'), t('consent.termsPoint2'), t('consent.termsPoint3')]}
          url={DOCUMENT_URLS.terms}
        >
          <Tick checked={terms} onChange={setTerms}>{t('consent.agreeTerms')}</Tick>
        </Summary>
        <Summary
          title={t('consent.privacyTitle')}
          points={[t('consent.privacyPoint1'), t('consent.privacyPoint2'), t('consent.privacyPoint3')]}
          url={DOCUMENT_URLS.privacy_policy}
        >
          <Tick checked={privacy} onChange={setPrivacy}>{t('consent.readPrivacy')}</Tick>
        </Summary>
        {withMarketing && (
          <Card>
            <Tick checked={marketingEmail} onChange={setMarketingEmail}>
              {t('consent.marketingEmail')}{' '}
              <span className="text-xs text-cin-muted">{t('consent.marketingOptional')}</span>
            </Tick>
          </Card>
        )}
        {loadFailed && (
          <div role="alert" className="text-center space-y-2">
            <p className="text-xs text-cin-red font-body">{t('consent.loadFailed')}</p>
            <button type="button" onClick={load} className="cin-btn-ghost w-full">{t('common.retry')}</button>
          </div>
        )}
      </div>
      <div className="mt-6 space-y-2">
        {!(terms && privacy) && <p className="text-xs text-cin-muted text-center font-body">{t('consent.tickBoth')}</p>}
        <Button loading={busy} disabled={!ready} onClick={agree}>{submitLabel}</Button>
        {footer}
      </div>
    </div>
  );
}
