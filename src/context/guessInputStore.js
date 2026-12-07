/**
 * How the player likes to guess (Priority 14): on the flavour wheel ('wheel', the default) or by
 * typing ('type'). Remembered on the device, so the next game opens the same way. Storage can be
 * missing or refuse (private mode, a full disk): the choice then lasts for this visit only.
 */
import { create } from 'zustand';

export const GUESS_INPUTS = ['wheel', 'type'];
const STORAGE_KEY = 'cin_guess_input';

function remembered() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return GUESS_INPUTS.includes(value) ? value : 'wheel';
  } catch {
    return 'wheel';
  }
}

const useGuessInputStore = create((set) => ({
  guessInput: remembered(),
  setGuessInput: (guessInput) => {
    if (!GUESS_INPUTS.includes(guessInput)) return;
    set({ guessInput });
    try { localStorage.setItem(STORAGE_KEY, guessInput); } catch { /* kept for this visit only */ }
  },
}));

export default useGuessInputStore;
