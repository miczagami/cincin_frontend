/**
 * The Cellar (frontend#115), the tab that was Buy: every bottle the player has scanned or played,
 * with their rating, their table's notes and their own, when they last played it, and Buy from its
 * featured seller (the retailer that bids the most, cincin_backend#97) or Find a Stockist.
 *
 * The whole Cellar loads at once (GET /cellar); search, chips and sort run on the device
 * (utils/cellar.js).
 */

import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, Plus, Search, X } from 'lucide-react';
import useCellar from '../../hooks/useCellar';
import useScanStore from '../../context/scanStore';
import CellarCard from '../../components/cellar/CellarCard';
import { Button, EmptyState, Spinner } from '../../components/ui';
import { SORTS, cellarView, visibleFilters } from '../../utils/cellar';

function Chips({ filters, value, onChange }) {
  return (
    // Scrolls sideways on purpose: more chips than fit (data-scroll-x, for the viewport tests)
    <div role="group" aria-label="Show" data-scroll-x className="-mx-gutter px-gutter overflow-x-auto overscroll-x-contain">
      <div className="flex gap-2 w-max pb-1">
        {filters.map((f) => {
          const on = f.key === value;
          return (
            <button
              key={f.key}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(f.key)}
              className={`min-h-[44px] flex-shrink-0 px-3.5 rounded-full text-xs font-display font-semibold whitespace-nowrap border transition-colors ${
                on ? 'bg-cin-gold text-cin-espresso border-cin-gold' : 'bg-cin-surface text-cin-text border-cin-border'
              }`}
            >
              {f.label} ({f.count})
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function CellarPage() {
  const navigate = useNavigate();
  const { bottles, total, status, reload, save, buy } = useCellar();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('recent');
  // The bottle just added from a scan (Scan / Log): marked, and scrolled to once the Cellar loads
  const [justAdded] = useState(() => useScanStore.getState().cellarAdded);
  useEffect(() => {
    if (justAdded) useScanStore.setState({ cellarAdded: null }); // marked this visit only
  }, [justAdded]);
  useEffect(() => {
    if (!justAdded || status !== 'ready') return;
    document.getElementById(`cellar-${justAdded}`)?.scrollIntoView({ block: 'nearest' });
  }, [justAdded, status]);

  const filters = useMemo(() => visibleFilters(bottles), [bottles]);
  // A chip that empties (its last bottle re-rated, say) falls back to All
  const chip = filters.some((f) => f.key === filter) ? filter : 'all';
  const shown = useMemo(() => cellarView(bottles, { query, filter: chip, sort }), [bottles, query, chip, sort]);
  const narrowed = query.trim() !== '' || chip !== 'all';

  const clear = () => { setQuery(''); setFilter('all'); };

  return (
    <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-24">
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-title font-display font-extrabold text-cin-cream">Cellar</h1>
        <button
          type="button"
          onClick={() => navigate('/scan?for=cellar')}
          className="flex-shrink-0 inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-full bg-cin-gold text-cin-espresso text-sm font-display font-bold"
        >
          <Plus className="w-4 h-4" strokeWidth={2.6} aria-hidden="true" />
          Scan / Log
        </button>
      </div>

      <div className="flex items-center justify-between gap-3 mt-1">
        <p className="text-sm text-cin-muted cin-wrap">
          Bottles you&apos;ve scanned &amp; played
          {status === 'ready' && <> · {total} {total === 1 ? 'bottle' : 'bottles'}</>}
        </p>
        <label className="relative flex-shrink-0">
          <span className="sr-only">Sort by</span>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="appearance-none min-h-[44px] pl-3.5 pr-8 rounded-xl bg-cin-surface border border-cin-border text-base text-cin-cream font-body"
          >
            {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <ChevronDown className="w-4 h-4 text-cin-muted absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
        </label>
      </div>

      <div className="relative mt-4 tablet:max-w-md">
        <Search className="w-4 h-4 text-cin-muted absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search bottles, grapes, notes…"
          aria-label="Search your Cellar"
          enterKeyHint="search"
          className="cin-input pl-10 pr-10"
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label="Clear the search"
            className="absolute right-0.5 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center bg-transparent border-none text-cin-muted">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {bottles.length > 0 && (
        <div className="mt-3">
          <Chips filters={filters} value={chip} onChange={setFilter} />
        </div>
      )}

      <div className="mt-4">
        {status === 'loading' && bottles.length === 0 ? (
          <div className="flex justify-center py-12"><Spinner /></div>
        ) : status === 'failed' && bottles.length === 0 ? (
          <EmptyState
            icon="🍷"
            title="Your Cellar didn't load"
            subtitle="Check your connection and try again."
            action={<Button variant="outline" onClick={reload}>Try again</Button>}
          />
        ) : bottles.length === 0 ? (
          <EmptyState
            icon="🍷"
            title="No bottles yet"
            subtitle="Scan a bottle or play one with your table, and it lands here to rate, note and buy again."
            action={<Button variant="outline" onClick={() => navigate('/scan?for=cellar')}>Scan a Bottle</Button>}
          />
        ) : shown.length === 0 ? (
          <EmptyState
            title="Nothing in your Cellar matches"
            subtitle={query.trim() ? `No bottle matches “${query.trim()}”${chip !== 'all' ? ' with this filter' : ''}.` : 'No bottle matches this filter.'}
            action={narrowed && <Button variant="outline" onClick={clear}>Show everything</Button>}
          />
        ) : (
          <ul className="cin-grid-list cin-grid-list-lg" aria-label="Your bottles">
            {shown.map((bottle) => (
              <li key={bottle.bottleId} id={`cellar-${bottle.bottleId}`}>
                <CellarCard bottle={bottle} onSave={save} onBuy={buy} justAdded={bottle.bottleId === justAdded} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
