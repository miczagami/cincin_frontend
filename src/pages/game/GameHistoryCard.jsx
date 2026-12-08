import { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Card, Pill } from '../../components/ui';
import { isExpired } from '../../utils/gameStatus';
import { isSoloInHistory } from '../../utils/soloGame';

/**
 * One finished game of the player's history, as GET /games/history sends it: its bottle, the day it
 * was played (marked Solo for a game played alone, #97) and the player's score, or marked as
 * expired. It opens the game's results. Home's Recent Games and the game history page list the same
 * card. The ref is the card's link, which a list can move focus to.
 */
const GameHistoryCard = forwardRef(function GameHistoryCard({ game }, ref) {
  const { t } = useTranslation();
  return (
    <Link ref={ref} to={`/game/results/${game.gameId}`} className="block h-full">
      <Card interactive className="h-full flex justify-between items-center gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-cin-cream font-body cin-wrap">{game.bottle?.name}</div>
          <div className="text-xs text-cin-muted font-body mt-0.5">
            {new Date(game.playedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
            {isSoloInHistory(game) && <> · {t('home.solo')}</>}
          </div>
        </div>
        {/* An expired game ended without results, so it has no score to show */}
        {isExpired(game.status)
          ? <Pill color="muted">{t('home.expired')}</Pill>
          : <div className={`shrink-0 text-base font-display font-extrabold ${game.yourScore > 0 ? 'text-cin-green' : 'text-cin-red'}`}>{game.yourScore > 0 ? `+${game.yourScore}` : game.yourScore}</div>}
      </Card>
    </Link>
  );
});

export default GameHistoryCard;
