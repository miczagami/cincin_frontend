/**
 * Asks a player logging out whether to discard the games played offline that haven't synced (#84):
 * logging out deletes them from the device. Shows nothing without a `prompt` (useSignOut's
 * discardPrompt).
 */

import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card } from '../ui';
import FocusTrap from '../ui/FocusTrap';

export default function LogOutDiscardDialog({ prompt }) {
  const { t } = useTranslation();
  // Stable, so the dialog's focus trap isn't set up afresh on each render
  const answer = prompt?.answer;
  const cancel = useCallback(() => answer?.(false), [answer]);

  if (!prompt) return null;

  return (
    <FocusTrap active onEscape={cancel}>
      <div className="fixed inset-0 bg-cin-espresso/80 flex items-center justify-center z-50 px-5" role="dialog" aria-modal="true" aria-labelledby="log-out-discard-title" aria-describedby="log-out-discard-body">
        <Card className="w-full max-w-sm">
          <h3 id="log-out-discard-title" className="text-cin-cream font-semibold text-lg mb-2">{t('signOut.discardTitle', { count: prompt.count })}</h3>
          <p id="log-out-discard-body" className="text-cin-muted text-sm mb-4">{t('signOut.discardBody', { count: prompt.count })}</p>
          <div className="flex gap-3">
            <Button variant="outline" className="flex-1" onClick={cancel}>{t('common.cancel')}</Button>
            <Button variant="primary" className="flex-1 !bg-cin-red" onClick={() => answer(true)}>{t('signOut.discardConfirm')}</Button>
          </div>
        </Card>
      </div>
    </FocusTrap>
  );
}
