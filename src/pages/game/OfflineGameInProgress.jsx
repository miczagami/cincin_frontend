/**
 * The offer to carry on the offline game the signed-in player left in progress on this device (#74):
 * the app was reloaded or closed mid-game. Each host is offered only their own: on a shared device,
 * another player's game waits for them. Shows nothing while there is none.
 *
 * Discarded (once the host confirms), the game is forgotten: it never syncs.
 *
 * onResume(game) carries on the game as it was offered; onGone(), if given, is called once the host,
 * resuming it, is told it is no longer there (ended or discarded in another tab) and it is no longer
 * offered.
 */

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card } from '../../components/ui';
import FocusTrap from '../../components/ui/FocusTrap';
import useToast from '../../hooks/useToast';
import { getGameInProgress, discardGameInProgress } from '../../utils/offlineGame';

export default function OfflineGameInProgress({
  hostId, onResume, onGone, className = '',
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const [kept, setKept] = useState(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEffect(() => {
    let live = true;
    getGameInProgress(hostId)
      .then((game) => { if (live) setKept(game); })
      .catch(() => { /* not read: nothing is offered, and the game stays kept for next time */ });
    return () => { live = false; };
  }, [hostId]);

  // Stable, so the dialog's focus trap isn't set up afresh on each render
  const closeDiscard = useCallback(() => setConfirmDiscard(false), []);

  const discard = () => {
    setConfirmDiscard(false);
    discardGameInProgress(hostId)
      .then(() => setKept(null))
      .catch(() => toast.error(t('offlineGame.discardFailed'))); // not forgotten: it is still offered
  };

  // Resumed only as it was offered: another tab may since have carried it on, or ended it and kept it
  // to sync, and resumed as it was it would be played, and synced, twice. Offered then as it now is,
  // or, gone (ended or discarded there), no longer offered (and onGone called).
  const resume = () => {
    getGameInProgress(hostId).then((current) => {
      if (current?.keptAt === kept.keptAt) {
        onResume(current);
        return;
      }
      setKept(current);
      if (current) {
        toast.error(t('offlineGame.resumeChanged'));
        return;
      }
      toast.info(t('offlineGame.gone'));
      onGone?.();
    }, () => toast.error(t('offlineGame.readFailed')));
  };

  if (!kept) return null;

  return (
    <section aria-labelledby="offline-game-in-progress" className={className}>
      <Card className="border-cin-gold/30">
        <h2 id="offline-game-in-progress" className="text-base font-display font-bold text-cin-cream">{t('offlineGame.inProgress')}</h2>
        <p className="text-xs text-cin-muted font-body mt-1 mb-3">{t('offlineGame.inProgressAt', { bottle: kept.bottleName, round: kept.game.round })}</p>
        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" onClick={() => setConfirmDiscard(true)}>{t('offlineGame.discard')}</Button>
          <Button variant="primary" className="flex-1" onClick={resume}>{t('offlineGame.resume')}</Button>
        </div>
      </Card>

      {confirmDiscard && (
        <FocusTrap active onEscape={closeDiscard}>
          <div className="fixed inset-0 bg-cin-espresso/80 flex items-center justify-center z-50 px-5" role="dialog" aria-modal="true" aria-labelledby="offline-discard-title">
            <Card className="w-full max-w-sm">
              <h3 id="offline-discard-title" className="text-cin-cream font-semibold text-lg mb-2">{t('offlineGame.discardTitle')}</h3>
              <p className="text-cin-muted text-sm mb-4">{t('offlineGame.discardBody')}</p>
              <div className="flex gap-3">
                <Button variant="outline" className="flex-1" onClick={closeDiscard}>{t('common.cancel')}</Button>
                <Button variant="primary" className="flex-1 !bg-cin-red" onClick={discard}>{t('offlineGame.discard')}</Button>
              </div>
            </Card>
          </div>
        </FocusTrap>
      )}
    </section>
  );
}
