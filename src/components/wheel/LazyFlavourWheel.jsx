/**
 * The flavour wheel, loaded in its own chunk (with d3-hierarchy and d3-shape) the first time a
 * screen shows it. Takes FlavourWheel's props; shows a round placeholder while the chunk loads.
 *
 * Game setup preloads the chunk (preloadFlavourWheel) while the device is online, so a game
 * played with no connection has it. If it can't load all the same (or the wheel fails), only the
 * wheel is replaced, by a notice with Try again and, where given, `fallbackAction` (the game's
 * "Guess by typing"); the screen around it carries on.
 */
import { Component, lazy, Suspense } from 'react';

let loading = null;
function loadWheel() {
  // A failed load is forgotten, so the next try fetches the chunk again
  loading ??= import('./FlavourWheel').catch((error) => {
    loading = null;
    throw error;
  });
  return loading;
}

/** Fetch the wheel's chunk ahead of time; resolves either way. */
export function preloadFlavourWheel() {
  return loadWheel().then(() => true, () => false);
}

// React keeps a lazy component's failure for good, so Try again makes a new one
let FlavourWheel = lazy(loadWheel);

export function WheelPlaceholder({ size }) {
  return (
    <div className="w-full mx-auto" style={{ maxWidth: size || 560 }} aria-busy="true">
      <div className="cin-skeleton rounded-full w-full" style={{ aspectRatio: '1 / 1' }} />
    </div>
  );
}

class WheelBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
    this.retry = this.retry.bind(this);
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  retry() {
    FlavourWheel = lazy(loadWheel);
    this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const { fallbackAction } = this.props;
    return (
      <div role="status" className="rounded-2xl border border-cin-border bg-cin-surface px-4 py-6 text-center">
        <p className="text-cin-text text-sm mb-3">The flavour wheel couldn&apos;t load.</p>
        <div className="flex justify-center gap-2 flex-wrap">
          <button type="button" onClick={this.retry} className="min-h-[44px] px-4 py-2 rounded-full border border-cin-border text-cin-cream text-sm">
            Try again
          </button>
          {fallbackAction && (
            <button type="button" onClick={fallbackAction.onClick} className="min-h-[44px] px-4 py-2 rounded-full bg-cin-gold text-cin-espresso text-sm font-semibold">
              {fallbackAction.label}
            </button>
          )}
        </div>
      </div>
    );
  }
}

export default function LazyFlavourWheel({ fallbackAction, ...props }) {
  return (
    <WheelBoundary fallbackAction={fallbackAction}>
      <Suspense fallback={<WheelPlaceholder size={props.size} />}>
        <FlavourWheel {...props} />
      </Suspense>
    </WheelBoundary>
  );
}
