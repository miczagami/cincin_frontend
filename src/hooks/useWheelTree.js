/**
 * The flavour wheel's tree for `drink` (and `mode`, if the game has one), Priority 14.
 *
 * The copy kept on the device (offlineGame.js cacheWheel) is shown at once, so the wheel works with
 * no connection; the API's is fetched after it and kept for next time. Resolves to
 * { tree, status }: status 'loading', 'ready', or 'unavailable' (neither could be had).
 */
import { useEffect, useState } from 'react';
import { taxonomy } from '../services/api';
import { cacheWheel, getCachedWheel } from '../utils/offlineGame';

/** Fetch the wheel for `drink` from the API and keep it on the device. Resolves to the tree. */
export async function fetchAndCacheWheel(drink, mode = null) {
  const tree = await taxonomy.wheel({ drink, mode });
  await cacheWheel(drink, mode, tree).catch(() => { /* not kept: the API is asked again next time */ });
  return tree;
}

export default function useWheelTree(drink, mode = null, { enabled = true } = {}) {
  const [state, setState] = useState({ tree: null, status: 'loading' });

  useEffect(() => {
    if (!enabled || !drink) return undefined;
    let live = true;
    let shown = false;
    setState({ tree: null, status: 'loading' });

    getCachedWheel(drink, mode)
      .then((tree) => {
        if (live && tree && !shown) { shown = true; setState({ tree, status: 'ready' }); }
      })
      .catch(() => { /* no device copy */ });

    fetchAndCacheWheel(drink, mode)
      .then((tree) => {
        if (!live) return;
        shown = true;
        setState({ tree, status: 'ready' });
      })
      .catch(async () => {
        if (!live || shown) return;
        // The device's copy may still be on its way: settle on it, or on none
        const tree = await getCachedWheel(drink, mode).catch(() => null);
        if (live) setState(tree ? { tree, status: 'ready' } : { tree: null, status: 'unavailable' });
      });

    return () => { live = false; };
  }, [drink, mode, enabled]);

  return state;
}
