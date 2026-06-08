import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAFKCountdown } from '../../hooks/useAFKCountdown';

const players = [
  { uid: 'a', name: 'Alice' },
  { uid: 'b', name: 'Bob' },
];

describe('useAFKCountdown', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('stays silent before the warning threshold', () => {
    const onTakeover = vi.fn();
    const { result } = renderHook(() => useAFKCountdown({
      currentUid: 'a', players, isHost: true, onTakeover, warnAfterMs: 90000, countdownMs: 15000,
    }));
    act(() => { vi.advanceTimersByTime(89000); });
    expect(result.current.showCountdown).toBe(false);
    expect(onTakeover).not.toHaveBeenCalled();
  });

  it('shows a countdown for the final 15 seconds and calls onTakeover exactly once at zero (host only)', () => {
    const onTakeover = vi.fn();
    const { result } = renderHook(() => useAFKCountdown({
      currentUid: 'a', players, isHost: true, onTakeover, warnAfterMs: 90000, countdownMs: 15000,
    }));
    act(() => { vi.advanceTimersByTime(90000); });
    expect(result.current.showCountdown).toBe(true);
    expect(result.current.afkUid).toBe('a');
    expect(result.current.secondsLeft).toBeGreaterThan(0);
    expect(onTakeover).not.toHaveBeenCalled();

    act(() => { vi.advanceTimersByTime(15000); });
    expect(result.current.secondsLeft).toBe(0);
    expect(onTakeover).toHaveBeenCalledTimes(1);
    expect(onTakeover).toHaveBeenCalledWith('a');

    // Stays fired exactly once even as more time passes
    act(() => { vi.advanceTimersByTime(5000); });
    expect(onTakeover).toHaveBeenCalledTimes(1);
  });

  it('does not call onTakeover when not the host', () => {
    const onTakeover = vi.fn();
    renderHook(() => useAFKCountdown({
      currentUid: 'a', players, isHost: false, onTakeover, warnAfterMs: 90000, countdownMs: 15000,
    }));
    act(() => { vi.advanceTimersByTime(110000); });
    expect(onTakeover).not.toHaveBeenCalled();
  });

  it('resets the clock when currentUid changes', () => {
    const onTakeover = vi.fn();
    const { result, rerender } = renderHook(
      ({ uid }) => useAFKCountdown({
        currentUid: uid, players, isHost: true, onTakeover, warnAfterMs: 90000, countdownMs: 15000,
      }),
      { initialProps: { uid: 'a' } }
    );
    act(() => { vi.advanceTimersByTime(80000); });
    rerender({ uid: 'b' });
    act(() => { vi.advanceTimersByTime(80000); });
    expect(result.current.showCountdown).toBe(false);
  });

  it('skips entirely when the current seat is already AI-controlled', () => {
    const onTakeover = vi.fn();
    const aiPlayers = [{ uid: 'a', name: 'Alice', isAI: true }, { uid: 'b', name: 'Bob' }];
    const { result } = renderHook(() => useAFKCountdown({
      currentUid: 'a', players: aiPlayers, isHost: true, onTakeover, warnAfterMs: 90000, countdownMs: 15000,
    }));
    act(() => { vi.advanceTimersByTime(120000); });
    expect(result.current.showCountdown).toBe(false);
    expect(onTakeover).not.toHaveBeenCalled();
  });
});
