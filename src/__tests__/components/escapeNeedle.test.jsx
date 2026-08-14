/**
 * escapeNeedle.test.jsx — the needle actually sweeps.
 *
 * This is the gap that let the same bug be reported twice. The needle is
 * driven imperatively for good reasons (see EscapeGame's header), which means
 * it lives entirely outside React state — so nothing that renders the tutorial
 * or the tycoon can observe it, and the one test that walks the tutorial
 * end-to-end MOCKS EscapeGame away in order to force a loss deterministically.
 * Between them, the moving part of the only skill minigame in the game had no
 * coverage at all: the first fix was CSS, verified as CSS, and shipped without
 * anybody checking that a transform was ever written to the node.
 *
 * So this drives real frames through the real component and reads the real
 * node. Two halves have to both be true for the minigame to be playable:
 *
 *   1. the loop writes a moving transform, and it sweeps the WHOLE bar and
 *      turns around — "stays on the left" and "doesn't go all the way across"
 *      are separate failures and both were reported;
 *   2. the element that transform lands on spans the bar, because translateX
 *      is a percentage of the element's OWN width — a 5px needle asked for
 *      100% moves five pixels. That one is CSS, so it is pinned as CSS.
 *
 * The StrictMode case is not paranoia either: an effect cleanup that latches a
 * "stop" flag with nothing to unlatch it leaves the loop dead after React
 * mounts, tears down and remounts — which looks exactly like a needle parked
 * at the left edge.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { StrictMode } from 'react';
import fs from 'fs';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}), collection: () => ({}), query: () => ({}), where: () => ({}),
  limit: () => ({}), getDocs: async () => ({ forEach: () => {} }),
  onSnapshot: () => () => {}, getDoc: async () => ({ exists: () => false }),
  setDoc: async () => {}, updateDoc: async () => {}, addDoc: async () => {},
  deleteDoc: async () => {}, increment: (n) => n, serverTimestamp: () => new Date(),
  arrayUnion: (...v) => v,
}));

const { default: EscapeGame } = await import('../../pages/games/turtle/EscapeGame');

const TURTLE = {
  name: 'Shelly', color: 'moss', pattern: 'plates',
  fortune: 4, speed: 3, shell: 4, satchel: 3,
  quest: { tier: 'day', captured: true },
};

// A hand-cranked frame clock. Real ids, and a cancel that really cancels —
// a no-op cancel would let a torn-down loop keep running and quietly pass the
// StrictMode case below.
let pending, nextId;
beforeEach(() => {
  pending = new Map();
  nextId = 1;
  vi.stubGlobal('requestAnimationFrame', (cb) => { pending.set(nextId, cb); return nextId++; });
  vi.stubGlobal('cancelAnimationFrame', (id) => { pending.delete(id); });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const needle = () => document.querySelector('.tt-bar-needle');

/** Where the needle sits, 0..1, or null if nothing has been written to it. */
function at() {
  const m = /translateX\(([\d.]+)%\)/.exec(needle()?.style.transform || '');
  return m ? Number(m[1]) / 100 : null;
}

/** Run n frames and return the position after each one. 64ms is the clamp the
 *  loop applies, so this is the fastest honest wall-clock it will ever see. */
function sweep(frames, stepMs = 64) {
  const trace = [];
  let t = 16;
  for (let i = 0; i < frames; i++) {
    t += stepMs;
    const due = [...pending.values()];
    pending.clear();
    for (const cb of due) cb(t);
    trace.push(at());
  }
  return trace;
}

describe('the needle sweeps', () => {
  it('MOVES AT ALL — it does not sit at the left edge', () => {
    // The reported symptom, stated as plainly as it was reported.
    render(<EscapeGame turtle={TURTLE} onFinish={() => {}} onGiveUp={() => {}} />);
    expect(needle(), 'no needle in the bar').toBeTruthy();
    const trace = sweep(10);
    expect(Math.max(...trace), 'the needle never left the left edge').toBeGreaterThan(0.1);
  });

  it('GOES ALL THE WAY ACROSS, and turns around', () => {
    // The second half of the report: a needle that crawls a third of the way
    // and stops is as unplayable as one that never moves, and the target zone
    // is in the MIDDLE — so a sweep that dies early can still look like it is
    // working while making the game impossible to lose.
    render(<EscapeGame turtle={TURTLE} onFinish={() => {}} onGiveUp={() => {}} />);
    const trace = sweep(60);
    const peak = Math.max(...trace);
    expect(peak, 'never reached the far end').toBeGreaterThan(0.95);

    const after = trace.slice(trace.indexOf(peak));
    expect(Math.min(...after), 'reached the end and stuck there').toBeLessThan(peak - 0.3);
  });

  it('crosses the middle, where the target zone is', () => {
    render(<EscapeGame turtle={TURTLE} onFinish={() => {}} onGiveUp={() => {}} />);
    const trace = sweep(60);
    expect(trace.some((p) => p > 0.4 && p < 0.6), 'never passed through the zone').toBe(true);
  });

  it('KEEPS SWEEPING AFTER A MOUNT / UNMOUNT / REMOUNT', () => {
    // StrictMode does exactly that on purpose. A "stop" flag latched in a
    // cleanup and never cleared would survive the remount and kill the loop —
    // and the symptom is a needle parked at the left edge, which is the bug
    // this file exists for.
    render(
      <StrictMode>
        <EscapeGame turtle={TURTLE} onFinish={() => {}} onGiveUp={() => {}} />
      </StrictMode>,
    );
    const trace = sweep(10);
    expect(Math.max(...trace), 'the loop died on remount').toBeGreaterThan(0.1);
  });

  it('stops when the component goes away', () => {
    // The other direction: a loop that outlives its node writes to a detached
    // element forever.
    const { unmount } = render(<EscapeGame turtle={TURTLE} onFinish={() => {}} onGiveUp={() => {}} />);
    sweep(5);
    unmount();
    sweep(5);
    expect(pending.size, 'the sweep outlived the screen').toBe(0);
  });
});

describe('the needle is shaped so a percentage means something', () => {
  const css = fs.readFileSync('src/pages/games/turtle/TurtleTycoon.css', 'utf8');
  const rule = /\.tt-bar-needle\s*\{([^}]*)\}/.exec(css)?.[1] || '';

  it('SPANS THE WHOLE BAR, so translateX(100%) is the width of the bar', () => {
    // The original bug, pinned. The visible line is drawn by ::before on the
    // leading edge; the transformed element itself must be full width, or a
    // 5px needle asked to move 100% moves 5px and never leaves the left.
    expect(rule, 'needle rule missing').not.toBe('');
    expect(rule).toMatch(/left:\s*0/);
    expect(rule).toMatch(/right:\s*0/);
    expect(rule, 'a fixed width would break the percentage again')
      .not.toMatch(/(^|[^-])width:/);
  });

  it('draws the line on its leading edge rather than filling the bar', () => {
    const before = /\.tt-bar-needle::before\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    expect(before, '::before rule missing').not.toBe('');
    expect(before).toMatch(/width:\s*\d/);
  });
});
