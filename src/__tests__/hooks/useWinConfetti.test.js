import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useWinConfetti } from '../../hooks/useWinConfetti';

vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
import confetti from 'canvas-confetti';

describe('useWinConfetti', () => {
  afterEach(() => vi.clearAllMocks());

  it('fires a confetti burst once when the player wins', () => {
    const { rerender } = renderHook(({ won }) => useWinConfetti(won), { initialProps: { won: false } });
    expect(confetti).not.toHaveBeenCalled();

    rerender({ won: true });
    expect(confetti).toHaveBeenCalledTimes(1);

    // Stays fired exactly once across re-renders while still winning
    rerender({ won: true });
    expect(confetti).toHaveBeenCalledTimes(1);
  });

  it('re-arms after resetting, so a new game-over can celebrate again', () => {
    const { rerender } = renderHook(({ won }) => useWinConfetti(won), { initialProps: { won: true } });
    expect(confetti).toHaveBeenCalledTimes(1);

    rerender({ won: false });
    rerender({ won: true });
    expect(confetti).toHaveBeenCalledTimes(2);
  });
});
