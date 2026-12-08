/**
 * A pass-the-phone game played on this device with no connection (#68). The OfflineGameEngine scores
 * each guess against the bottle saved on the device; once the game ends it is kept on the device
 * (saveOfflineGame) and syncs to the server when the device is back online (useOfflineSync).
 *
 * Until then the device keeps the game in progress (#74) as each turn ends, so a reload or the app
 * closing doesn't lose it: the host is offered it again (OfflineGameInProgress), and it carries on
 * with the next turn.
 *
 * Unlike a game on the server, it has no guess timer: a sync replays guesses and opt-outs only, so a
 * turn the timer skipped couldn't be sent.
 *
 * A solo game (#97) has no one to pass the phone to: each round goes from the guess to its result
 * and on to the next round, with the notes found so far on screen, and no scoreboard rank.
 *
 * Priority 14: guesses can be picked on the flavour wheel here too, from the wheel saved on the
 * device with the bottle (offlineGame.js cacheWheel). The engine scores a pick by its node, as the
 * server does, and the sync sends the node with the guess.
 */

import { useState, useReducer, useCallback, useEffect, useRef, useMemo } from 'react';
import { Button, Card, Input, Pill } from '../../components/ui';
import FocusTrap from '../../components/ui/FocusTrap';
import { saveOfflineGame, keepGameInProgress, discardGameInProgress } from '../../utils/offlineGame';
import {
  offlineGameRecord, gameInProgress, isSoloOfflineGame, foundNotes,
} from '../../utils/offlinePlay';
import useGuessInputStore from '../../context/guessInputStore';
import useWheelTree from '../../hooks/useWheelTree';
import LazyFlavourWheel from '../../components/wheel/LazyFlavourWheel';
import { claimedNodeIds, wheelDrinkOf, wheelPick } from '../../utils/wheelTree';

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
  INTERSTITIAL: 'interstitial',
  GUESSING: 'guessing',
  FEEDBACK: 'feedback',
  ENDED: 'ended',
};

// The longest guess the server takes: a sync with a longer one is refused, the whole game with it
const MAX_GUESS_LENGTH = 200;

const OFFLINE_NOTE = "You're offline: this game is played on this device, and added to your history once you're back online.";
const NOT_KEPT_NOTE = "This game couldn't be kept on this device as it stands: if the app closes, it can't be resumed.";

export default function OfflineGamePlay({ game, hostId, showScores, onDone }) {
  const solo = isSoloOfflineGame(game);
  // Where a turn starts: the phone passed to its player, or for a solo game, the guess
  const turnStart = solo ? PHASE.GUESSING : PHASE.INTERSTITIAL;
  const [phase, setPhase] = useState(turnStart);
  const [guessText, setGuessText] = useState('');
  const [lastResult, setLastResult] = useState(null);
  const [confirmOptOut, setConfirmOptOut] = useState(false);
  const [confirmEndGame, setConfirmEndGame] = useState(false);
  // How keeping the ended game went: 'saved', 'nothing' (no turn was taken) or 'failed'
  const [kept, setKept] = useState(null);
  // Whether the device failed to keep the game in progress as the last turn ended
  const [keepFailed, setKeepFailed] = useState(false);
  // The engine changes in place, so each move it makes renders the page again
  const [moves, engineMoved] = useReducer((n) => n + 1, 0);

  // ── Flavour wheel (Priority 14), from the copy kept on the device ──
  const { guessInput, setGuessInput } = useGuessInputStore();
  const [pendingNode, setPendingNode] = useState(null);
  const { tree: wheelTree, status: wheelStatus } = useWheelTree(
    game.bottle ? wheelDrinkOf(game.bottle.category) : null, game.config?.tasteMode || null, { enabled: !!game.bottle },
  );
  const wheelReady = wheelStatus === 'ready' && wheelTree?.children?.length > 0;
  const useWheel = guessInput === 'wheel' && wheelReady;

  // Each write to the device waits for the one before: one begun later could otherwise land first,
  // and keep an older turn, or keep the game in progress after it was saved as ended
  const lastWrite = useRef(Promise.resolve());
  const write = (save) => {
    lastWrite.current = lastWrite.current.then(save, save);
    return lastWrite.current;
  };

  // Keep the game as it stands, at the start of a turn. A write that fails doesn't stop the game:
  // the host is told it can't be resumed until a later turn's write succeeds
  const keepTurn = () => {
    const snapshot = gameInProgress(game, { hostId, showScores });
    write(() => keepGameInProgress(snapshot)).then(() => setKeepFailed(false), () => setKeepFailed(true));
  };

  // Kept as it starts (or is resumed), so it is offered again even if no turn ends before a reload
  useEffect(keepTurn, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the ended game to sync, in place of the game in progress it was
  const finish = async () => {
    const record = offlineGameRecord(game, hostId);
    if (!record) {
      // Nothing to sync, nor to resume. If the device fails to forget it, it is offered again: harmless,
      // as no turn was taken
      await write(() => discardGameInProgress(hostId)).catch(() => {});
      setKept('nothing');
      return;
    }
    try {
      await write(() => saveOfflineGame(record));
      setKept('saved');
    } catch {
      setKept('failed');
    }
  };

  const endGame = () => {
    setConfirmEndGame(false);
    setPhase(PHASE.ENDED);
    finish();
  };

  // The turn just played is over: the game moves to the next active player's turn and is kept as it
  // stands, or, once its rounds are up or everyone opted out, ends and is kept to sync. False then.
  const turnOver = () => {
    if (game.advanceTurn()) {
      keepTurn();
      return true;
    }
    finish();
    return false;
  };

  // A typed guess, or (`node`) one picked on the wheel, scored by its node
  const handleGuess = (node = null) => {
    const text = node ? node.name : guessText.trim();
    if (!text) return;
    setLastResult(game.submitGuess(text, node && wheelPick(wheelTree, node.id)));
    setGuessText('');
    setPendingNode(null);
    // Over as soon as it is guessed, so the device keeps the guess even if the app closes on its result
    turnOver();
    setPhase(PHASE.FEEDBACK);
  };

  // From a guess's result, to the next player's turn or the end of the game
  const nextTurn = () => {
    engineMoved();
    setPhase(game.status === 'ENDED' ? PHASE.ENDED : turnStart);
  };

  const handleOptOut = () => {
    game.optOut();
    setConfirmOptOut(false);
    engineMoved();
    setPhase(turnOver() ? turnStart : PHASE.ENDED);
  };

  // Stable, so the dialog's focus trap isn't set up afresh on each render
  const closeEndGame = useCallback(() => setConfirmEndGame(false), []);

  const player = game.currentPlayer;
  const found = foundNotes(game);
  // The notes a solo game has found are on screen: the wheel greys out the nodes they name, no more
  const foundKey = found.join('|');
  const dimmedIds = useMemo(
    () => (solo && wheelTree ? claimedNodeIds(wheelTree, found) : new Set()),
    [solo, wheelTree, foundKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const notKept = keepFailed && <p className="text-cin-red text-xs text-center my-3 max-w-sm mx-auto" role="status">{NOT_KEPT_NOTE}</p>;

  if (phase === PHASE.ENDED) {
    const { players } = game.getResults();
    return (
      <div className="min-h-full bg-cin-espresso px-gutter pt-8 pb-8">
        <h2 className="text-cin-cream text-xl font-bold text-center mb-2">Game Over</h2>
        <p className="text-cin-muted text-sm text-center mb-6" role="status">
          {kept === 'saved' && "Saved on this device. It's added to your history once you're back online."}
          {kept === 'nothing' && 'No one took a turn, so there is nothing to add to your history.'}
          {kept === 'failed' && "This game couldn't be saved on this device, so it won't be added to your history."}
        </p>
        {solo && (
          <p className="text-cin-cream text-lg font-bold text-center mb-4">
            You found {found.length} of {game.bottle?.tastingNotes?.length || 0} notes
          </p>
        )}
        <Card className="mb-6">
          <ol className="space-y-1">
            {players.map((p) => (
              <li key={p.order} className="flex items-center justify-between py-1">
                <span className="text-cin-text text-sm">{p.name}</span>
                <span className="text-cin-cream font-bold">{p.score}</span>
              </li>
            ))}
          </ol>
        </Card>
        <Button variant="primary" className="w-full" onClick={onDone}>Done</Button>
      </div>
    );
  }

  if (phase === PHASE.INTERSTITIAL) {
    return (
      <div className="min-h-full bg-cin-espresso flex flex-col items-center justify-center px-gutter">
        <span className="text-5xl mb-6">📱</span>
        <h2 className="text-cin-cream text-xl font-bold mb-2">Pass the phone to</h2>
        <p className="text-cin-gold text-2xl font-bold mb-8">{player?.name}</p>
        <p className="text-cin-muted text-sm mb-2">Round {game.round} · {game.bottle?.name}</p>
        <p className="text-cin-muted text-xs text-center mb-6 max-w-sm">{OFFLINE_NOTE}</p>
        {notKept}
        <Button variant="primary" className="w-full max-w-sm" onClick={() => setPhase(PHASE.GUESSING)}>
          I'm Ready
        </Button>
      </div>
    );
  }

  if (phase === PHASE.FEEDBACK) {
    return (
      <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-8">
        <div className="text-center mt-8">
          <p className="text-cin-muted text-sm mb-2">Round {lastResult?.round}</p>
          {lastResult && (
            <Card className="mb-4">
              <span className="text-3xl">{lastResult.isCorrect ? '✅' : '❌'}</span>
              <p className="text-cin-cream text-lg font-bold mt-2">{lastResult.isCorrect ? 'Correct!' : 'Wrong'}</p>
              <p className="text-cin-muted text-sm">
                {lastResult.isCorrect ? `+${lastResult.points} points` : `${lastResult.points} points`}
              </p>
            </Card>
          )}
          {/* Alone, the player has their score, with no rank */}
          {solo && (
            <p className="text-cin-muted text-sm mb-4">Your score: <span className="text-cin-cream font-bold">{player?.score ?? 0}</span></p>
          )}
          {showScores && !solo && (
            <Card className="mb-4">
              <p className="text-cin-muted text-xs uppercase tracking-wider mb-2">Scoreboard</p>
              {game.getResults().players.map((p, i) => (
                <div key={p.order} className="flex items-center justify-between py-1">
                  <span className="text-cin-text text-sm">{i + 1}. {p.name}</span>
                  <span className="text-cin-cream font-bold">{p.score}</span>
                </div>
              ))}
            </Card>
          )}
          {notKept}
          <Button variant="primary" className="w-full" onClick={nextTurn}>{solo ? 'Next Round' : 'Next Turn'}</Button>
        </div>
      </div>
    );
  }

  // ── Guessing ──
  return (
    <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-8">
      <div className="mb-4">
        <p className="text-cin-muted text-xs">Round {game.round} · Offline</p>
        {!solo && <p className="text-cin-cream text-sm font-medium">{player?.name}'s turn</p>}
      </div>
      {/* With no pass of the phone, the note that the game is offline is here */}
      {solo && <p className="text-cin-muted text-xs mb-4">{OFFLINE_NOTE}</p>}
      {notKept}

      {solo && found.length > 0 && (
        <div className="mb-4">
          <p className="text-cin-muted text-xs mb-2">Found ({found.length})</p>
          <div className="flex flex-wrap gap-1">
            {found.map((note) => <Pill key={note} color="muted">{note}</Pill>)}
          </div>
        </div>
      )}

      {game.bottle && (
        <p className="text-cin-muted text-xs mb-4">
          {game.bottle.name} · {game.bottle.noteRange ? `${game.bottle.noteRange.low}–${game.bottle.noteRange.high}` : 'several'} notes to find
        </p>
      )}

      {wheelReady && <GuessInputSwitch value={guessInput} onChange={setGuessInput} />}

      {useWheel && (
        <div className="mb-4">
          {/* A fresh wheel each turn: nothing picked, zoomed out */}
          <LazyFlavourWheel
            key={moves}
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
            <Button variant="primary" className="w-full" onClick={() => handleGuess(pendingNode)} disabled={!pendingNode}>
              Submit Guess
            </Button>
          </div>
        </div>
      )}

      {!useWheel && (
      <Card className="mb-4">
        <Input placeholder="Type a tasting note..." value={guessText} maxLength={MAX_GUESS_LENGTH}
          onChange={(e) => setGuessText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleGuess()} autoFocus />
        <Button variant="primary" className="w-full mt-3" onClick={() => handleGuess()} disabled={!guessText.trim()}>
          Submit Guess
        </Button>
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

      {/* The host holds the phone for every turn, so End Game is on each */}
      <button className="w-full min-h-[44px] text-cin-red text-xs mt-4 py-2" onClick={() => setConfirmEndGame(true)}>
        End Game
      </button>

      {confirmEndGame && (
        <FocusTrap active onEscape={closeEndGame}>
          <div className="fixed inset-0 bg-cin-espresso/80 cin-overlay-center z-50 cin-overlay-pad" role="dialog" aria-modal="true" aria-labelledby="offline-end-game-title">
            <Card className="w-full max-w-sm">
              <h3 id="offline-end-game-title" className="text-cin-cream font-semibold text-lg mb-2">End Game?</h3>
              <p className="text-cin-muted text-sm mb-4">The game ends with the scores as they are now.</p>
              <div className="flex gap-3">
                <Button variant="outline" className="flex-1" onClick={closeEndGame}>Cancel</Button>
                <Button variant="primary" className="flex-1 !bg-cin-red" onClick={endGame}>End Game</Button>
              </div>
            </Card>
          </div>
        </FocusTrap>
      )}
    </div>
  );
}
