/**
 * The notifications step of onboarding (frontend #73, decisions 3 A and 4 A in #28): two groups of
 * switches, "Games and clubs" and "Offers and news". Marketing push and marketing email are separate
 * switches, both off unless the player turns them on; the email switch starts as the player left
 * the box on the agreement step. Account, security, age-check and billing messages are always sent.
 *
 * Next saves only the switches the player changed. If any switch sent by push is on, it first asks
 * for the phone's permission to send notifications: never before, so the prompt comes with a reason.
 */

import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, Card, Toggle, ScreenHeader } from '../../components/ui';
import { takeReturnPath } from '../../services/returnPath';
import { users } from '../../services/api';
import { requestPushPermission } from '../../services/pushService';
import { changedPrefs, wantsPush } from '../../utils/consents';
import useToast from '../../hooks/useToast';

const GAMES_AND_CLUBS = [
  { key: 'notifGameInvites', label: 'gameInvites' },
  { key: 'notifCellarClubActivity', label: 'clubActivity' },
  { key: 'notifSeasonReminders', label: 'seasonReminders' },
  { key: 'notifPalateUpdates', label: 'palateUpdates' },
  { key: 'notifWeeklyDigests', label: 'weeklyDigests' },
];
const OFFERS_AND_NEWS = [
  { key: 'notifMarketingPush', label: 'marketingPush' },
  { key: 'notifMarketingEmail', label: 'marketingEmail' },
];
const SWITCHES = [...GAMES_AND_CLUBS, ...OFFERS_AND_NEWS];

// As the API sets them on a new account, until the player's own are read
const DEFAULTS = {
  notifGameInvites: true, notifCellarClubActivity: true, notifSeasonReminders: true,
  notifPalateUpdates: false, notifWeeklyDigests: false, notifMarketingPush: false, notifMarketingEmail: false,
};

function Switch({ item, on, onChange }) {
  const { t } = useTranslation();
  const label = t(`notifications.${item.label}`);
  return (
    <Card className="flex justify-between items-center">
      <div className="flex-1 mr-4">
        <div className="text-sm text-cin-cream font-body font-semibold">{label}</div>
        <div className="text-xs text-cin-muted font-body mt-0.5">{t(`notifications.${item.label}Desc`)}</div>
      </div>
      <Toggle label={label} checked={on} onChange={onChange} />
    </Card>
  );
}

export default function NotificationsOnboardPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const toast = useToast();
  // The last step of sign-up: on to where the player was heading (e.g. a join link), else Home
  const finish = () => navigate(takeReturnPath(), { replace: true });
  // The switches as the API has them, which Next compares the player's choices with
  const saved = useRef(DEFAULTS);
  const [prefs, setPrefs] = useState(DEFAULTS);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    users.profile().then((profile) => {
      if (!live) return;
      const read = Object.fromEntries(SWITCHES.map(({ key }) => [key, profile[key] ?? DEFAULTS[key]]));
      saved.current = read;
      setPrefs(read);
    }).catch(() => {}); // the defaults stand in
    return () => { live = false; };
  }, []);

  const next = async () => {
    setSaving(true);
    // Asked first, while the tap still counts as the player's: some browsers only prompt then
    if (wantsPush(prefs)) await requestPushPermission();
    const changed = changedPrefs(saved.current, prefs);
    if (Object.keys(changed).length) {
      try {
        await users.notificationPrefs({ ...changed, source: 'onboarding' });
      } catch {
        toast.error(t('notifications.saveFailed'));
      }
    }
    setSaving(false);
    finish();
  };

  const group = (items) => items.map((item) => (
    <Switch key={item.key} item={item} on={prefs[item.key]} onChange={(on) => setPrefs((p) => ({ ...p, [item.key]: on }))} />
  ));

  return (
    <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-10 animate-fade-in">
      <ScreenHeader title={t('notifications.title')} subtitle={t('notifications.subtitle')} />
      <h2 className="text-[11px] font-bold text-cin-muted uppercase tracking-wider mt-5 mb-2">{t('notifications.gamesAndClubs')}</h2>
      <div className="space-y-2.5">{group(GAMES_AND_CLUBS)}</div>
      <h2 className="text-[11px] font-bold text-cin-muted uppercase tracking-wider mt-5 mb-2">
        {t('notifications.offersAndNews')} <span className="normal-case tracking-normal font-normal">{t('notifications.optional')}</span>
      </h2>
      <div className="space-y-2.5">{group(OFFERS_AND_NEWS)}</div>
      <p className="text-xs text-cin-muted font-body mt-3">{t('notifications.alwaysOn')}</p>
      <div className="mt-6">
        <Button loading={saving} onClick={next}>{t('common.next')}</Button>
        <button onClick={finish} className="cin-btn-ghost w-full mt-2">{t('common.skip')}</button>
      </div>
    </div>
  );
}
