// Priority 10: a game's taste level. The host's choice is sent when the game is created, read back
// from the server's game state, and sets what the guess box suggests: the bottle's drink's tree at it.
import { describe, test, expect, beforeEach, vi } from 'vitest';

const api = vi.hoisted(() => ({
  create: vi.fn(),
  getState: vi.fn(),
  taxonomySearch: vi.fn(),
}));

vi.mock('../../src/services/api', () => ({
  games: { create: api.create, getState: api.getState },
  scan: { taxonomySearch: api.taxonomySearch },
}));
vi.mock('../../src/services/socketService', () => ({ default: { disconnectSocket: vi.fn() } }));

const { default: useGameStore } = await import('../../src/context/gameStore');

const stateFor = (game) => ({
  game: { id: 'g1', gameCode: 'ABC123', status: 'LOBBY', mode: 'PARALLEL', multiplayerType: 'PASS_THE_PHONE', currentRound: 0, maxRounds: 10, roundTimerSecs: 60, optOutTiming: 'START_OF_ROUND', scoreboardVisible: true, hostId: 'u1', ...game },
  bottle: { id: 'b1', name: 'A sake', category: 'SAKE' },
  players: [],
  claimedNotes: [],
});

beforeEach(() => {
  vi.clearAllMocks();
  useGameStore.getState().resetGame();
  api.create.mockResolvedValue({ id: 'g1', gameCode: 'ABC123' });
  api.taxonomySearch.mockResolvedValue([{ id: 'n1', name: 'melon', isGeneric: false }]);
});

describe('a game\'s taste level', () => {
  test('is Casual to start with, and is sent with the game the host creates', async () => {
    expect(useGameStore.getState().config.tasteMode).toBe('CASUAL');
    api.getState.mockResolvedValue(stateFor({ tasteMode: 'EXPERT' }));
    useGameStore.getState().updateConfig({ tasteMode: 'EXPERT' });

    await useGameStore.getState().createGame('b1');

    expect(api.create).toHaveBeenCalledWith(expect.objectContaining({ bottleId: 'b1', tasteMode: 'EXPERT' }));
  });

  test("is the server's once the game's state is read", async () => {
    api.getState.mockResolvedValue(stateFor({ tasteMode: 'ENTHUSIAST' }));
    await useGameStore.getState().createGame('b1');
    expect(useGameStore.getState().config.tasteMode).toBe('ENTHUSIAST');
  });

  test("sets what the guess box suggests: the bottle's drink's tree at the level", async () => {
    useGameStore.setState({ bottle: { id: 'b1', category: 'SAKE' } });
    useGameStore.getState().updateConfig({ tasteMode: 'ENTHUSIAST' });

    await useGameStore.getState().searchTaxonomy('mel');

    expect(api.taxonomySearch).toHaveBeenCalledWith({ q: 'mel', drinkType: 'SAKE', mode: 'ENTHUSIAST' });
    expect(useGameStore.getState().taxonomySuggestions).toEqual([{ id: 'n1', name: 'melon', isGeneric: false, isSpecific: true }]);
  });

  test('a bottle of a drink with no tree of its own is suggested from every tree', async () => {
    useGameStore.setState({ bottle: { id: 'b2', category: 'OTHER' } });
    await useGameStore.getState().searchTaxonomy('hon');
    expect(api.taxonomySearch).toHaveBeenCalledWith({ q: 'hon', mode: 'CASUAL' });
  });
});
