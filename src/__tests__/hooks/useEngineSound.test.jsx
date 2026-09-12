/**
 * useEngineSound.test.jsx — the engine never outlives the race.
 *
 * ── WHY THIS IS ITS OWN FILE ────────────────────────────────────────────────
 *
 * The engine is the first CONTINUOUS sound this app has. Every other sound is a
 * one-shot that ends by itself, so nothing here has ever needed turning off,
 * and the three screens that drive a car each have to turn this one off in
 * three separate situations. The first version of the change pasted the same
 * effect into all three; the file-size gate caught one of those screens going
 * over its ceiling, which was the real signal that the rule belonged in one
 * place.
 *
 * One place means one set of tests, and it means the awkward case gets written
 * down once instead of being forgotten twice.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';

const started = vi.fn();
const stopped = vi.fn();
/** Resolves the pending startEngineSound, so the await can be stepped over. */
let releaseStart;

vi.mock('../../utils/engineSound', () => ({
  startEngineSound: vi.fn(() => {
    started();
    return new Promise((res) => { releaseStart = res; });
  }),
  stopEngineSound: vi.fn(() => { stopped(); }),
}));

const { useEngineSound } = await import('../../hooks/useEngineSound');

function Screen({ racing }) {
  useEngineSound(racing);
  return null;
}

beforeEach(() => { started.mockClear(); stopped.mockClear(); releaseStart = null; });

/** Let the pending start settle, the way it does a tick after ctx.resume(). */
const settleStart = async () => { await act(async () => { releaseStart?.(); }); };

describe('while the car is racing', () => {
  it('starts nothing before the lights go out', () => {
    render(<Screen racing={false} />);
    expect(started).not.toHaveBeenCalled();
  });

  it('starts when the run begins', async () => {
    const { rerender } = render(<Screen racing={false} />);
    await act(async () => { rerender(<Screen racing />); });
    expect(started).toHaveBeenCalledTimes(1);
  });

  it('stops when the run ends', async () => {
    // Otherwise it idles on through the results screen and the crash overlay —
    // everything that is not driving.
    const { rerender } = render(<Screen racing />);
    await settleStart();
    stopped.mockClear();
    await act(async () => { rerender(<Screen racing={false} />); });
    expect(stopped).toHaveBeenCalled();
  });

  it('stops when the screen is left mid-race', async () => {
    // Quit, back gesture, or a route change. A global audio node that outlives
    // its screen is an engine note playing on the home page.
    const { unmount } = render(<Screen racing />);
    await settleStart();
    stopped.mockClear();
    await act(async () => { unmount(); });
    expect(stopped).toHaveBeenCalled();
  });

  it('starts again for a second run on the same screen', async () => {
    // The ordinary case in Daily Racer, where practice runs are unlimited.
    const { rerender } = render(<Screen racing />);
    await settleStart();
    await act(async () => { rerender(<Screen racing={false} />); });
    started.mockClear();
    await act(async () => { rerender(<Screen racing />); });
    expect(started).toHaveBeenCalledTimes(1);
  });

  it('does not restart on a re-render that changes nothing', async () => {
    const { rerender } = render(<Screen racing />);
    await settleStart();
    started.mockClear();
    await act(async () => { rerender(<Screen racing />); });
    expect(started, 'the engine is being torn down and rebuilt every render')
      .not.toHaveBeenCalled();
  });
});

describe('leaving during the start', () => {
  it('still silences an engine whose start had not finished', async () => {
    /**
     * THE CASE THAT IS EASY TO GET WRONG AND IMPOSSIBLE TO NOTICE.
     *
     * startEngineSound awaits ensureCtx, which awaits ctx.resume() whenever
     * the browser has suspended the audio context — routine on a phone that has
     * been in a pocket. A plain cleanup calls stopEngineSound while there is
     * still nothing to stop; the start then completes on the other side of the
     * await, and the oscillators run on with the screen already gone.
     *
     * Sabotage note: delete the `gone` flag and the cleanup alone still calls
     * stopEngineSound, so EVERY other test in this file passes. Only this one
     * looks at what happens after the await resolves.
     */
    const { unmount } = render(<Screen racing />);
    expect(started).toHaveBeenCalled();
    await act(async () => { unmount(); });     // still mid-start
    stopped.mockClear();
    await settleStart();                        // the start lands now
    expect(stopped, 'the engine was built after the screen was gone, and left running')
      .toHaveBeenCalled();
  });
});
