/**
 * Game Store — Phase 3 Updated
 * Spec ref: Section 3, 4
 *
 * Changes from Phase 2:
 * - Multi-device/remote game support via WebSocket
 * - Simultaneous round orchestration + delayed reveal (Section 4.6)
 * - Disconnection handling (Section 4.9)
 * - Cellar Club tag for games (Section 5.4)
 * - WebSocket event handlers for real-time state sync
 */

import { create } from 'zustand';
import { games as gamesApi, scan as scanApi } from '../services/api';
import socketService from '../services/socketService';
import useAuthStore from './authStore';
import { afterEndFailed } from '../utils/gameEnd';
import { defaultGameSetup } from '../utils/gameLimits';
import { appSettings } from './appConfigStore';
import { isNoConnection } from '../utils/offlinePlay';
import { toStatus } from '../utils/gameStatus';
import { SOLO_MODE, gameTypeOf } from '../utils/soloGame';
import { track } from '../services/analytics';
import { TREE_DRINKS } from '../utils/wheelTree';
import { VISIBILITY, visibilityFor } from '../utils/openGames';

// ─── Backend → UI normalisers ───

function toGuessResult(r) {
  if (!r) return null;
  return {
    ...r,
    correct: r.isCorrect,
    points: r.pointsAwarded,
    roundClaimedNotes: r.matchedNote?.note ? [r.matchedNote.note] : r.matchedNote ? [r.matchedNote] : [],
  };
}

// Applies GET /games/:id/state ({ game, bottle, noteRange, currentTurn, claimedNotes, players })
function fromGameState(state, prevConfig) {
  const { game, players = [] } = state;
  const userId = useAuthStore.getState().user?.id;
  return {
    gameId: game.id,
    gameCode: game.gameCode,
    status: toStatus(game.status),
    isHost: game.hostId === userId,
    currentRound: game.currentRound || 1,
    bottle: state.bottle,
    noteRange: state.noteRange,
    claimedNotes: state.claimedNotes || [],
    players: players.map((p) => ({ ...p, isHost: p.userId === game.hostId, isGuest: p.type === 'guest' })),
    scores: Object.fromEntries(players.map((p) => [p.displayName, p.totalScore])),
    currentPlayer: state.currentTurn
      ? { id: state.currentTurn.playerId, displayName: state.currentTurn.displayName, type: state.currentTurn.type }
      : null,
    config: {
      ...prevConfig,
      multiplayerType: game.multiplayerType,
      gameMode: game.mode,
      roundTimer: game.roundTimerSecs,
      maxRounds: game.maxRounds,
      optOutTiming: game.optOutTiming,
      scoreboardVisible: game.scoreboardVisible,
      tasteMode: game.tasteMode || prevConfig?.tasteMode || 'CASUAL',
    },
  };
}

// Maps GET /games/:id/results onto the shape GameResultsPage renders
function toResults(r) {
  return {
    ...r,
    leaderboard: (r.leaderboard || []).map((p) => ({ ...p, score: p.totalScore })),
    tastingNotes: (r.noteReveal || []).map((n) => ({ ...n, category: n.genericNote, correct: n.guessed })),
    playerBreakdowns: (r.leaderboard || []).map((p) => ({
      userId: p.userId || p.displayName,
      displayName: p.displayName,
      correct: p.correctCount,
      wrong: p.guessCount - p.correctCount,
      precisionBonus: (p.guesses || []).filter((g) => g.isCorrect && g.isSpecific).length,
    })),
    clubId: r.game?.cellarClubId || null,
  };
}

const errorMessage = (err, fallback) => err?.response?.data?.error || err?.message || fallback;

/**
 * Fetches the game's state from the server and applies it to the store, unless `accept` turns it
 * down. Returns the state and whether it was applied; throws when the state can't be fetched.
 */
async function applyServerState(set, gameId, accept = () => true) {
  const state = await gamesApi.getState(gameId);
  const applied = accept(state);
  if (applied) set((s) => fromGameState(state, s.config));
  return { state, applied };
}

const isEnded = (state) => toStatus(state.game.status) === 'ENDED';

const useGameStore = create((set, get) => ({
  // ── Game config ──
  config: {
    multiplayerType: 'PASS_THE_PHONE', // 'PASS_THE_PHONE' | 'MULTI_DEVICE' | 'REMOTE'
    gameMode: 'PARALLEL',
    // Game setup brings these inside the limits the API serves, once it has them
    ...defaultGameSetup(),
    optOutTiming: 'START_OF_ROUND',
    scoreboardVisible: true,
    // Priority 10: how much of the flavour taxonomy the wheel and autocomplete offer
    tasteMode: 'CASUAL', // 'CASUAL' | 'ENTHUSIAST' | 'EXPERT'
    cellarClubId: null, // Phase 3: tag game to club
    // Who can find the game to join it: utils/openGames.js
    visibility: VISIBILITY.PRIVATE,
  },
  guestPlayerNames: [],

  // ── Game state ──
  status: null, gameId: null, gameCode: null,
  bottle: null, noteRange: null, isHost: false,

  // ── Players ──
  players: [], currentPlayer: null, currentRound: 1, turnOrder: [],

  // ── Gameplay ──
  claimedNotes: [], scores: {},
  lastGuessResult: null,
  roundResults: null, // Phase 3: delayed reveal for multi-device

  // ── Multi-device state (Phase 3) ──
  submittedPlayers: [],
  waitingForResults: false,
  disconnectedPlayers: [],
  gamePaused: false,
  countedGameId: null, // the finished game analytics has counted
  endFailedGameId: null, // the game the server couldn't end itself: its host has to (game:end-failed)

  // ── Taxonomy ──
  taxonomySuggestions: [],

  // ── UI state ──
  isLoading: false, error: null,

  // ── Config actions ──
  updateConfig: (updates) => set((s) => ({ config: { ...s.config, ...updates } })),
  addGuestPlayer: (name) => set((s) => ({ guestPlayerNames: [...s.guestPlayerNames, name] })),
  // Guest names are unique on setup (the page refuses a duplicate), so the name picks out the guest
  removeGuestPlayer: (name) => set((s) => ({ guestPlayerNames: s.guestPlayerNames.filter((n) => n !== name) })),
  setBottle: (bottle, noteRange) => set({ bottle, noteRange }),
  setCellarClubTag: (clubId) => set((s) => ({ config: { ...s.config, cellarClubId: clubId } })),

  // ── Load / refresh authoritative state from the backend ──
  refreshState: async (gameId = get().gameId) => {
    if (!gameId) return { success: false };
    try {
      const { state } = await applyServerState(set, gameId);
      return { success: true, data: state };
    } catch (err) {
      set({ error: errorMessage(err, 'Failed to load game') });
      return { success: false };
    }
  },

  // ── Create game ──
  // A `solo` game (#97) is a pass-the-phone game with only the host: no guests, and no club, which
  // the server refuses for one. `club` is the club the game is tagged to, if any: a game listed for
  // its members needs one with a season running
  createGame: async (bottleId, { clubId, club = null, solo = false } = {}) => {
    set({ isLoading: true, error: null });
    try {
      const { config, guestPlayerNames } = get();
      const cellarClubId = solo ? null : clubId || config.cellarClubId;
      const visibility = visibilityFor(config.visibility, { multiplayerType: config.multiplayerType, club: cellarClubId ? club : null });
      const payload = {
        bottleId,
        multiplayerType: solo ? 'PASS_THE_PHONE' : config.multiplayerType,
        mode: solo ? SOLO_MODE : config.gameMode,
        roundTimerSecs: config.roundTimer,
        maxRounds: config.maxRounds,
        optOutTiming: config.optOutTiming,
        scoreboardVisible: config.scoreboardVisible,
        tasteMode: config.tasteMode,
        ...(cellarClubId ? { cellarClubId } : {}),
        ...(visibility !== VISIBILITY.PRIVATE ? { visibility } : {}),
        ...(config.multiplayerType === 'PASS_THE_PHONE' && !solo ? { guestPlayerNames } : {}),
      };
      const game = await gamesApi.create(payload);
      set({ gameId: game.id, gameCode: game.gameCode, status: 'LOBBY', isHost: true, noteRange: game.noteRange });
      await get().refreshState(game.id);
      set({ isLoading: false });
      return { success: true, data: game };
    } catch (err) {
      const error = errorMessage(err, 'Failed to create game');
      set({ error, isLoading: false });
      // With no connection, a pass-the-phone game can be played on the device instead (#68)
      return { success: false, error, noConnection: isNoConnection(err) };
    }
  },

  // ── Join game (Phase 3: multi-device/remote) ──
  joinGame: async (gameCode) => {
    set({ isLoading: true, error: null });
    try {
      const game = await gamesApi.join({ gameCode });
      set({ gameId: game.id, gameCode: game.gameCode, status: 'LOBBY', isHost: false });
      await get().refreshState(game.id);
      set({ isLoading: false });
      return { success: true, data: game };
    } catch (err) {
      const error = errorMessage(err, 'Invalid game code');
      set({ error, isLoading: false });
      return { success: false, error };
    }
  },

  // ── Start game ──
  // Multi-device/remote games start over the socket so the server can run the rounds.
  startGame: async () => {
    set({ isLoading: true, error: null });
    try {
      const { gameId, config } = get();
      if (config.multiplayerType !== 'PASS_THE_PHONE') {
        await socketService.startGame(gameId);
      } else {
        await gamesApi.start(gameId);
      }
      await get().refreshState(gameId);
      set({ status: 'IN_PROGRESS', isLoading: false });
      return { success: true };
    } catch (err) {
      set({ error: errorMessage(err, 'Failed to start'), isLoading: false });
      return { success: false };
    }
  },

  // Pass-the-phone: the host's device plays every turn, so guests are identified explicitly
  _turnIdentity: () => {
    const { currentPlayer } = get();
    return currentPlayer?.type === 'guest'
      ? { isGuest: true, guestPlayerId: currentPlayer.id }
      : { isGuest: false };
  },

  // ── Submit guess ──
  // `flavourNodeId`: the node a guess picked on the flavour wheel is (Priority 14); none when typed
  submitGuess: async (guessText, flavourNodeId = null) => {
    set({ isLoading: true, error: null });
    try {
      const { gameId, config } = get();
      if (config.multiplayerType !== 'PASS_THE_PHONE') {
        const result = await socketService.submitGuess(gameId, guessText, flavourNodeId);
        // The reveal may already have arrived if this was the last submission of the round
        set((s) => ({
          lastGuessResult: toGuessResult(result),
          waitingForResults: !s.roundResults,
          roundResults: s.roundResults ? { ...s.roundResults, myResult: s.roundResults.myResult || toGuessResult(result) } : null,
          isLoading: false,
        }));
        return { success: true, data: result };
      }
      const result = await gamesApi.submitGuess(gameId, {
        guessText, ...(flavourNodeId && { flavourNodeId }), ...get()._turnIdentity(),
      });
      set({ lastGuessResult: toGuessResult(result), isLoading: false });
      await get().refreshState(gameId);
      return { success: true, data: result };
    } catch (err) {
      set({ error: errorMessage(err, 'Failed to submit'), isLoading: false });
      return { success: false };
    }
  },

  optOut: async () => {
    try {
      const { gameId, config } = get();
      if (config.multiplayerType !== 'PASS_THE_PHONE') {
        await socketService.optOut(gameId);
        return { success: true };
      }
      await gamesApi.optOut(gameId, get()._turnIdentity());
      await get().refreshState(gameId);
      return { success: true };
    } catch (err) { return { success: false, error: errorMessage(err) }; }
  },

  // Pass-the-phone: move to the next player's turn (or next round)
  advanceToNextTurn: async () => {
    try {
      const { gameId } = get();
      const result = await gamesApi.advance(gameId);
      // advance returns the completed game when an end condition is hit
      if (result.status === 'COMPLETED') {
        set({ status: 'ENDED', lastGuessResult: null });
        return { success: true, data: { gameEnded: true } };
      }
      set({ lastGuessResult: null });
      await get().refreshState(gameId);
      return { success: true, data: { ...result, gameEnded: false } };
    } catch (err) { return { success: false, error: errorMessage(err) }; }
  },

  // Pass-the-phone: turn timer ran out — record a 0-point skip, then advance
  skipTurn: async () => {
    const { gameId, currentPlayer } = get();
    try {
      await gamesApi.autoSkip(gameId, currentPlayer?.type === 'guest'
        ? { isGuest: true, guestPlayerId: currentPlayer.id }
        : { playerId: currentPlayer?.id });
    } catch { /* still advance — the skip record is non-critical */ }
    return get().advanceToNextTurn();
  },

  endGame: async () => {
    const { gameId } = get();
    try {
      // REST end also broadcasts game:ended to multi-device players
      await gamesApi.endGame(gameId);
      set({ status: 'ENDED' });
      return { success: true };
    } catch (err) {
      // The end may have reached the API with its answer lost on the way back, or the game may
      // have ended already (the API then answers 400 "Game is not in progress"): ask the game itself
      try {
        const { applied } = await applyServerState(set, gameId, isEnded);
        if (applied) return { success: true };
      } catch { /* still unknown: the host can try again */ }
      return { success: false, error: errorMessage(err) };
    }
  },

  loadResults: async (gameId = get().gameId) => {
    try {
      const results = toResults(await gamesApi.results(gameId));
      get()._countGame(gameId, results);
      return { success: true, data: results };
    }
    catch (err) { return { success: false, error: errorMessage(err) }; }
  },

  // Counts a game once, as its results first show after it was played here (not when they are opened
  // from history), and on its host's device only, or a game of four would count as four. One that
  // expired or was abandoned shows as ENDED too, but wasn't played to its end
  _countGame: (gameId, { game, leaderboard }) => {
    const s = get();
    if (s.gameId !== gameId || s.status !== 'ENDED' || !s.isHost || s.countedGameId === gameId) return;
    if (game?.status !== 'COMPLETED') return;
    set({ countedGameId: gameId });
    track('game_played', { game_type: gameTypeOf(game.multiplayerType, leaderboard.length) });
  },

  // ── Taxonomy ──
  loadTaxonomy: async () => { /* suggestions are fetched on demand by searchTaxonomy */ },
  searchTaxonomy: async (query) => {
    if (!query || query.length < 2) { set({ taxonomySuggestions: [] }); return; }
    try {
      // Priority 10: the bottle's drink's tree, at the game's taste level (every drink's for one with
      // no tree of its own)
      const { bottle, config } = get();
      const drinkType = TREE_DRINKS.includes(bottle?.category) ? bottle.category : undefined;
      const results = await scanApi.taxonomySearch({ q: query, ...(drinkType && { drinkType }), ...(config.tasteMode && { mode: config.tasteMode }) });
      set({ taxonomySuggestions: (results || []).map((n) => ({ ...n, isSpecific: !n.isGeneric })) });
    } catch { set({ taxonomySuggestions: [] }); }
  },

  // ── Phase 3: WebSocket event handlers (wired up by useMultiDeviceGame) ──
  // Payloads follow the server events in cincin_backend/src/config/socketServer.js
  handleGameStarted: () => set({ status: 'IN_PROGRESS' }),
  handleRoundStart: (data) => set((s) => ({
    currentRound: data.roundNumber,
    claimedNotes: data.claimedNotes || s.claimedNotes,
    config: data.timerSecs ? { ...s.config, roundTimer: data.timerSecs } : s.config,
    submittedPlayers: [], waitingForResults: false, roundResults: null, lastGuessResult: null,
  })),
  handlePlayerSubmitted: (data) => set((s) => ({
    submittedPlayers: s.submittedPlayers.includes(data.userId) ? s.submittedPlayers : [...s.submittedPlayers, data.userId],
  })),
  handleGuessResult: (data) => set({ lastGuessResult: toGuessResult(data) }),
  handleRoundReveal: (data) => set((s) => {
    const roundClaimedNotes = (data.claimedThisRound || []).map((n) => n.note);
    return {
      roundResults: { ...data, roundClaimedNotes, myResult: s.lastGuessResult },
      waitingForResults: false,
      claimedNotes: [...new Set([...s.claimedNotes, ...roundClaimedNotes])],
      scores: data.scoreboard ? Object.fromEntries(data.scoreboard.map((p) => [p.displayName, p.score])) : s.scores,
    };
  }),
  handleMyRoundResult: (data) => set((s) => ({
    lastGuessResult: toGuessResult({ ...data, matchedNote: data.matchedNote ? { note: data.matchedNote } : null }),
    roundResults: s.roundResults
      ? { ...s.roundResults, myResult: toGuessResult({ ...data, matchedNote: data.matchedNote ? { note: data.matchedNote } : null }) }
      : s.roundResults,
  })),
  handleGameEnded: () => set({ status: 'ENDED' }),
  handleGameEndFailed: (data) => set((s) => afterEndFailed(s.gameId, data)),
  handleHostDisconnected: () => set({ gamePaused: true }),
  handlePlayerDisconnected: (data) => set((s) => ({
    disconnectedPlayers: s.disconnectedPlayers.includes(data.userId) ? s.disconnectedPlayers : [...s.disconnectedPlayers, data.userId],
  })),
  handlePlayerReconnected: (data) => set((s) => ({
    disconnectedPlayers: s.disconnectedPlayers.filter((id) => id !== data.userId),
    gamePaused: false,
  })),

  // ── Reset ──
  resetGame: () => {
    socketService.disconnectSocket();
    set({
    status: null, gameId: null, gameCode: null, bottle: null, noteRange: null, isHost: false,
    players: [], currentPlayer: null, currentRound: 1, turnOrder: [],
    claimedNotes: [], scores: {}, lastGuessResult: null, roundResults: null,
    submittedPlayers: [], waitingForResults: false, disconnectedPlayers: [], gamePaused: false, endFailedGameId: null,
    guestPlayerNames: [],
    config: { multiplayerType: 'PASS_THE_PHONE', gameMode: 'PARALLEL', ...defaultGameSetup(appSettings()), optOutTiming: 'START_OF_ROUND', scoreboardVisible: true, tasteMode: 'CASUAL', cellarClubId: null, visibility: VISIBILITY.PRIVATE },
    isLoading: false, error: null,
    });
  },
  resetTimer: () => {},
  clearError: () => set({ error: null }),
}));

export default useGameStore;
