// The events analytics counts: sign-ups, games played, and Pro trials and purchases.
import { describe, test, expect, beforeEach, vi } from 'vitest';

const track = vi.hoisted(() => vi.fn());
const results = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ register: vi.fn(), completeSocialSignUp: vi.fn(), login: vi.fn() }));

vi.mock('../../src/services/analytics.js', () => ({ track }));
vi.mock('../../src/services/api', () => ({ games: { results }, scan: {}, auth, ageVerify: {}, setAuth: vi.fn() }));
vi.mock('../../src/services/socketService', () => ({ default: { disconnectSocket: vi.fn() } }));
vi.mock('../../src/services/workerCaches', () => ({ clearPlayerCaches: vi.fn(), clearLeftPlayerCaches: vi.fn(), holdPlayerCaches: vi.fn() }));

const { default: useGameStore } = await import('../../src/context/gameStore');
const { default: useAuthStore } = await import('../../src/context/authStore');
const { rememberCheckout, trackCheckoutReturn } = await import('../../src/services/checkoutTracking');

beforeEach(() => { vi.clearAllMocks(); sessionStorage.clear(); });

describe('sign_up', () => {
  const session = { user: { id: 'u1' }, accessToken: 'a', refreshToken: 'r' };

  test('counts a new account, by how it was made, and nothing about the player', async () => {
    auth.register.mockResolvedValue(session);
    await useAuthStore.getState().register({ email: 'a@test.com', password: 'x' });
    auth.completeSocialSignUp.mockResolvedValue(session);
    useAuthStore.setState({ pendingSignUp: { kind: 'social', provider: 'google', signupToken: 't' } });
    await useAuthStore.getState().completeSocialSignUp({ signupToken: 't' });
    expect(track.mock.calls).toEqual([['sign_up', { method: 'email' }], ['sign_up', { method: 'google' }]]);
  });

  test('a refused sign-up and a login count nothing', async () => {
    auth.register.mockRejectedValue(new Error('taken'));
    await useAuthStore.getState().register({});
    auth.login.mockResolvedValue(session);
    await useAuthStore.getState().login('a@test.com', 'x');
    expect(track).not.toHaveBeenCalled();
  });
});

describe('game_played', () => {
  const show = async (state = {}, game = {}, players = 2) => {
    useGameStore.setState({ gameId: 'g1', status: 'ENDED', isHost: true, countedGameId: null, ...state });
    results.mockResolvedValue({ game: { status: 'COMPLETED', multiplayerType: 'PASS_THE_PHONE', ...game }, leaderboard: Array.from({ length: players }, () => ({})) });
    return useGameStore.getState().loadResults('g1');
  };

  test("counts the host's finished game once, by type", async () => {
    await show();
    expect((await useGameStore.getState().loadResults('g1')).success).toBe(true);
    expect(track.mock.calls).toEqual([['game_played', { game_type: 'pass_the_phone' }]]);
    await show({}, {}, 1);
    expect(track).toHaveBeenLastCalledWith('game_played', { game_type: 'solo' });
    await show({}, { multiplayerType: 'REMOTE' });
    expect(track).toHaveBeenLastCalledWith('game_played', { game_type: 'remote' });
  });

  test('counts no guest player\'s device, expired or abandoned game, or results opened from history', async () => {
    await show({ isHost: false });
    await show({}, { status: 'EXPIRED' });
    await show({}, { status: 'ABANDONED' });
    await show({ gameId: null, status: null });
    expect(track).not.toHaveBeenCalled();
  });
});

describe('Pro checkout', () => {
  test('a paid checkout is one purchase, at what is charged, however often the page reloads', () => {
    rememberCheckout({ plan: 'annual', trialApplied: false });
    trackCheckoutReturn(true);
    trackCheckoutReturn(true);
    expect(track.mock.calls).toEqual([['purchase', expect.objectContaining({ currency: 'AUD', value: 119.88 })]]);
  });

  test('a free trial is start_trial, not a purchase', () => {
    rememberCheckout({ plan: 'monthly', trialApplied: true });
    trackCheckoutReturn(true);
    expect(track.mock.calls).toEqual([['start_trial', { plan: 'monthly' }]]);
  });

  test('a cancelled checkout counts nothing, then or later', () => {
    rememberCheckout({ plan: 'monthly', trialApplied: false });
    trackCheckoutReturn(false);
    trackCheckoutReturn(true);
    expect(track).not.toHaveBeenCalled();
  });
});
