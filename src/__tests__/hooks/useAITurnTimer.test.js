import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useAITurnTimer } from '../../hooks/useAITurnTimer';

describe('useAITurnTimer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('fires onFire after the delay when shouldFire is true', () => {
    const onFire = vi.fn();
    renderHook(() => useAITurnTimer(true, onFire, [], 900));
    expect(onFire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(899);
    expect(onFire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it('never fires when shouldFire is false', () => {
    const onFire = vi.fn();
    renderHook(() => useAITurnTimer(false, onFire, [], 900));
    vi.advanceTimersByTime(5000);
    expect(onFire).not.toHaveBeenCalled();
  });

  it('clears the pending timer on unmount', () => {
    const onFire = vi.fn();
    const { unmount } = renderHook(() => useAITurnTimer(true, onFire, [], 900));
    unmount();
    vi.advanceTimersByTime(2000);
    expect(onFire).not.toHaveBeenCalled();
  });

  it('re-arms the timer when a dep changes, even if shouldFire stays true', () => {
    const onFire = vi.fn();
    const { rerender } = renderHook(
      ({ dep }) => useAITurnTimer(true, onFire, [dep], 900),
      { initialProps: { dep: 1 } }
    );
    vi.advanceTimersByTime(500);
    rerender({ dep: 2 }); // re-arms — the previous timer is cleared and a fresh one starts
    vi.advanceTimersByTime(500);
    expect(onFire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    expect(onFire).toHaveBeenCalledTimes(1);
  });
});
