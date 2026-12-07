/**
 * The flavour wheel, loaded in its own chunk (with d3-hierarchy and d3-shape) the first time a
 * screen shows it. Takes FlavourWheel's props; shows a round placeholder while the chunk loads.
 */
import { lazy, Suspense } from 'react';

const FlavourWheel = lazy(() => import('./FlavourWheel'));

export function WheelPlaceholder({ size }) {
  return (
    <div className="w-full mx-auto" style={{ maxWidth: size || 560 }} aria-busy="true">
      <div className="cin-skeleton rounded-full w-full" style={{ aspectRatio: '1 / 1' }} />
    </div>
  );
}

export default function LazyFlavourWheel(props) {
  return (
    <Suspense fallback={<WheelPlaceholder size={props.size} />}>
      <FlavourWheel {...props} />
    </Suspense>
  );
}
