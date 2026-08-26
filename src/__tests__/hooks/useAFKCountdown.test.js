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

  it('TAKES OVER FROM AN EFFECT, NEVER FROM A RENDER', () => {
    // ── WHY THIS IS ABOUT *WHEN*, NOT *WHETHER* ─────────────────────────────
    //
    // The takeover used to be fired from the hook's render body. Every test
    // above passed with it there, because they only ask whether onTakeover was
    // called and how many times — and it was, once, either way.
    //
    // But onTakeover is handleAFKTakeover, which writes the room document in
    // Firestore to swap the stalling player for an AI. React is free to start
    // a render, run it, and throw it away; this app runs in StrictMode, which
    // deliberately renders more than once. A discarded render would still have
    // sent the write AND still have set the ref that says "already taken over"
    // — spending the one thing that rescues a stalled table on a render that
    // never happened.
    //
    // ── HOW IT DETECTS THE RENDER PHASE ─────────────────────────────────────
    //
    // The probe sets a flag on the way into its render body and clears it on
    // the way out, with the hook called in between. Anything the hook does
    // synchronously happens while the flag is up; anything it defers to an
    // effect happens after it has come down.
    let rendering = false;
    let calledDuringRender = false;
    const onTakeover = vi.fn(() => { if (rendering) calledDuringRender = true; });

    renderHook(() => {
      rendering = true;
      const r = useAFKCountdown({
        currentUid: 'a', players, isHost: true, onTakeover, warnAfterMs: 90000, countdownMs: 15000,
      });
      rendering = false;
      return r;
    });

    act(() => { vi.advanceTimersByTime(105000); });

    expect(onTakeover, 'the probe never got as far as a takeover, so it proved nothing')
      .toHaveBeenCalledTimes(1);
    expect(calledDuringRender,
      'the AFK takeover wrote to Firestore from inside a render. React may '
      + 'discard a render after running it, which would send the write and burn '
      + 'the once-only guard for a render that was never committed.')
      .toBe(false);
  });
});
