/**
 * GamePlayPage — Phase 3 Updated
 * Spec ref: Section 4.1–4.7, 4.9
 *
 * Changes from Phase 2:
 * - Dual mode: pass-the-phone (sequential) AND multi-device (simultaneous)
 * - Simultaneous rounds: submit guess, wait for all players, then reveal
 * - Delayed reveal (Section 4.6): results shown together after all submit
 * - Disconnection handling (Section 4.9): banners, paused state
 * - Player submission progress indicator
 * - Game paused overlay when host disconnects
 *
 * A solo game (#97) has no one to pass the phone to: each round goes from the guess to its result
 * and on to the next round, with the notes found so far on screen, and no scoreboard rank.
 *
 * Priority 14: a guess is picked on the flavour wheel (a flavour group for 1 point, a specific note
 * for 2) or typed, as the player chooses (Wheel | Type, remembered on the device). A wheel guess
 * is sent with its node (flavourNodeId). The wheel's pick and zoom start afresh each turn.
 */

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import useGameStore from '../../context/gameStore';
import useGameTimer from '../../hooks/useGameTimer';
import useMultiDeviceGame from '../../hooks/useMultiDeviceGame';
import { Button, Card, Pill, Input } from '../../components/ui';
import FocusTrap from '../../components/ui/FocusTrap';
import useToast from '../../hooks/useToast';
import { endFailedNotice } from '../../utils/gameEnd';
import { isSoloGame } from '../../utils/soloGame';
import useGuessInputStore from '../../context/guessInputStore';
import useWheelTree from '../../hooks/useWheelTree';
import LazyFlavourWheel from '../../components/wheel/LazyFlavourWheel';
import { claimedNodeIds, wheelDrinkOf } from '../../utils/wheelTree';

/** Wheel | Type: how the player makes this guess. */
function GuessInputSwitch({ value, onChange }) {
  const options = [['wheel', 'Wheel'], ['type', 'Type']];
  return (
    <div role="radiogroup" aria-label="Guess with" className="flex p-1 mb-3 rounded-full bg-cin-surface border border-cin-border">
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          onClick={() => onChange(key)}
          className={`min-h-[44px] flex-1 rounded-full py-2 text-sm font-medium transition-colors ${value === key ? 'bg-cin-gold text-cin-espresso' : 'text-cin-muted'}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

const PHASE = {
  INTERSTITIAL: 'interstitial', // Pass-the-phone only
  GUESSING: 'guessing',
  WAITING: 'waiting',           // Multi-device: waiting for others
  FEEDBACK: 'feedback',
};

export default function GamePlayPage() {
  const navigate = useNavigate();
  const { gameId } = useParams();

  const {
    status, bottle, noteRange, currentRound, config, currentPlayer,
    turnOrder, claimedNotes, scores, lastGuessResult, roundResults,
    isHost, isLoading, error, players,
    submitGuess, optOut, advanceToNextTurn, skipTurn, endGame, refreshState,
    loadTaxonomy, searchTaxonomy, taxonomySuggestions,
    submittedPlayers, waitingForResults, disconnectedPlayers, gamePaused, endFailedGameId,
  } = useGameStore();

  // Phase 3: multi-device WebSocket orchestration
  const { isMultiDevice, connectionLost } = useMultiDeviceGame(gameId);

  // A solo game is known by its one player: the players may arrive only once the state loads
  const solo = isSoloGame(config.multiplayerType, players?.length);
  // Where a pass-the-phone turn starts: the phone passed to its player, or for a solo game, the guess
  const turnStart = solo ? PHASE.GUESSING : PHASE.INTERSTITIAL;

  const [phase, setPhase] = useState(isMultiDevice || solo ? PHASE.GUESSING : PHASE.INTERSTITIAL);
  const [guessText, setGuessText] = useState('');
  const [confirmOptOut, setConfirmOptOut] = useState(false);
  const [confirmEndGame, setConfirmEndGame] = useState(false);
  // Set when the host's end failed: the API leaves the game running, so they can try again. It
  // answers that End only, so a reload drops it: the game goes on with End Game on screen. A game
  // the server itself couldn't end is told again on the reload (game:end-failed), as it is left
  // for the host to end.
  const [endGameFailed, setEndGameFailed] = useState(false);
  // While the host's end is in flight: End Game waits, so a second tap sends no second end
  const [endingGame, setEndingGame] = useState(false);
  const endInFlight = useRef(false); // read at once, where endingGame waits for a render
  // Whether the end-game dialog is open, read when an end fails: the open dialog says so, and a
  // toast does when it is closed
  const endGameDialogOpen = useRef(false);
  // The toast that says an end failed with the dialog closed, which goes once the host tries again
  const endFailedToast = useRef(null);
  const toast = useToast();
  const inputRef = useRef(null);

  // ── Flavour wheel (Priority 14) ──
  const { guessInput, setGuessInput } = useGuessInputStore();
  // The node picked on the wheel, waiting for Submit Guess: { id, name, level, points, ... }
  const [pendingNode, setPendingNode] = useState(null);
  // The wheel for the game's taste level (Priority 10): Casual, Enthusiast or Expert
  const { tree: wheelTree, status: wheelStatus } = useWheelTree(
    bottle ? wheelDrinkOf(bottle.category) : null,
    config.tasteMode || null,
    { enabled: !!bottle },
  );
  const wheelReady = wheelStatus === 'ready' && wheelTree?.children?.length > 0;
  const useWheel = guessInput === 'wheel' && wheelReady;
  // In a competitive game a claimed note can't be found again: the wheel greys out the nodes the
  // claimed list names (by name only, so it shows nothing the list doesn't)
  const dimmedIds = useMemo(
    () => (config.gameMode === 'COMPETITIVE' && wheelTree ? claimedNodeIds(wheelTree, claimedNotes) : new Set()),
    [config.gameMode, wheelTree, claimedNotes],
  );
  // Each turn (a new round, or the phone passed on) starts with nothing picked and the wheel zoomed out
  const turnKey = `${currentRound}:${currentPlayer?.id || ''}`;
  useEffect(() => { setPendingNode(null); }, [turnKey]);

  useEffect(() => { loadTaxonomy(); }, [loadTaxonomy]);

  // Resync with the server on load (covers page refreshes mid-game)
  useEffect(() => { if (gameId) refreshState(gameId); }, [gameId, refreshState]);

  // Timer
  const timerDuration = config.roundTimer || 60;
  const { timeLeft, isWarning, isExpired, reset: resetCountdown } = useGameTimer(
    timerDuration,
    phase === PHASE.GUESSING,
    async () => {
      // Auto-skip on timer expiry — the server runs multi-device round timers itself
      if (isMultiDevice) return;
      const result = await skipTurn();
      if (result.success && !result.data?.gameEnded) {
        setPhase(turnStart);
        resetCountdown();
      }
    }
  );

  // A game found to be solo once its state loads (a reload mid-game) skips the pass of the phone
  useEffect(() => {
    if (!solo || phase !== PHASE.INTERSTITIAL) return;
    setPhase(PHASE.GUESSING);
    resetCountdown();
  }, [solo, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Multi-device: the server starts each round — go back to guessing when it does
  useEffect(() => {
    if (!isMultiDevice) return;
    setPhase(PHASE.GUESSING);
    resetCountdown();
  }, [isMultiDevice, currentRound]); // eslint-disable-line react-hooks/exhaustive-deps

  // Phase 3: when round results arrive, show feedback
  useEffect(() => {
    if (isMultiDevice && roundResults) setPhase(PHASE.FEEDBACK);
  }, [isMultiDevice, roundResults]);

  // Game ended → navigate to results
  useEffect(() => {
    if (status === 'ENDED') navigate(`/game/results/${gameId}`, { replace: true });
  }, [status, gameId, navigate]);

  // Taxonomy autocomplete debounce
  useEffect(() => {
    const timeout = setTimeout(() => {
      if (guessText.length >= 2) searchTaxonomy(guessText);
    }, 300);
    return () => clearTimeout(timeout);
  }, [guessText, searchTaxonomy]);

  // A typed guess, or (`node`) one picked on the wheel, sent with its node
  const handleGuess = async (node = null) => {
    const text = node ? node.name : guessText.trim();
    if (!text) return;
    const result = await submitGuess(text, node?.id || null);
    if (result.success) {
      setGuessText('');
      setPendingNode(null);
      // The last player to submit can receive the round reveal before their own ack
      const revealed = isMultiDevice && useGameStore.getState().roundResults;
      setPhase(isMultiDevice && !revealed ? PHASE.WAITING : PHASE.FEEDBACK);
    }
  };

  const handleEndGame = async () => {
    if (endInFlight.current) return;
    endInFlight.current = true;
    // A failure from the last try goes, so a new one is shown (and announced) afresh
    setEndGameFailed(false);
    setEndingGame(true);
    const result = await endGame();
    endInFlight.current = false;
    setEndingGame(false);
    if (result.success) return;
    // Closed (Cancel or Escape), the dialog can't say so, though opened again since it can
    if (endGameDialogOpen.current) setEndGameFailed(true);
    else endFailedToast.current = toast.error("The game couldn't be ended. Try again from End Game.");
  };

  const openEndGame = () => {
    setEndGameFailed(false); // a failure belongs to the dialog it was shown in
    // The dialog says how this try goes: the toast from a try before it would sit on it (outside its
    // focus trap), and then on the results
    toast.dismiss(endFailedToast.current);
    endGameDialogOpen.current = true;
    setConfirmEndGame(true);
  };

  // Stable, so the dialog's focus trap isn't set up afresh on each render
  const closeEndGame = useCallback(() => {
    endGameDialogOpen.current = false;
    setConfirmEndGame(false);
  }, []);

  const handleOptOut = async () => {
    await optOut();
    setConfirmOptOut(false);
    if (!isMultiDevice) setPhase(PHASE.FEEDBACK);
  };

  const handleNextTurn = async () => {
    if (isMultiDevice) {
      setPhase(PHASE.GUESSING);
      resetCountdown();
    } else {
      const result = await advanceToNextTurn();
      if (result.success && !result.data?.gameEnded) {
        setPhase(turnStart);
        resetCountdown();
      }
    }
  };

  const totalPlayers = players?.length || 0;
  const submittedCount = submittedPlayers?.length || 0;

  // ── Connection lost banner component ──
  const ConnectionBanner = connectionLost ? (
    <div className="bg-cin-red/20 border border-cin-red/40 rounded-lg p-3 mb-4">
      <p className="text-cin-red text-sm">Connection lost. Reconnecting...</p>
    </div>
  ) : null;

  // ── The server couldn't end the game itself (game:end-failed): the host ends it, the rest wait ──
  const endFailed = endFailedGameId === gameId ? endFailedNotice({ isHost }) : null;
  const EndFailedNotice = endFailed ? (
    <Card className="mb-4 border-cin-orange/30 text-center" role="status">
      <p className="text-cin-cream text-sm">{endFailed.message}</p>
      {endFailed.canEnd && (
        // Outline, not primary: on the guessing screen Submit Guess stays the one main action
        <Button variant="outline" className="w-full mt-3 !text-cin-red" onClick={openEndGame}>End Game</Button>
      )}
    </Card>
  ) : null;

  // ── End game confirmation modal ──
  const endGameDialog = confirmEndGame ? (
    <FocusTrap active onEscape={closeEndGame}>
      <div className="fixed inset-0 bg-cin-espresso/80 cin-overlay-center z-50 cin-overlay-pad" role="dialog" aria-modal="true" aria-labelledby="end-game-title">
        <Card className="w-full max-w-sm">
          <h3 id="end-game-title" className="text-cin-cream font-semibold text-lg mb-2">End Game?</h3>
          <p className="text-cin-muted text-sm mb-4">All players will see results based on current scores.</p>
          {endGameFailed && (
            <p className="text-cin-red text-sm mb-4" role="alert">The game couldn't be ended. Please try again.</p>
          )}
          <div className="flex gap-3">
            <Button variant="outline" className="flex-1" onClick={closeEndGame}>Cancel</Button>
            {/* aria-disabled, not disabled, while the end is pending: a disabled button would drop
                focus out of the dialog, and Tab would then walk on to the guess behind it */}
            <Button variant="primary" className="flex-1 !bg-cin-red aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
              onClick={handleEndGame} aria-disabled={endingGame}>
              {endingGame ? 'Ending…' : 'End Game'}
            </Button>
          </div>
        </Card>
      </div>
    </FocusTrap>
  ) : null;

  // ── Game paused overlay (Section 4.9: host disconnected) ──
  if (gamePaused) {
    return (
      <div className="min-h-full bg-cin-espresso flex items-center justify-center px-gutter">
        <Card className="text-center">
          <span className="text-4xl mb-4 block">⏸️</span>
          <h3 className="text-cin-cream text-lg font-bold mb-2">Game Paused</h3>
          <p className="text-cin-muted text-sm">The host has disconnected. Waiting for them to reconnect...</p>
          <p className="text-cin-muted text-xs mt-2">
            {endFailed ? endFailed.message : "Game will end if the host doesn't return within 2 minutes."}
          </p>
        </Card>
      </div>
    );
  }

  // ── Interstitial (pass-the-phone only) ──
  if (phase === PHASE.INTERSTITIAL && !isMultiDevice && !solo) {
    return (
      <div className="min-h-full bg-cin-espresso flex flex-col items-center justify-center px-gutter">
        <span className="text-5xl mb-6">📱</span>
        <h2 className="text-cin-cream text-xl font-bold mb-2">Pass the phone to</h2>
        <p className="text-cin-gold text-2xl font-bold mb-8">
          {currentPlayer?.displayName || currentPlayer?.name || 'Next Player'}
        </p>

        {claimedNotes.length > 0 && (
          <Card className="w-full max-w-sm mb-6">
            <p className="text-cin-muted text-xs uppercase tracking-wider mb-2">Claimed Notes ({claimedNotes.length})</p>
            <div className="flex flex-wrap gap-2">
              {claimedNotes.map((note, i) => <Pill key={i} variant="muted">{note}</Pill>)}
            </div>
          </Card>
        )}

        <p className="text-cin-muted text-sm mb-6">Round {currentRound} · {bottle?.name}</p>
        <Button variant="primary" className="w-full max-w-sm" onClick={() => { setPhase(PHASE.GUESSING); resetCountdown(); }}>
          I'm Ready
        </Button>
      </div>
    );
  }

  // ── Waiting for other players (multi-device, Phase 3) ──
  if (phase === PHASE.WAITING) {
    return (
      <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-8">
        {ConnectionBanner}
        <div className="text-center mt-12">
          <div className="animate-pulse text-5xl mb-6">⏳</div>
          <h2 className="text-cin-cream text-xl font-bold mb-2">Guess Submitted!</h2>
          <p className="text-cin-muted text-sm mb-6">Waiting for other players...</p>
          <div className="w-full max-w-xs mx-auto bg-cin-surface rounded-full h-3 mb-4">
            <div className="bg-cin-gold h-3 rounded-full transition-all duration-500"
              style={{ width: `${totalPlayers > 0 ? (submittedCount / totalPlayers) * 100 : 0}%` }} />
          </div>
          <p className="text-cin-muted text-sm">{submittedCount} / {totalPlayers} submitted</p>
          {disconnectedPlayers.length > 0 && (
            <p className="text-cin-orange text-xs mt-4">
              {disconnectedPlayers.length} player{disconnectedPlayers.length !== 1 ? 's' : ''} disconnected
            </p>
          )}
        </div>
      </div>
    );
  }

  // ── Feedback phase ──
  if (phase === PHASE.FEEDBACK) {
    const result = isMultiDevice ? roundResults : lastGuessResult;
    const myResult = result?.myResult || result;
    return (
      <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-8">
        {ConnectionBanner}
        <div className="text-center mt-8">
          <p className="text-cin-muted text-sm mb-2">Round {currentRound}</p>

          {myResult && (
            <Card className={`mb-4 border-${myResult.correct ? 'cin-green' : 'cin-red'}/30`}>
              <span className="text-3xl">{myResult.correct ? '✅' : '❌'}</span>
              <p className="text-cin-cream text-lg font-bold mt-2">{myResult.correct ? 'Correct!' : 'Wrong'}</p>
              <p className="text-cin-muted text-sm">
                {myResult.correct ? `+${myResult.points} points` : `${myResult.points} points`}
              </p>
              {myResult.precisionTip && (
                <p className="text-cin-gold text-xs mt-2">{myResult.precisionTip}</p>
              )}
            </Card>
          )}

          {result?.roundClaimedNotes?.length > 0 && (
            <Card className="mb-4">
              <p className="text-cin-muted text-xs uppercase tracking-wider mb-2">Claimed This Round</p>
              <div className="flex flex-wrap gap-2 justify-center">
                {result.roundClaimedNotes.map((note, i) => <Pill key={i} variant="success">{note}</Pill>)}
              </div>
            </Card>
          )}

          {/* Alone, the player has their score, with no rank */}
          {solo && (
            <p className="text-cin-muted text-sm mb-4">Your score: <span className="text-cin-cream font-bold">{Object.values(scores)[0] ?? 0}</span></p>
          )}

          {config.scoreboardVisible && !solo && (
            <Card className="mb-4">
              <p className="text-cin-muted text-xs uppercase tracking-wider mb-2">Scoreboard</p>
              {Object.entries(scores).sort(([, a], [, b]) => b - a).map(([name, score], i) => (
                <div key={name} className="flex items-center justify-between py-1">
                  <span className="text-cin-text text-sm">{i + 1}. {name}</span>
                  <span className="text-cin-cream font-bold">{score}</span>
                </div>
              ))}
            </Card>
          )}

          {/* No next round comes once the server has failed to end the game */}
          {endFailed ? EndFailedNotice : isMultiDevice ? (
            <p className="text-cin-muted text-sm">Next round starting soon…</p>
          ) : (
            <Button variant="primary" className="w-full" onClick={handleNextTurn}>{solo ? 'Next Round' : 'Next Turn'}</Button>
          )}
        </div>
        {endGameDialog}
      </div>
    );
  }

  // ── Guessing phase ──
  return (
    <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-8">
      {ConnectionBanner}
      {EndFailedNotice}

      {/* Round & timer header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <p className="text-cin-muted text-xs">Round {currentRound}</p>
          {!isMultiDevice && !solo && currentPlayer && (
            <p className="text-cin-cream text-sm font-medium">
              {currentPlayer.displayName || currentPlayer.name}'s turn
            </p>
          )}
        </div>
        <div className={`text-2xl font-display font-extrabold tabular-nums ${isWarning ? 'text-cin-red animate-pulse' : 'text-cin-cream'}`}>
          {timeLeft}s
        </div>
      </div>

      {/* Timer bar */}
      <div className="w-full bg-cin-surface rounded-full h-2 mb-6">
        <div className={`h-2 rounded-full transition-all duration-1000 ${isWarning ? 'bg-cin-red' : 'bg-cin-gold'}`}
          style={{ width: `${(timeLeft / timerDuration) * 100}%` }} />
      </div>

      {/* Claimed notes */}
      {claimedNotes.length > 0 && (
        <div className="mb-4">
          <p className="text-cin-muted text-xs mb-2">{solo ? 'Found' : 'Claimed'} ({claimedNotes.length})</p>
          <div className="flex flex-wrap gap-1">
            {claimedNotes.map((note, i) => <Pill key={i} variant="muted" size="sm">{note}</Pill>)}
          </div>
        </div>
      )}

      {bottle && (
        <p className="text-cin-muted text-xs mb-4">{bottle.name} · {noteRange ? `${noteRange.low}–${noteRange.high}` : 'several'} notes to find</p>
      )}

      {/* Wheel | Type (the wheel once its tree is here: with none, typing is the way to guess) */}
      {wheelReady && <GuessInputSwitch value={guessInput} onChange={setGuessInput} />}

      {/* Flavour wheel: pick a group (1 pt) or a note (2 pts), then Submit Guess */}
      {useWheel && (
        <div className="mb-4">
          <LazyFlavourWheel
            key={turnKey}
            tree={wheelTree}
            variant="picker"
            selectedId={pendingNode?.id || null}
            dimmedIds={dimmedIds}
            onSelect={setPendingNode}
            fallbackAction={{ label: 'Guess by typing', onClick: () => setGuessInput('type') }}
          />
          {/* Pinned to the bottom of the scroll area, so it stays above the keyboard while the player types */}
          <div data-bottom-bar className="sticky bottom-0 z-20 -mx-gutter px-gutter pt-3 pb-4 mt-3 bg-cin-espresso/95 backdrop-blur border-t border-cin-border">
            <p className="text-sm text-center mb-2 min-h-[1.25rem]" aria-live="polite">
              {pendingNode
                ? <span className="text-cin-cream font-medium">{pendingNode.name} · {pendingNode.points} {pendingNode.points === 1 ? 'pt' : 'pts'}</span>
                : <span className="text-cin-muted">Tap a flavour group or a specific note</span>}
            </p>
            <Button variant="primary" className="w-full" onClick={() => handleGuess(pendingNode)}
              disabled={!pendingNode || isLoading}>Submit Guess</Button>
          </div>
        </div>
      )}

      {/* Guess input with taxonomy autocomplete */}
      {!useWheel && (
      <Card className="mb-4">
        <Input ref={inputRef} placeholder="Type a tasting note..." value={guessText}
          onChange={(e) => setGuessText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleGuess()} autoFocus />

        {taxonomySuggestions.length > 0 && (
          <div className="mt-2 max-h-40 overflow-y-auto">
            {taxonomySuggestions.map((s, i) => (
              <button key={i} className="min-h-[44px] w-full text-left px-3 py-2 text-cin-text text-sm hover:bg-cin-surface rounded"
                onClick={() => { setGuessText(s.name); inputRef.current?.focus(); }}>
                <span>{s.name}</span>
                {s.isSpecific && <span className="text-cin-gold text-xs ml-2">+bonus</span>}
              </button>
            ))}
          </div>
        )}

        <Button variant="primary" className="w-full mt-3" onClick={() => handleGuess()}
          disabled={!guessText.trim() || isLoading}>Submit Guess</Button>
      </Card>
      )}

      {/* Opt-out: alone, the player ends the game instead */}
      {solo ? null : !confirmOptOut ? (
        <button className="w-full min-h-[44px] text-cin-muted text-sm py-2" onClick={() => setConfirmOptOut(true)}>
          Opt Out (lock score)
        </button>
      ) : (
        <Card className="border-cin-red/30">
          <p className="text-cin-cream text-sm mb-3">Are you sure? Your score will be locked and you can't rejoin.</p>
          <div className="flex gap-3">
            <Button variant="outline" className="flex-1" onClick={() => setConfirmOptOut(false)}>Cancel</Button>
            <Button variant="primary" className="flex-1 !bg-cin-red" onClick={handleOptOut}>Opt Out</Button>
          </div>
        </Card>
      )}

      {/* Host end game (the notice offers it once the server has failed to end the game) */}
      {isHost && !endFailed?.canEnd && (
        <button className="w-full min-h-[44px] text-cin-red text-xs mt-4 py-2" onClick={openEndGame}>
          End Game
        </button>
      )}

      {endGameDialog}

      {error && <p className="text-cin-red text-sm text-center mt-4">{error}</p>}
    </div>
  );
}
