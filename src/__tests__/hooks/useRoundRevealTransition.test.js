import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useRoundRevealTransition } from '../../hooks/useRoundRevealTransition';

describe('useRoundRevealTransition', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('calls onTransition once after the delay when shouldRun is true', () => {
    const onTransition = vi.fn();
    renderHook(() => useRoundRevealTransition(true, onTransition, 1500));
    vi.advanceTimersByTime(1499);
    expect(onTransition).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onTransition).toHaveBeenCalledTimes(1);
  });

  it('never fires when shouldRun is false', () => {
    const onTransition = vi.fn();
    renderHook(() => useRoundRevealTransition(false, onTransition, 1500));
    vi.advanceTimersByTime(5000);
    expect(onTransition).not.toHaveBeenCalled();
  });

  it('clears the pending timer on unmount', () => {
    const onTransition = vi.fn();
    const { unmount } = renderHook(() => useRoundRevealTransition(true, onTransition, 1500));
    unmount();
    vi.advanceTimersByTime(5000);
    expect(onTransition).not.toHaveBeenCalled();
  });

  it('always invokes the latest onTransition without re-arming on every render', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(
      ({ cb }) => useRoundRevealTransition(true, cb, 1500),
      { initialProps: { cb: first } }
    );
    vi.advanceTimersByTime(500);
    rerender({ cb: second }); // shouldRun/delayMs unchanged — timer is NOT re-armed
    vi.advanceTimersByTime(1000);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
