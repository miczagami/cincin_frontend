/**
 * GameSetupPage — Priority 4 (Updated)
 * Spec ref: Section 3.6 (Game Configuration), Appendix A
 *
 * Changes from Phase 3:
 * - handleStart: createGame failure now shows toast instead of relying only on inline error text
 * - The inline `error` display is kept as a secondary fallback
 *
 * Offline play (#68): while online, setup saves the bottle on the device for offline play. With no
 * connection, a pass-the-phone game of a saved bottle is played on the device (OfflineGamePlay)
 * instead of on the server, and syncs once the device is back online. A game the host left in
 * progress (the app reloaded or closed mid-game, #74) is offered here to resume.
 *
 * Solo (#97): the player plays the bottle on their own, as training. It is a pass-the-phone game with
 * no guests and no club, so there is no one to wait for: it starts as it is created, with no lobby.
 *
 * Taste level (Priority 10): Casual, Enthusiast or Expert, Casual to start with. It sets how much of
 * the drink's flavour taxonomy the wheel and the guess box's suggestions offer, for every player;
 * scoring is the same at each.
 */

import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import useGameStore from '../../context/gameStore';
import useAuthStore from '../../context/authStore';
import useClubStore from '../../context/clubStore';
import useToast from '../../hooks/useToast';
import { roundOptions, guessTimerChoices, setupWithinLimits } from '../../utils/gameLimits';
import { useAppSettings } from '../../context/appConfigStore';
import { bottleCache } from '../../services/api';
import {
  cacheBottle, openCachedBottle, getGameInProgress, noteKeyFor,
} from '../../utils/offlineGame';
import { notesDidNotOpen } from '../../utils/noteSeal';
import { fetchAndCacheWheel } from '../../hooks/useWheelTree';
import { preloadFlavourWheel } from '../../components/wheel/LazyFlavourWheel';
import { wheelDrinkOf } from '../../utils/wheelTree';
import { TASTE_LEVELS, tasteLevelOf } from '../../utils/tasteLevels';
import { offlineBottle, startOfflineGame, resumeOfflineGame } from '../../utils/offlinePlay';
import OfflineGamePlay from './OfflineGamePlay';
import OfflineGameInProgress from './OfflineGameInProgress';
import { SOLO } from '../../utils/soloGame';
import { VISIBILITY, canBeListed, canListForClub, visibilityFor } from '../../utils/openGames';
import FocusTrap from '../../components/ui/FocusTrap';
import BottlePhoto from '../../components/ui/BottlePhoto';
import {
  ScreenHeader, Button, Card, Input, Toggle, Pill,
} from '../../components/ui';

const OPT_OUT_OPTIONS = [
  { value: 'ANY_MOMENT', label: 'Any time' },
  { value: 'START_OF_ROUND', label: 'Start of round' },
  { value: 'AFTER_RESULTS', label: 'After results' },
];

const GAME_TYPES = [
  { value: 'PASS_THE_PHONE', label: 'Pass the Phone', desc: 'Share one device' },
  { value: 'MULTI_DEVICE', label: 'Multi-Device', desc: 'Same room, own devices' },
  { value: 'REMOTE', label: 'Remote', desc: 'Different locations' },
  { value: SOLO, label: 'Solo', desc: 'Just you' },
];

// Who can find the game to join it, without its code (utils/openGames.js)
const VISIBILITY_OPTIONS = [
  { value: VISIBILITY.PRIVATE, label: 'Private', desc: 'Code only' },
  { value: VISIBILITY.CLUB, label: 'My club', desc: 'Club members' },
  { value: VISIBILITY.PUBLIC, label: 'Public', desc: 'Any player' },
];

// Free players get pass-the-phone and solo games; the others are Pro
const isProGameType = (type) => type === 'MULTI_DEVICE' || type === 'REMOTE';

export default function GameSetupPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const bottle = location.state?.bottle || null;
  const noteRange = location.state?.noteRange || null;
  const toast = useToast();
  const { t } = useTranslation();

  const user = useAuthStore((s) => s.user);
  const isPro = user?.subscriptionTier === 'PRO';
  // The limits staff set (GET /api/app-config): the choices below are inside them
  const limits = useAppSettings();

  const {
    config, guestPlayerNames,
    updateConfig, addGuestPlayer, removeGuestPlayer,
    setBottle, createGame, startGame, resetGame, isLoading, error,
  } = useGameStore();

  const { clubs, fetchMyClubs } = useClubStore();
  const [selectedClubId, setSelectedClubId] = useState(null);
  const [newPlayerName, setNewPlayerName] = useState('');
  // Solo is played as pass-the-phone (config.multiplayerType), with only the host
  const [solo, setSolo] = useState(false);
  // A pass-the-phone game played on this device, with no connection (an OfflineGameEngine), and
  // whether its scoreboard shows
  const [offlineGame, setOfflineGame] = useState(null);
  // An offline game started while the host has another in progress, waiting for them to confirm it
  // replaces that one (`replacing`): the device keeps one game in progress per host
  const [startOver, setStartOver] = useState(null);

  useEffect(() => {
    if (bottle) setBottle(bottle, noteRange);
  }, [bottle, noteRange, setBottle]);

  useEffect(() => { fetchMyClubs(); }, [fetchMyClubs]);

  // The rounds and guess timer chosen are ones offered: the limits may have changed since they were
  // chosen, and a Free host's game has the Free guess timer
  useEffect(() => {
    const { config: current } = useGameStore.getState();
    const within = setupWithinLimits(current, isPro, limits);
    if (within.maxRounds !== current.maxRounds || within.roundTimer !== current.roundTimer) {
      updateConfig({ maxRounds: within.maxRounds, roundTimer: within.roundTimer });
    }
  }, [isPro, limits, updateConfig]);

  // Save the bottle, with its tasting notes, while there is a connection: the game can then be
  // played on this device if the connection goes before it is created
  useEffect(() => {
    if (!bottle?.id) return;
    bottleCache.get(bottle.id)
      .then((answer) => cacheBottle(offlineBottle(answer), user?.id))
      .catch(() => { /* not saved: with no connection the game can't be played offline */ });
    // With the flavour wheel's code, which the game would otherwise fetch only once it is drawn
    preloadFlavourWheel();
  }, [bottle?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // And the bottle's drink's flavour wheel (Priority 14) at the taste level chosen (Priority 10), so
  // it can be guessed on with no connection too: saved again whenever the level changes
  const tasteMode = tasteLevelOf(config.tasteMode);
  useEffect(() => {
    if (!bottle?.category) return;
    fetchAndCacheWheel(wheelDrinkOf(bottle.category), tasteMode)
      .catch(() => { /* not saved: offline, the guess is typed */ });
  }, [bottle?.category, tasteMode]);

  const selectedClub = clubs.find((c) => c.id === selectedClubId) || null;
  // What the game is created with: the choice, unless the game type or club can't have it
  const visibility = visibilityFor(config.visibility, { multiplayerType: config.multiplayerType, club: selectedClub });

  const handleAddPlayer = () => {
    const name = newPlayerName.trim();
    if (!name || guestPlayerNames.includes(name)) return;
    addGuestPlayer(name);
    setNewPlayerName('');
  };

  const chooseGameType = (type) => {
    setSolo(type === SOLO);
    updateConfig({ multiplayerType: type === SOLO ? 'PASS_THE_PHONE' : type });
  };

  const handleStart = async () => {
    if (!bottle?.id) return;
    if (!solo && config.multiplayerType === 'PASS_THE_PHONE' && guestPlayerNames.length < 1) return;

    const result = await createGame(bottle.id, { clubId: selectedClubId, club: selectedClub, solo });
    if (result.success && solo) {
      // No one to wait for: started at once, it skips the lobby
      const started = await startGame();
      if (started.success) navigate(`/game/play/${result.data.id}`);
      else toast.error(useGameStore.getState().error || 'Failed to start the game. Please try again.');
    } else if (result.success) {
      navigate(`/game/lobby/${result.data.id}`);
    } else if (config.multiplayerType === 'PASS_THE_PHONE' && result.noConnection) {
      // Pass-the-phone needs no other device, so with no connection it is played on this one
      playOffline();
    } else {
      toast.error(result.error || 'Failed to create game. Please try again.');
    }
  };

  const playOffline = async () => {
    // Its notes opened only now, as the game is played (#76). Saved with a key the device no longer
    // has (or for another player), they never open: it is saved again online
    let saved;
    try {
      saved = await openCachedBottle(bottle.id, user?.id);
    } catch (err) {
      if (notesDidNotOpen(err)) {
        toast.error(t('offlineGame.bottleCantOpen'));
        return;
      }
      saved = null;
    }
    if (!saved) {
      toast.error("You're offline, and this bottle isn't saved on this device to play offline.");
      return;
    }
    const started = {
      game: startOfflineGame({
        bottle: saved,
        hostName: user?.displayName || 'You',
        guestPlayerNames: solo ? [] : guestPlayerNames,
        config,
      }),
      showScores: config.scoreboardVisible,
    };
    // Unread, the game in progress may be there: started, the new game would replace it unasked
    let replacing;
    try {
      replacing = await getGameInProgress(user?.id);
    } catch {
      toast.error(t('offlineGame.readFailed'));
      return;
    }
    if (replacing) setStartOver({ ...started, replacing });
    else setOfflineGame(started);
  };

  // Stable, so the dialog's focus trap isn't set up afresh on each render
  const keepInProgress = useCallback(() => setStartOver(null), []);

  // The new game is kept in place of the old as it starts, under the same host
  const replaceInProgress = () => {
    setOfflineGame({ game: startOver.game, showScores: startOver.showScores });
    setStartOver(null);
  };

  // Its bottle's notes opened with its host's key (#76). Not opened, the game isn't resumed, and stays
  // kept: to try again if the device failed to read it, or to discard if they never open (sealed with
  // a key the device no longer has, after the host logged out in another tab say)
  const resumeOffline = async (kept) => {
    try {
      setOfflineGame({ game: await resumeOfflineGame(kept, await noteKeyFor(kept.hostId)), showScores: kept.showScores });
    } catch (err) {
      toast.error(t(notesDidNotOpen(err) ? 'offlineGame.cantResume' : 'offlineGame.readFailed'));
    }
  };

  // Home's offer to resume an offline game in progress opens here, where it is played. Asked once:
  // the request is taken off this page's history entry, so a reload offers the game again rather
  // than resuming it unasked
  const [resuming, setResuming] = useState(Boolean(location.state?.resumeOfflineGame));

  useEffect(() => {
    if (!resuming) return undefined;
    // A run cleaned up (the page left, or React's development double run) leaves it to the next
    let live = true;
    navigate(location.pathname, { replace: true, state: { ...location.state, resumeOfflineGame: false } });
    getGameInProgress(user?.id)
      .then((kept) => {
        if (!live) return;
        // Waited for, so the setup doesn't show while its notes are opened
        if (kept) return resumeOffline(kept);
        // Gone since Home offered it (ended or discarded in another tab): there is nothing to play
        // here, and this page was only on the way, so Home takes its place
        toast.info(t('offlineGame.gone'));
        navigate('/', { replace: true });
        return undefined;
      })
      .catch(() => {})
      .finally(() => { if (live) setResuming(false); });
    return () => { live = false; };
  }, [resuming]); // eslint-disable-line react-hooks/exhaustive-deps

  if (resuming) return null;

  if (offlineGame) {
    return (
      <OfflineGamePlay
        game={offlineGame.game}
        hostId={user?.id}
        showScores={offlineGame.showScores}
        onDone={() => { resetGame(); navigate('/', { replace: true }); }}
      />
    );
  }

  // Guests play pass-the-phone games, but never a solo one
  const hasGuests = config.multiplayerType === 'PASS_THE_PHONE' && !solo;
  const totalPlayers = hasGuests ? guestPlayerNames.length + 1 : 1;
  const canStart = (hasGuests ? totalPlayers >= 2 : true) && bottle?.id;

  return (
    <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-8">
      <ScreenHeader
        title="Game Setup"
        subtitle={bottle ? `${bottle.name} · ${bottle.vintage || ''}` : 'Configure your game'}
        back="Back"
        onBack={() => navigate(-1)}
      />

      {/* A game in progress gone by the time the host resumes it is no longer offered, and they are
          told. Setting up a game of a bottle, they stay to play it; with no bottle, there is nothing
          left to do here, so Home takes this page's place */}
      <OfflineGameInProgress
        hostId={user?.id}
        onResume={resumeOffline}
        onGone={bottle ? undefined : () => navigate('/', { replace: true })}
        className="mt-4"
      />

      {/* Bottle card */}
      {bottle && (
        <Card className="mt-4 mb-6">
          <div className="flex items-center gap-3">
            <BottlePhoto sources={[bottle.imageUrl]} alt={bottle.name} className="w-12 h-16 rounded object-cover" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-cin-cream truncate">{bottle.name}</p>
              <p className="text-xs text-cin-muted">{bottle.producer} · {bottle.region}</p>
              {noteRange && (
                <p className="text-xs text-cin-gold mt-1">{noteRange.low}–{noteRange.high} tasting notes to find</p>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Multiplayer Mode */}
      <section className="mb-5">
        <label className="text-xs text-cin-muted mb-2 block">Game Type</label>
        <div className="grid grid-cols-2 gap-2">
          {GAME_TYPES.map((opt) => {
            const locked = isProGameType(opt.value) && !isPro;
            const chosen = (solo ? SOLO : config.multiplayerType) === opt.value;
            return (
              <button
                key={opt.value}
                onClick={() => !locked && chooseGameType(opt.value)}
                aria-pressed={chosen}
                className={`min-h-[44px] min-w-0 cin-wrap py-2.5 px-2 rounded-lg text-center transition-all
                  ${chosen
                    ? 'bg-cin-gold/15 border border-cin-gold text-cin-gold'
                    : 'bg-cin-surface border border-cin-border text-cin-muted'}
                  ${locked ? 'opacity-40 cursor-not-allowed' : ''}
                `}
              >
                <span className="text-[11px] font-semibold block">{opt.label}</span>
                <span className="text-[10px] opacity-70">{locked ? 'Pro' : opt.desc}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Timer */}
      <section className="mb-5">
        <label className="text-xs text-cin-muted mb-2 block">Round Timer</label>
        <div className="flex gap-2 flex-wrap">
          {guessTimerChoices(isPro, limits).map(({ value: t, locked }) => (
            <button
              key={t}
              onClick={() => !locked && updateConfig({ roundTimer: t })}
              aria-disabled={locked}
              className={`min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-all
                ${(isPro ? config.roundTimer : limits.freeRoundTimerSecs) === t
                  ? 'bg-cin-gold/15 border border-cin-gold text-cin-gold'
                  : 'bg-cin-surface border border-cin-border text-cin-muted'}
                ${locked ? 'opacity-40 cursor-not-allowed' : ''}`}
            >
              {t}s
            </button>
          ))}
        </div>
      </section>

      {/* Rounds */}
      <section className="mb-5">
        <label className="text-xs text-cin-muted mb-2 block">Rounds</label>
        <div className="flex gap-2 flex-wrap">
          {roundOptions(limits).map((r) => (
            <button
              key={r}
              onClick={() => updateConfig({ maxRounds: r })}
              className={`min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-all
                ${config.maxRounds === r
                  ? 'bg-cin-gold/15 border border-cin-gold text-cin-gold'
                  : 'bg-cin-surface border border-cin-border text-cin-muted'}`}
            >
              {r}
            </button>
          ))}
        </div>
      </section>

      {/* Taste level (Priority 10): what the flavour wheel and suggestions offer */}
      <section className="mb-5">
        <label id="taste-level-label" className="text-xs text-cin-muted mb-2 block">Taste Level</label>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-labelledby="taste-level-label">
          {TASTE_LEVELS.map((level) => {
            const chosen = tasteMode === level.value;
            return (
              <button
                key={level.value}
                type="button"
                role="radio"
                aria-checked={chosen}
                onClick={() => updateConfig({ tasteMode: level.value })}
                className={`min-h-[44px] min-w-0 cin-wrap py-2.5 px-2 rounded-lg text-center transition-all
                  ${chosen
                    ? 'bg-cin-gold/15 border border-cin-gold text-cin-gold'
                    : 'bg-cin-surface border border-cin-border text-cin-muted'}`}
              >
                <span className="text-[11px] font-semibold block">{level.label}</span>
                <span className="text-[10px] opacity-70">{level.desc}</span>
              </button>
            );
          })}
        </div>
        <p className="text-[10px] text-cin-muted mt-1.5">
          Sets which flavours the wheel and suggestions offer. Scoring is the same at every level.
        </p>
      </section>

      {/* Scoreboard visibility, opt-out timing, players and club: there are none for a solo game */}
      {!solo && (<>
        {/* Scoreboard visibility */}
        <section className="mb-5">
          <div className="flex items-center justify-between">
            <div>
              <label className="text-xs text-cin-muted block">Scoreboard Visibility</label>
              <span className="text-[10px] text-cin-muted">
                {config.scoreboardVisible ? 'Players see scores during game' : 'Hidden until game ends'}
              </span>
            </div>
            <Toggle
              checked={config.scoreboardVisible}
              onChange={(v) => updateConfig({ scoreboardVisible: v })}
              disabled={!isPro}
            />
          </div>
        </section>

        {/* Opt-out rule */}
        <section className="mb-5">
          <label className="text-xs text-cin-muted mb-2 block">Opt-Out Timing</label>
          <div className="flex gap-2">
            {OPT_OUT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => updateConfig({ optOutTiming: opt.value })}
                className={`min-h-[44px] min-w-0 cin-wrap flex-1 py-2 px-2 rounded-lg text-[11px] font-semibold text-center transition-all
                  ${config.optOutTiming === opt.value
                    ? 'bg-cin-gold/15 border border-cin-gold text-cin-gold'
                    : 'bg-cin-surface border border-cin-border text-cin-muted'}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* Guest players (pass-the-phone) */}
        {hasGuests && (
          <section className="mb-6">
            <label className="text-xs text-cin-muted mb-2 block">Players</label>
            <div className="space-y-1.5 mb-2">
              <div className="flex items-center gap-2 px-3 py-2 bg-cin-surface rounded-lg">
                <span className="text-xs text-cin-cream flex-1">{user?.displayName || 'You'} (host)</span>
                <Pill color="gold" className="text-[10px]">Host</Pill>
              </div>
              {guestPlayerNames.map((name) => (
                <div key={name} className="flex items-center gap-2 px-3 py-2 bg-cin-surface rounded-lg border border-cin-border">
                  <span className="text-xs text-cin-cream flex-1">{name}</span>
                  <button
                    onClick={() => removeGuestPlayer(name)}
                    className="text-cin-muted hover:text-cin-red text-xs transition-colors"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                placeholder="Add player name"
                value={newPlayerName}
                onChange={(e) => setNewPlayerName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddPlayer()}
                className="flex-1"
              />
              <Button variant="outline" onClick={handleAddPlayer} className="flex-shrink-0 !w-auto">Add</Button>
            </div>
          </section>
        )}

        {/* Cellar Club tag */}
        {clubs.length > 0 && (
          <section className="mb-6">
            <label className="text-xs text-cin-muted mb-2 block">Tag to Cellar Club</label>
            <div className="space-y-1.5">
              <button
                onClick={() => setSelectedClubId(null)}
                className={`w-full min-h-[44px] p-3 rounded-lg text-left text-xs transition-all
                  ${!selectedClubId
                    ? 'bg-cin-gold/15 border border-cin-gold text-cin-gold'
                    : 'bg-cin-surface border border-cin-border text-cin-muted'}`}
              >
                No club (standalone game)
              </button>
              {clubs.map((club) => (
                <button
                  key={club.id}
                  onClick={() => setSelectedClubId(club.id)}
                  className={`w-full p-3 rounded-lg text-left transition-all
                    ${selectedClubId === club.id
                      ? 'bg-cin-gold/15 border border-cin-gold'
                      : 'bg-cin-surface border border-cin-border'}`}
                >
                  <span className={`text-xs font-semibold ${selectedClubId === club.id ? 'text-cin-gold' : 'text-cin-cream'}`}>
                    {club.name}
                  </span>
                  {club.currentSeason && (
                    <span className="text-[10px] text-cin-muted block mt-0.5">
                      {club.currentSeason.name || 'Active season'} · Requires admin approval
                    </span>
                  )}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Who can find the game (miczagami/cincin_backend#78): only one players join on their own devices */}
        {canBeListed(config.multiplayerType) && (
          <section className="mb-6">
            <label id="visibility-label" className="text-xs text-cin-muted mb-2 block">Who Can Find This Game</label>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-labelledby="visibility-label">
              {VISIBILITY_OPTIONS.map((opt) => {
                const locked = opt.value === VISIBILITY.CLUB && !canListForClub(selectedClub);
                const chosen = visibility === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={chosen}
                    aria-disabled={locked}
                    onClick={() => !locked && updateConfig({ visibility: opt.value })}
                    className={`min-h-[44px] min-w-0 cin-wrap py-2.5 px-2 rounded-lg text-center transition-all
                      ${chosen
                        ? 'bg-cin-gold/15 border border-cin-gold text-cin-gold'
                        : 'bg-cin-surface border border-cin-border text-cin-muted'}
                      ${locked ? 'opacity-40 cursor-not-allowed' : ''}`}
                  >
                    <span className="text-[11px] font-semibold block">{opt.label}</span>
                    <span className="text-[10px] opacity-70">{opt.desc}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-cin-muted mt-1.5">
              {visibilityHint(visibility, selectedClub, clubs.length > 0)}
            </p>
          </section>
        )}
      </>)}

      {/* Inline error (kept as secondary — toast fires on failure too) */}
      {error && <p className="text-xs text-cin-red text-center mb-4">{error}</p>}

      <Button
        variant="primary"
        size="lg"
        fullWidth
        onClick={handleStart}
        disabled={!canStart || isLoading}
        loading={isLoading}
      >
        {isLoading ? 'Creating…' : 'Create Game'}
      </Button>

      {!canStart && hasGuests && guestPlayerNames.length < 1 && (
        <p className="text-xs text-cin-muted text-center mt-2">Add at least 1 other player</p>
      )}

      {startOver && (
        <FocusTrap active onEscape={keepInProgress}>
          <div className="fixed inset-0 bg-cin-espresso/80 cin-overlay-center z-50 cin-overlay-pad" role="dialog" aria-modal="true" aria-labelledby="offline-replace-title">
            <Card className="w-full max-w-sm">
              <h3 id="offline-replace-title" className="text-cin-cream font-semibold text-lg mb-2">Discard your game in progress?</h3>
              <p className="text-cin-muted text-sm mb-4">
                Your offline game of {startOver.replacing.bottleName} is still in progress. Starting this one discards it: its turns are lost, and it won't be added to your history.
              </p>
              <div className="flex gap-3">
                <Button variant="outline" className="flex-1" onClick={keepInProgress}>Cancel</Button>
                <Button variant="primary" className="flex-1 !bg-cin-red" onClick={replaceInProgress}>Discard and start</Button>
              </div>
            </Card>
          </div>
        </FocusTrap>
      )}
    </div>
  );
}

// What the visibility chosen means for the game, under the choice
function visibilityHint(visibility, club, hasClubs) {
  if (visibility === VISIBILITY.CLUB) return `${club.name}'s members can find it in Find a Game, and are told it's open.`;
  if (visibility === VISIBILITY.PUBLIC) return 'Any player can find it in Find a Game while the lobby is open.';
  if (club && !canListForClub(club)) return `${club.name} has no season running, so the game can't be listed for its members.`;
  if (!club && hasClubs) return 'Players join with the game code. Tag a club with a season running to list it for its members.';
  return 'Players join with the game code.';
}
