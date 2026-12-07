// Component tests: npm run test:components
// A wheel that can't load (its chunk is unreachable offline) or fails takes only itself down
// (Priority 14): the screen keeps going, with Try again and the game's "Guess by typing".
import { describe, test, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const wheel = vi.hoisted(() => ({ fail: true }));
vi.mock('../../src/components/wheel/FlavourWheel', () => ({
  default: function FlavourWheel() {
    if (wheel.fail) throw new Error('chunk failed');
    return <div>the wheel</div>;
  },
}));

const { default: LazyFlavourWheel } = await import('../../src/components/wheel/LazyFlavourWheel');

describe('LazyFlavourWheel', () => {
  test('a wheel that fails is replaced by a notice, and Try again brings it back', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const typing = vi.fn();
    render(
      <div>
        <p>the rest of the screen</p>
        <LazyFlavourWheel tree={{}} variant="picker" fallbackAction={{ label: 'Guess by typing', onClick: typing }} />
      </div>,
    );
    expect(await screen.findByText("The flavour wheel couldn't load.")).toBeTruthy();
    expect(screen.getByText('the rest of the screen')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Guess by typing' }));
    expect(typing).toHaveBeenCalled();

    wheel.fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('the wheel')).toBeTruthy();
    console.error.mockRestore();
  });
});
