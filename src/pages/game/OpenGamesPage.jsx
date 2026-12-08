/**
 * OpenGamesPage — Find a Game (miczagami/cincin_backend#78)
 *
 * The open lobbies the player can join without a code: games their clubs' members listed for the
 * club, and games listed for everyone (utils/openGames.js). Searched by bottle, producer, region,
 * host or club, narrowed by drink and by club, newest first, a page at a time. Joining one opens
 * its lobby. The search and filters are kept in the address (?q=&category=&club=), so coming back
 * from a lobby, or a club's link (?club=<id>), opens the list as it was.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search, Users, Clock } from 'lucide-react';
import useGameStore from '../../context/gameStore';
import useClubStore from '../../context/clubStore';
import useToast from '../../hooks/useToast';
import { games as gamesApi } from '../../services/api';
import BottlePhoto from '../../components/ui/BottlePhoto';
import {
  ScreenHeader, Button, Card, Input, Pill, Spinner, EmptyState,
} from '../../components/ui';
import {
  CATEGORIES, MAX_SEARCH_LENGTH, VISIBILITY, bottleTitle, hasMore, minutesLeft, openGamesQuery, withNextPage,
} from '../../utils/openGames';

const CATEGORY_LABELS = { WINE: 'Wine', BEER: 'Beer', SPIRITS: 'Spirits', OTHER: 'Other' };
const GAME_TYPE_LABELS = { MULTI_DEVICE: 'Same room', REMOTE: 'Remote' };

/** How long typing pauses before the list is searched for what was typed. */
const SEARCH_DELAY_MS = 300;

const errorMessage = (err, fallback) => err?.response?.data?.error || err?.message || fallback;

export default function OpenGamesPage() {
  const navigate = useNavigate();
  const toast = useToast();
  // A new object each render: read through a ref, so loading the list doesn't depend on it
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const category = CATEGORIES.includes(params.get('category')) ? params.get('category') : null;
  const clubId = params.get('club') || null;

  const joinGame = useGameStore((s) => s.joinGame);
  const { clubs, fetchMyClubs } = useClubStore();
  useEffect(() => { fetchMyClubs(); }, [fetchMyClubs]);

  // What is typed, searched for once typing pauses
  const [text, setText] = useState(q);
  const [games, setGames] = useState([]);
  const [total, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState(0);
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'error'
  const [loadingMore, setLoadingMore] = useState(false);
  const [joiningId, setJoiningId] = useState(null);

  /** Set (or, given null, clear) the search's filters in the address, replacing this history entry. */
  const setFilters = useCallback((changes) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value); else next.delete(key);
      }
      return next;
    }, { replace: true });
  }, [setParams]);

  useEffect(() => {
    if (text.trim() === q) return undefined;
    const timer = setTimeout(() => setFilters({ q: text.trim() }), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, q, setFilters]);

  // Only the latest request's answer is shown: an earlier search's can arrive after it
  const latest = useRef(0);

  const load = useCallback(async (offset) => {
    const request = ++latest.current;
    if (offset === 0) setStatus('loading'); else setLoadingMore(true);
    try {
      const page = await gamesApi.open(openGamesQuery({ q, category, clubId, offset }));
      if (request !== latest.current) return;
      setGames((shown) => (offset === 0 ? page.games : withNextPage(shown, page.games)));
      setTotal(page.total);
      setNextOffset(offset + page.games.length);
      setStatus('ready');
    } catch (err) {
      if (request !== latest.current) return;
      if (offset === 0) setStatus('error');
      else toastRef.current.error(errorMessage(err, "Couldn't load more games. Please try again."));
    } finally {
      if (request === latest.current) setLoadingMore(false);
    }
  }, [q, category, clubId]);

  useEffect(() => { load(0); }, [load]);

  const join = async (game) => {
    setJoiningId(game.id);
    const result = await joinGame(game.gameCode);
    setJoiningId(null);
    if (result.success) {
      navigate(`/game/lobby/${result.data.id}`);
      return;
    }
    // Started, closed or full since the list was loaded: the list is loaded again without it
    toast.error(result.error || "Couldn't join the game. Please try again.");
    load(0);
  };

  const goBack = () => {
    // Back where the player came from, or Home when the page was opened directly
    if (window.history.state?.idx > 0) navigate(-1);
    else navigate('/');
  };

  const filtered = Boolean(q || category || clubId);

  return (
    <div className="min-h-full bg-cin-espresso pb-8">
      <div className="tablet:px-gutter">
        <ScreenHeader
          title="Find a Game"
          subtitle="Open games from your clubs, and games anyone can join."
          back="Back"
          onBack={goBack}
        />
      </div>

      <div className="px-gutter space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-cin-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          <Input
            type="search"
            aria-label="Search open games"
            placeholder="Bottle, region, host or club"
            value={text}
            maxLength={MAX_SEARCH_LENGTH}
            onChange={(e) => setText(e.target.value)}
            className="!pl-9"
          />
        </div>

        <FilterRow label="Drink">
          <Chip chosen={!category} onClick={() => setFilters({ category: null })}>All drinks</Chip>
          {CATEGORIES.map((c) => (
            <Chip key={c} chosen={category === c} onClick={() => setFilters({ category: c })}>{CATEGORY_LABELS[c]}</Chip>
          ))}
        </FilterRow>

        {clubs.length > 0 && (
          <FilterRow label="Club">
            <Chip chosen={!clubId} onClick={() => setFilters({ club: null })}>Any club</Chip>
            {clubs.map((club) => (
              <Chip key={club.id} chosen={clubId === club.id} onClick={() => setFilters({ club: club.id })}>{club.name}</Chip>
            ))}
          </FilterRow>
        )}
      </div>

      <section aria-label="Open games" aria-busy={status === 'loading'} className="px-gutter mt-5">
        {status === 'loading' && (
          <div className="flex justify-center py-12"><Spinner /></div>
        )}

        {status === 'error' && (
          <EmptyState
            title="Couldn't load open games"
            subtitle="Check your connection and try again."
            action={<Button variant="outline" onClick={() => load(0)}>Try again</Button>}
          />
        )}

        {status === 'ready' && games.length === 0 && (
          filtered ? (
            <EmptyState
              icon="🔍"
              title="No open games match"
              subtitle="Try another search, or clear the filters."
              action={(
                <Button variant="outline" onClick={() => { setText(''); setFilters({ q: null, category: null, club: null }); }}>
                  Clear filters
                </Button>
              )}
            />
          ) : (
            <EmptyState
              icon="🍷"
              title="No open games right now"
              subtitle="When someone in one of your clubs opens a game, we'll let you know. Or start one yourself."
              action={(
                <div className="flex flex-col gap-2">
                  <Button variant="primary" onClick={() => navigate('/scan')}>Host a game</Button>
                  <Button variant="outline" onClick={() => navigate('/game/join')}>Join with a code</Button>
                </div>
              )}
            />
          )
        )}

        {status === 'ready' && games.length > 0 && (
          <>
            <p className="text-xs text-cin-muted mb-2" aria-live="polite">
              {total === 1 ? '1 open game' : `${total} open games`}
            </p>
            <ul className="cin-grid-list">
              {games.map((game) => (
                <li key={game.id}>
                  <OpenGameCard game={game} joining={joiningId === game.id} disabled={Boolean(joiningId)} onJoin={() => join(game)} />
                </li>
              ))}
            </ul>
            {hasMore(games, total) && (
              <Button variant="outline" className="w-full mt-4" loading={loadingMore} onClick={() => load(nextOffset)}>
                Load more
              </Button>
            )}
          </>
        )}

        <p className="text-xs text-cin-muted text-center mt-6">
          Have a code?{' '}
          <button type="button" className="text-cin-gold underline" onClick={() => navigate('/game/join')}>Join with a code</button>
        </p>
      </section>
    </div>
  );
}

function FilterRow({ label, children }) {
  return (
    // Scrolls sideways on purpose: more chips than fit (data-scroll-x, for the viewport tests)
    <div role="group" aria-label={label} data-scroll-x className="flex gap-2 overflow-x-auto overscroll-x-contain -mx-gutter px-gutter pb-1">
      {children}
    </div>
  );
}

function Chip({ chosen, onClick, children }) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onClick}
      className={`min-h-[44px] flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap
        ${chosen
          ? 'bg-cin-gold/15 border border-cin-gold text-cin-gold'
          : 'bg-cin-surface border border-cin-border text-cin-muted'}`}
    >
      {children}
    </button>
  );
}

function OpenGameCard({ game, joining, disabled, onJoin }) {
  const { bottle, host, club } = game;
  const title = bottleTitle(bottle);
  const minutes = minutesLeft(game.lobbyExpiresAt);
  const where = [bottle?.producer, bottle?.region].filter(Boolean).join(' · ');

  return (
    <Card className="p-3">
      <div className="flex gap-3">
        <BottlePhoto
          sources={[bottle?.imageUrl]}
          alt=""
          className="w-12 h-16 rounded object-cover flex-shrink-0"
          fallback={<div className="w-12 h-16 rounded bg-cin-surface flex items-center justify-center text-xl flex-shrink-0" aria-hidden="true">🍷</div>}
        />
        <div className="flex-1 min-w-0">
          <h2 className="text-sm font-bold text-cin-cream truncate">{title}</h2>
          {where && <p className="text-[11px] text-cin-muted truncate">{where}</p>}
          <p className="text-[11px] text-cin-text mt-0.5 truncate">Hosted by {host?.displayName || 'a player'}</p>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {game.visibility === VISIBILITY.CLUB && club
              ? <Pill color="merlot" className="text-[10px]">{club.name}</Pill>
              : <Pill color="muted" className="text-[10px]">Public</Pill>}
            {GAME_TYPE_LABELS[game.multiplayerType] && (
              <Pill color="muted" className="text-[10px]">{GAME_TYPE_LABELS[game.multiplayerType]}</Pill>
            )}
            <span className="inline-flex items-center gap-1 text-[10px] text-cin-muted">
              <Users className="w-3 h-3" aria-hidden="true" />
              {game.playerCount === 1 ? '1 player' : `${game.playerCount} players`}
            </span>
            {minutes !== null && (
              <span className="inline-flex items-center gap-1 text-[10px] text-cin-muted">
                <Clock className="w-3 h-3" aria-hidden="true" />
                {minutes <= 1 ? 'Closes in a minute' : `Closes in ${minutes} min`}
              </span>
            )}
          </div>
        </div>
      </div>
      <Button
        variant={game.joined ? 'outline' : 'primary'}
        className="w-full mt-3"
        loading={joining}
        disabled={disabled}
        aria-label={`${game.joined ? 'Back to lobby' : 'Join'}: ${title}, hosted by ${host?.displayName || 'a player'}`}
        onClick={onJoin}
      >
        {game.joined ? 'Back to lobby' : 'Join game'}
      </Button>
    </Card>
  );
}
