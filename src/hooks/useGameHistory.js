/**
 * The player's game history (#80): the games Recent Games lists, loaded a page of
 * GET /games/history at a time (utils/gameHistory). Loads the first page as it mounts.
 *
 *   const { games, hasMore, status, loadMore } = useGameHistory();
 *
 * `status` is 'loading', 'ready', 'failed' (the last load failed: what was listed stays, and
 * loadMore tries again) or 'requiresPro' (history is Pro-only, and the server answered 403).
 * `loadMore()` resolves to whether it loaded.
 *
 * Offline, the service worker answers GET /games/history from its API cache (sw.js), which is the
 * signed-in player's and is emptied when they leave. Nothing else keeps the history on the device.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { games as gamesApi } from '../services/api';
import { NO_HISTORY, loadMoreHistory } from '../utils/gameHistory';

export default function useGameHistory() {
  const [history, setHistory] = useState(NO_HISTORY);
  const [status, setStatus] = useState('loading');
  // What is loaded so far, and whether a load is under way, as of now rather than the last render
  const loaded = useRef(NO_HISTORY);
  const loading = useRef(false);
  const live = useRef(false);

  const loadMore = useCallback(async () => {
    if (loading.current || !loaded.current.hasMore) return false;
    loading.current = true;
    setStatus('loading');
    try {
      const next = await loadMoreHistory(loaded.current, (params) => gamesApi.history(params));
      loaded.current = next;
      if (live.current) {
        setHistory(next);
        setStatus('ready');
      }
      return true;
    } catch (err) {
      if (live.current) setStatus(err.response?.status === 403 ? 'requiresPro' : 'failed');
      return false;
    } finally {
      loading.current = false;
    }
  }, []);

  useEffect(() => {
    live.current = true;
    loadMore();
    return () => { live.current = false; };
  }, [loadMore]);

  return { games: history.games, hasMore: history.hasMore, status, loadMore };
}
