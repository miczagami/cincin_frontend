/**
 * One bottle in the Cellar (frontend#115): when it was last played, the player's rating out of 5,
 * the notes their table found and their own note, and Buy (its featured seller) or Find a Stockist.
 */

import { useId, useState } from 'react';
import { CalendarDays, ExternalLink, PencilLine, Search, Wine } from 'lucide-react';
import BottlePhoto from '../ui/BottlePhoto';
import {
  RATING_MAX, NOTES_MAX, badgeOf, detailLine, activityLine, buyLabel, stockistSearchUrl, nextRating,
} from '../../utils/cellar';

function StyleTile({ bottle }) {
  const label = badgeOf(bottle);
  return (
    <div className="w-14 flex-shrink-0 flex flex-col items-center gap-1 rounded-xl bg-cin-surface border border-cin-border/60 py-2">
      {/* The player's own photo of the label, else the bottle's picture, else a glass */}
      <BottlePhoto
        sources={[bottle.labelPhotoUrl, bottle.imageUrl]}
        alt={(src) => (src === bottle.labelPhotoUrl ? `Your photo of ${bottle.name}` : bottle.name)}
        className="w-9 h-12 rounded-md object-cover"
        fallback={<Wine className="w-6 h-6 text-cin-gold" strokeWidth={1.8} aria-hidden="true" />}
      />
      <span className="text-[9px] font-display font-bold tracking-[0.08em] uppercase text-cin-muted">{label}</span>
    </div>
  );
}

function Rating({ bottle, onRate }) {
  const rating = bottle.rating ?? 0;
  return (
    <div className="flex items-center justify-between gap-2">
      {/* Label over score, so five 44px glasses fit beside them on a 360px phone */}
      <div className="flex-shrink-0 leading-tight">
        <span className="block text-[11px] font-display font-semibold tracking-[0.08em] uppercase text-cin-muted">Rating</span>
        <span className="block text-sm font-display font-bold text-cin-muted" aria-hidden="true">
          <span className={bottle.rating ? 'text-cin-gold' : ''}>{bottle.rating ?? '–'}</span>/{RATING_MAX}
        </span>
      </div>
      <div className="flex items-center -mr-2" role="group" aria-label={`Your rating of ${bottle.name}`}>
        {Array.from({ length: RATING_MAX }, (_, i) => i + 1).map((n) => {
          const on = n <= rating;
          return (
            <button
              key={n}
              type="button"
              onClick={() => onRate(nextRating(bottle.rating, n))}
              aria-label={bottle.rating === n ? `Clear your rating of ${n} out of ${RATING_MAX}` : `Rate ${n} out of ${RATING_MAX}`}
              aria-pressed={on}
              className="w-11 h-11 flex items-center justify-center bg-transparent border-none cursor-pointer"
            >
              <Wine
                className={`w-6 h-6 transition-colors ${on ? 'text-cin-gold' : 'text-cin-border'}`}
                fill={on ? 'currentColor' : 'none'}
                strokeWidth={on ? 1.6 : 1.8}
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function NotesEditor({ bottle, onSave, onClose }) {
  const [text, setText] = useState(bottle.notes ?? '');
  const [saving, setSaving] = useState(false);
  const id = useId();
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    const kept = await onSave(text.trim() ? text : null);
    setSaving(false);
    if (kept) onClose();
  };
  return (
    <form onSubmit={submit} className="mt-2">
      <label htmlFor={id} className="sr-only">Your note on {bottle.name}</label>
      <textarea
        id={id}
        autoFocus
        rows={3}
        maxLength={NOTES_MAX}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="What did you taste? Who were you with?"
        className="cin-input min-h-[88px] py-2 resize-y"
      />
      <div className="flex items-center justify-between mt-2 gap-2">
        <span className="text-[11px] text-cin-muted" aria-live="polite">{text.length}/{NOTES_MAX}</span>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="cin-btn-ghost text-sm px-3 min-h-[44px]">Cancel</button>
          <button type="submit" disabled={saving} className="px-4 min-h-[44px] rounded-full bg-cin-gold text-cin-espresso text-sm font-display font-bold disabled:opacity-60">
            {saving ? 'Saving…' : 'Save note'}
          </button>
        </div>
      </div>
    </form>
  );
}

function Notes({ bottle, onSaveNotes }) {
  const [editing, setEditing] = useState(false);
  const hasAny = bottle.tableNotes.length > 0 || bottle.notes;
  return (
    <div className="rounded-xl bg-cin-surface/70 border border-cin-border/50 p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-[11px] font-display font-bold tracking-[0.08em] uppercase text-cin-cream">
          <PencilLine className="w-3.5 h-3.5 text-cin-gold" aria-hidden="true" />
          Your table&apos;s notes
        </h3>
        {!editing && (
          <button type="button" onClick={() => setEditing(true)} className="text-xs font-display font-semibold text-cin-gold bg-transparent border-none cursor-pointer min-h-[44px] min-w-[44px] -my-2.5 px-1"
            aria-label={`${bottle.notes ? 'Edit' : 'Add'} your note on ${bottle.name}`}>
            {bottle.notes ? 'Edit notes' : 'Add notes'}
          </button>
        )}
      </div>
      {bottle.tableNotes.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 mt-2" aria-label="Notes your table found">
          {bottle.tableNotes.map((note) => (
            <li key={note} className="px-2.5 py-1 rounded-full bg-cin-card border border-cin-border/70 text-xs text-cin-text capitalize">{note}</li>
          ))}
        </ul>
      )}
      {editing ? (
        <NotesEditor bottle={bottle} onSave={onSaveNotes} onClose={() => setEditing(false)} />
      ) : bottle.notes ? (
        <p className="mt-2 text-sm text-cin-text leading-relaxed cin-wrap">&ldquo;{bottle.notes}&rdquo;</p>
      ) : !hasAny ? (
        <p className="mt-2 text-xs text-cin-muted">Play it with your table to find its notes, or add your own.</p>
      ) : null}
    </div>
  );
}

/** `justAdded`: the bottle the player has just added from a scan, marked so they see where it went */
export default function CellarCard({ bottle, onSave, onBuy, justAdded = false }) {
  const activity = activityLine(bottle);
  const headingId = useId();
  const details = detailLine(bottle);
  return (
    <article aria-labelledby={headingId} className={`cin-card p-3.5 space-y-3 ${justAdded ? 'border-cin-gold' : ''}`}>
      {justAdded && <p className="text-[11px] font-display font-bold text-cin-gold">✓ Just added</p>}
      <div className="flex gap-3">
        <StyleTile bottle={bottle} />
        <div className="flex-1 min-w-0">
          {activity && (
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-cin-gold-dim px-2 py-0.5 text-[11px] font-display font-semibold text-cin-gold">
                <CalendarDays className="w-3 h-3 flex-shrink-0" aria-hidden="true" />
                <span className="truncate">{activity.text}</span>
              </span>
              {activity.points != null && (
                <span className="text-[11px] font-display font-bold text-cin-muted flex-shrink-0">{activity.points} pts</span>
              )}
            </div>
          )}
          <h2 id={headingId} className="mt-1 text-base font-display font-bold text-cin-cream leading-snug cin-wrap">{bottle.name}</h2>
          {details && <p className="text-xs text-cin-muted mt-0.5 cin-wrap">{details}</p>}
        </div>
      </div>

      <div className="border-t border-cin-border/50 pt-2">
        <Rating bottle={bottle} onRate={(rating) => onSave(bottle.bottleId, { rating })} />
      </div>

      <Notes bottle={bottle} onSaveNotes={(notes) => onSave(bottle.bottleId, { notes })} />

      {bottle.featuredLink ? (
        <button
          type="button"
          onClick={() => onBuy(bottle)}
          aria-label={`${buyLabel(bottle.featuredLink)} from ${bottle.featuredLink.partner} (opens in a new tab)`}
          className="w-full min-h-[44px] rounded-full bg-cin-gold text-cin-espresso font-display font-bold text-sm flex items-center justify-center gap-2"
        >
          {buyLabel(bottle.featuredLink)}
          <ExternalLink className="w-4 h-4" aria-hidden="true" />
        </button>
      ) : (
        <a
          href={stockistSearchUrl(bottle)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Find a stockist of ${bottle.name} (opens in a new tab)`}
          className="w-full min-h-[44px] rounded-full bg-cin-merlot text-cin-cream font-display font-bold text-sm flex items-center justify-center gap-2 no-underline"
        >
          Find a Stockist
          <Search className="w-4 h-4" aria-hidden="true" />
        </a>
      )}
      {bottle.featuredLink && (
        <p className="text-[11px] text-cin-muted text-center -mt-1.5">from {bottle.featuredLink.partner}</p>
      )}
    </article>
  );
}
