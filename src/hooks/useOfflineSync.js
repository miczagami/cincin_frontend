/**
 * useOfflineSync — Priority 5 Update
 * Spec ref: Section 9.2 (auto-sync on reconnect)
 *
 * Priority 5 changes:
 * - Added idempotency check: deduplicates by localId before syncing.
 *   Prevents double-sync in multi-tab or rapid-reconnect scenarios.
 * - Uses a Set to track in-flight syncs within the current session.
 * - Backend already has localId on the offline sync queue; this adds
 *   the client-side guard so duplicate requests aren't even sent.
 * - Added toast notifications for sync status.
 * - Uses offlineGame.js imports directly (was using offlineCache alias).
 */

import { useEffect, useCallback, useState, useRef } from 'react';
import {
  getPendingGames,
  markGameSynced,
  markGameRefused,
  clearSyncedGames,
  onOfflineGameSaved,
} from '../utils/offlineGame';
import { syncOfflineGames, gamesToSync, syncStatusAfter } from '../utils/offlineSync';
import { gameTypeOf } from '../utils/soloGame';
import { offlineSync } from '../services/api';
import { track } from '../services/analytics';
import useAuthStore from '../context/authStore';

/** Syncs the games played offline on this device that `hostId`, the signed-in player, hosted. */
export default function useOfflineSync({ hostId } = {}) {
  const [syncStatus, setSyncStatus] = useState('idle'); // 'idle' | 'syncing' | 'success' | 'error'
  const [pendingCount, setPendingCount] = useState(0);
  const [lastSyncResult, setLastSyncResult] = useState(null);

  // Track in-flight localIds to prevent duplicate sync attempts
  // across re-renders and multi-tab race conditions.
  const inFlightRef = useRef(new Set());

  const checkPending = useCallback(async () => {
    try {
      const queued = await getPendingGames();
      setPendingCount(queued.length);
      return queued;
    } catch {
      setPendingCount(0);
      return [];
    }
  }, []);

  const syncAll = useCallback(async () => {
    let queued;
    try {
      queued = await getPendingGames();
    } catch {
      return;
    }

    if (queued.length === 0) return;

    // ── Idempotency guard ──
    // Skip games already being synced (multi-tab or rapid trigger), and any already marked synced
    // (belt + suspenders with getPendingGames filter), and another player's: nothing to show when
    // that leaves none
    const toSync = gamesToSync(queued, inFlightRef.current, hostId);
    if (toSync.length === 0) return;

    setSyncStatus('syncing');
    toSync.forEach((game) => inFlightRef.current.add(game.localId));

    // A game that failed to sync stays queued and is tried again next time, unless the server
    // refused it as one it can never take (offlineSync.js)
    let counts;
    try {
      counts = await syncOfflineGames(toSync, {
        // Include localId so the backend can deduplicate on its end too
        send: async (game) => {
          await offlineSync.sync({ ...game, localId: game.localId });
          // Counted now rather than as it ended, when there was no connection to tell analytics over
          track('game_played', { game_type: gameTypeOf('PASS_THE_PHONE', 1 + (game.guestPlayerNames?.length ?? 0)) });
        },
        markSynced: markGameSynced,
        markRefused: markGameRefused,
        // Who is signed in as each game is sent: a sync under way when the host signs out stops
        signedInId: () => useAuthStore.getState().user?.id,
      });
    } finally {
      toSync.forEach((game) => inFlightRef.current.delete(game.localId));
    }

    // Clean up successfully synced entries from IndexedDB
    try {
      await clearSyncedGames();
    } catch {
      // Non-critical — will be cleaned next cycle
    }

    const result = { ...counts, total: queued.length };

    setLastSyncResult(result);
    setSyncStatus(syncStatusAfter(counts));
    await checkPending();

    // Reset status after a delay
    setTimeout(() => setSyncStatus('idle'), 5000);

    return result;
  }, [checkPending, hostId]);

  // Auto-sync on reconnect
  useEffect(() => {
    const handleOnline = () => {
      // Small delay to let the network stabilise
      setTimeout(() => syncAll(), 1500);
    };

    window.addEventListener('online', handleOnline);

    // Initial check — if we're online and have pending games, sync them
    if (navigator.onLine) {
      checkPending().then((queued) => {
        if (queued && queued.length > 0) syncAll();
      });
    } else {
      checkPending();
    }

    return () => window.removeEventListener('online', handleOnline);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A game saved while the device is online (it came back online during the game, or the server
  // couldn't be reached though the device was online) has no coming back online to sync it. Saved
  // offline, the sync gets no answer and the game waits, as any game that failed, for the next.
  // A game saved with no connection waits for the 'online' event above; syncing it now as well
  // would send it twice once the connection is back
  useEffect(() => onOfflineGameSaved(() => { if (navigator.onLine) syncAll(); }), [syncAll]);

  return {
    syncStatus,
    pendingCount,
    lastSyncResult,
    syncAll,
    checkPending,
  };
}
