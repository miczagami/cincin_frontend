/**
 * The results screen's Wheel view (Priority 14): the game's notes on the flavour wheel. Found
 * notes are ringed in gold with a tick, missed ones are drawn full strength with a dashed white
 * ring, and wrong guesses that named a node are ringed in red; the rest of the wheel is faded.
 * Notes the wheel has no node for stay in the note list only. Taps zoom, as in the picker.
 *
 * Also saves the drink's wheel as a poster (wheelPoster.js).
 */
import { useMemo, useState } from 'react';
import LazyFlavourWheel, { WheelPlaceholder } from './LazyFlavourWheel';
import useWheelTree from '../../hooks/useWheelTree';
import { revealStates, wheelDrinkOf } from '../../utils/wheelTree';
import { Button } from '../ui';
import useToast from '../../hooks/useToast';

/** Hand the PNG over: the share sheet where it takes files, else a download. */
async function savePoster(blob, fileName) {
  const file = new File([blob], fileName, { type: 'image/png' });
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'CinCin flavour wheel' });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export default function ResultsWheel({ results }) {
  const drink = wheelDrinkOf(results?.bottle?.category);
  const { tree, status } = useWheelTree(drink);
  const reveal = useMemo(() => revealStates(results), [results]);
  const toast = useToast();
  const [saving, setSaving] = useState(false);

  const notes = results?.noteReveal || [];
  const offWheel = notes.filter((n) => !n.flavourNodeId).length;

  const handlePoster = async () => {
    if (!tree || saving) return;
    setSaving(true);
    try {
      const { wheelPosterImage } = await import('../../utils/wheelPoster');
      await savePoster(await wheelPosterImage(tree), `cincin-flavour-wheel-${drink.toLowerCase()}.png`);
    } catch {
      toast.error("The poster couldn't be made on this device.");
    } finally {
      setSaving(false);
    }
  };

  if (status === 'loading') return <WheelPlaceholder />;
  if (!tree || !tree.children?.length) {
    return <p className="text-cin-muted text-sm text-center py-6">The flavour wheel isn't available right now.</p>;
  }

  return (
    <div>
      <LazyFlavourWheel tree={tree} variant="reveal" reveal={reveal} label={`${tree.name} flavour wheel: this game's notes`} />
      <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 mt-3 text-xs text-cin-muted">
        <li><span className="inline-block w-3 h-3 rounded-sm border-2 border-cin-gold align-middle mr-1" aria-hidden="true" />Found</li>
        <li><span className="inline-block w-3 h-3 rounded-sm border-2 border-dashed border-white align-middle mr-1" aria-hidden="true" />Missed</li>
        <li><span className="inline-block w-3 h-3 rounded-sm border-2 border-cin-red align-middle mr-1" aria-hidden="true" />Wrong guess</li>
      </ul>
      {offWheel > 0 && (
        <p className="text-cin-muted text-xs text-center mt-2">
          {offWheel} {offWheel === 1 ? 'note isn’t' : 'notes aren’t'} on the wheel: see Tasting Notes.
        </p>
      )}
      <Button variant="outline" className="w-full mt-4" onClick={handlePoster} loading={saving}>
        Save wheel poster
      </Button>
    </div>
  );
}
