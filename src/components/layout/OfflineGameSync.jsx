/**
 * Syncs the games played offline on this device (#68) while a player is signed in: when the app opens
 * online, and when the device comes back online. Rendered once, above every route, since offline
 * games are played on game setup, outside AppShell. A sync's games are the signed-in player's, so it
 * starts afresh for each player.
 */

import { useEffect } from 'react';
import useAuthStore from '../../context/authStore';
import useOfflineSync from '../../hooks/useOfflineSync';
import useToast from '../../hooks/useToast';
import { syncNotice } from '../../utils/offlineSync';

export default function OfflineGameSync() {
  const hostId = useAuthStore((s) => s.user?.id);
  return hostId ? <SyncPlayersGames key={hostId} hostId={hostId} /> : null;
}

function SyncPlayersGames({ hostId }) {
  const { lastSyncResult } = useOfflineSync({ hostId });
  const toast = useToast();

  useEffect(() => {
    const notice = lastSyncResult && syncNotice(lastSyncResult);
    if (notice) toast[notice.type](notice.message);
  }, [lastSyncResult]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}
