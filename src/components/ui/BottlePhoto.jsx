import { useEffect, useState } from 'react';

/**
 * A photo of a bottle, from the first of `sources` that loads: the player's own photo of the label,
 * say, then the catalogue's picture. A catalogue picture is linked where it's published on the web,
 * so it can move or vanish; one that won't load is skipped, and with none left `fallback` shows.
 * Sent without a referrer: the sites publishing those pictures don't need to know about CinCin's pages.
 */
export default function BottlePhoto({ sources, alt, className = '', fallback = null }) {
  const urls = sources.filter(Boolean);
  const key = urls.join('\n');
  const [failed, setFailed] = useState(0);
  useEffect(() => setFailed(0), [key]);

  const src = urls[failed];
  if (!src) return fallback;
  return (
    <img
      src={src}
      alt={typeof alt === 'function' ? alt(src) : alt}
      className={className}
      referrerPolicy="no-referrer"
      decoding="async"
      onError={() => setFailed((n) => n + 1)}
    />
  );
}
