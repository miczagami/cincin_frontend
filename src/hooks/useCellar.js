/**
 * The player's Cellar (frontend#115): GET /cellar as the page mounts, and their rating and note
 * saved as they change them.
 *
 *   const { bottles, total, status, reload, save, buy } = useCellar();
 *
 * `status` is 'loading', 'ready' or 'failed'. `save(bottleId, { rating?, notes? })` shows the change
 * at once and resolves to whether the server kept it; if it didn't, the bottle goes back to what the
 * server last had and a toast says so. `buy(bottle)` opens its featured seller and records the click.
 *
 * The state lives with the page, not in a store, so a player's notes don't outlast them on the
 * device: the next player to sign in loads their own.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { cellar as cellarApi, commerce } from '../services/api';
import { withEntry } from '../utils/cellar';
import useToast from './useToast';

const entryOf = (bottle) => ({ rating: bottle.rating, notes: bottle.notes });

export default function useCellar() {
  const [bottles, setBottles] = useState([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState('loading');
  const toast = useToast();
  const live = useRef(true);
  // Per bottle: what the server last had, and the latest save, so only the latest one's answer counts
  const confirmed = useRef(new Map());
  const latestSave = useRef(new Map());

  const reload = useCallback(async () => {
    setStatus('loading');
    try {
      const data = await cellarApi.list();
      if (!live.current) return;
      confirmed.current = new Map(data.bottles.map((b) => [b.bottleId, entryOf(b)]));
      setBottles(data.bottles);
      setTotal(data.total);
      setStatus('ready');
    } catch {
      if (live.current) setStatus('failed');
    }
  }, []);

  useEffect(() => {
    live.current = true;
    reload();
    return () => { live.current = false; };
  }, [reload]);

  const save = useCallback(async (bottleId, changes) => {
    const id = (latestSave.current.get(bottleId) ?? 0) + 1;
    latestSave.current.set(bottleId, id);
    setBottles((current) => withEntry(current, bottleId, changes));
    try {
      const saved = await cellarApi.save(bottleId, changes);
      confirmed.current.set(bottleId, entryOf(saved));
      if (live.current && latestSave.current.get(bottleId) === id) setBottles((current) => withEntry(current, bottleId, entryOf(saved)));
      return true;
    } catch {
      if (live.current && latestSave.current.get(bottleId) === id) {
        setBottles((current) => withEntry(current, bottleId, confirmed.current.get(bottleId) ?? {}));
        toast.error("Couldn't save that. Check your connection and try again.");
      }
      return false;
    }
  }, [toast]);

  const buy = useCallback((bottle) => {
    const link = bottle.featuredLink;
    if (!link) return;
    // Opened first, in the tap itself, so the browser doesn't block it as a popup
    window.open(link.url, '_blank', 'noopener,noreferrer');
    // The click is the retailer's bill; a failure to record it doesn't stop the player
    commerce.trackClick({ affiliateLinkId: link.id, source: 'cellar' }).catch(() => {});
  }, []);

  return { bottles, total, status, reload, save, buy };
}
