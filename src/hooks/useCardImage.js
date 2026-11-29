/**
 * A share card (#44) drawn ahead of the tap on Share, and the share that sends it.
 *
 * `card` is the card's data (src/utils/shareCards.js), or null while there is none yet. Memoise it:
 * a new card object draws the image again. The image is drawn once per card, in the background,
 * so the Share button has it ready.
 */
import { useState, useEffect, useCallback } from 'react';
import { cardImage } from '../utils/cardCanvas';
import { shareImage } from '../utils/shareImage';

/**
 * @returns {{ ready: boolean, share: (details: { fileName: string, title: string, text: string, link: string }) => Promise<'shared' | 'copied' | 'cancelled'> }}
 *   `ready` once the card can be shared. `share` resolves to 'shared' when it went through the share
 *   sheet (as an image or as a link), 'copied' when it went to the clipboard, or 'cancelled'.
 */
export function useCardImage(card) {
  const [blob, setBlob] = useState(null);

  useEffect(() => {
    setBlob(null);
    if (!card) return undefined;
    let cancelled = false;
    cardImage(card)
      .then((drawn) => { if (!cancelled) setBlob(drawn); })
      .catch((err) => console.error('Share card failed:', err));
    return () => { cancelled = true; };
  }, [card]);

  const share = useCallback(async (details) => {
    const outcome = await shareImage({ blob, ...details });
    return outcome === 'image' || outcome === 'link' ? 'shared' : outcome;
  }, [blob]);

  return { ready: Boolean(blob), share };
}
