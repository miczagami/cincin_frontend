/**
 * A share card (#44) drawn ahead of the tap on Share, and the share that sends it.
 *
 * `card` is the card's data (src/utils/shareCards.js), or null while there is none yet. Memoise it:
 * a new card object draws the image again. The image is drawn once per card, in the background,
 * so the Share button has it ready. A card the browser can't draw (an old one, or a canvas it
 * won't read back) is reported, and Share sends the text and link without it.
 */
import { useState, useEffect, useCallback } from 'react';
import { cardImage } from '../utils/cardCanvas';
import { shareImage } from '../utils/shareImage';
import { reportError } from '../services/errorReporting';

/**
 * @returns {{ ready: boolean, share: (details: { fileName: string, title: string, text: string, link: string }) => Promise<'shared' | 'copied' | 'cancelled'> }}
 *   `ready` once the card can be shared: drawn, or found not to draw. `share` resolves to 'shared'
 *   when it went through the share sheet (as an image or as a link), 'copied' when it went to the
 *   clipboard, or 'cancelled'.
 */
export function useCardImage(card) {
  // 'drawing' until the card is drawn, then 'drawn' (with its PNG in `blob`) or 'failed'
  const [status, setStatus] = useState('drawing');
  const [blob, setBlob] = useState(null);

  useEffect(() => {
    setStatus('drawing');
    setBlob(null);
    if (!card) return undefined;
    let cancelled = false;
    cardImage(card).then(
      (drawn) => {
        if (cancelled) return;
        setBlob(drawn);
        setStatus('drawn');
      },
      (err) => {
        if (cancelled) return;
        reportError(err, { source: 'share card' });
        setStatus('failed');
      },
    );
    return () => { cancelled = true; };
  }, [card]);

  const share = useCallback(async (details) => {
    const outcome = await shareImage({ blob, ...details });
    return outcome === 'image' || outcome === 'link' ? 'shared' : outcome;
  }, [blob]);

  return { ready: status !== 'drawing', share };
}
