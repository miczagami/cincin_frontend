/**
 * The player's game history (#80), behind Recent Games' "See all": every game Recent Games would
 * list, newest first, a page at a time with "Load more". Each game opens its results.
 */

import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, Card, EmptyState, ScreenHeader, Spinner } from '../../components/ui';
import useGameHistory from '../../hooks/useGameHistory';
import GameHistoryCard from './GameHistoryCard';

export default function GameHistoryPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { games, hasMore, status, loadMore } = useGameHistory();

  // After "Load more", focus moves to the first game it loaded, or, when it found none (the history
  // ended), to the note that the list has ended: the button it was on is gone
  const cards = useRef([]);
  const endNote = useRef(null);
  const [focusFrom, setFocusFrom] = useState(null);

  useEffect(() => {
    if (focusFrom === null) return;
    setFocusFrom(null);
    (cards.current[focusFrom] || endNote.current)?.focus();
  }, [focusFrom]);

  const showMore = async () => {
    const from = games.length;
    if (await loadMore()) setFocusFrom(from);
  };

  const loading = status === 'loading';
  const firstLoad = games.length === 0 && hasMore;

  return (
    <div className="min-h-full bg-cin-espresso pt-5 pb-8">
      <div className="tablet:px-gutter"><ScreenHeader title={t('history.title')} back={t('common.back')} onBack={() => navigate('/')} /></div>

      <div className="px-gutter">
        {firstLoad && loading && (
          <div role="status" aria-label={t('common.loading')} className="flex justify-center py-12"><Spinner /></div>
        )}

        {/* History is Pro-only: the upgrade path the app's other Pro features offer (Palate Profile) */}
        {status === 'requiresPro' && (
          <Card className="mt-2 p-4">
            <h2 className="text-base font-display font-bold text-cin-cream">{t('history.proTitle')}</h2>
            <p className="text-sm text-cin-text font-body mt-1 mb-4">{t('history.proBody')}</p>
            <Button onClick={() => navigate('/subscription')}>{t('history.upgrade')}</Button>
          </Card>
        )}

        {!hasMore && games.length === 0 && (
          <EmptyState title={t('history.emptyTitle')} subtitle={t('history.emptyBody')} />
        )}

        {games.length > 0 && (
          <ul aria-label={t('history.title')} className="cin-grid-list">
            {games.map((g, i) => (
              <li key={g.gameId}>
                <GameHistoryCard game={g} ref={(el) => { cards.current[i] = el; }} />
              </li>
            ))}
          </ul>
        )}

        {status === 'failed' && (
          <p role="alert" className="text-sm text-cin-red font-body mt-3">{t('history.loadFailed')}</p>
        )}

        {hasMore && !(firstLoad && loading) && status !== 'requiresPro' && (
          <div className="text-center py-4">
            {/* Not disabled while loading: a disabled button would drop the focus it holds */}
            <Button variant="outline" aria-disabled={loading} className="aria-disabled:opacity-40 aria-disabled:cursor-not-allowed" onClick={() => { if (!loading) showMore(); }}>
              {loading ? t('common.loading') : t(firstLoad ? 'common.retry' : 'history.loadMore')}
            </Button>
          </div>
        )}

        {!hasMore && games.length > 0 && (
          <p ref={endNote} tabIndex={-1} className="text-xs text-cin-muted font-body text-center py-4 focus:outline-none">{t('history.end')}</p>
        )}
      </div>
    </div>
  );
}
