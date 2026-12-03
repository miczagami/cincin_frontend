/**
 * The offer to carry on the offline game the signed-in player left in progress on this device (#74):
 * the app was reloaded or closed mid-game. Each host is offered only their own: on a shared device,
 * another player's game waits for them. Shows nothing while there is none.
 */

import { useEffect, useState } from 'react';
import { Button, Card } from '../../components/ui';
import { getGameInProgress } from '../../utils/offlineGame';

export default function OfflineGameInProgress({ hostId, onResume, className = '' }) {
  const [kept, setKept] = useState(null);

  useEffect(() => {
    if (!hostId) return undefined;
    let live = true;
    getGameInProgress(hostId)
      .then((game) => { if (live) setKept(game); })
      .catch(() => { /* not read: nothing is offered, and the game stays kept for next time */ });
    return () => { live = false; };
  }, [hostId]);

  if (!kept) return null;

  return (
    <section aria-labelledby="offline-game-in-progress" className={className}>
      <Card className="border-cin-gold/30">
        <h2 id="offline-game-in-progress" className="text-base font-display font-bold text-cin-cream">Offline game in progress</h2>
        <p className="text-xs text-cin-muted font-body mt-1 mb-3">{kept.bottleName} · Round {kept.game.round}</p>
        <Button variant="primary" className="w-full" onClick={() => onResume(kept)}>Resume</Button>
      </Card>
    </section>
  );
}
