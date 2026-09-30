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
import { render, cleanup, screen, fireEvent } from '@testing-library/react';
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

/**
 * RENDERED AS THE TRIAL, NOT THE SHELL. The needle moved to trials/Lockpick
 * when ten more minigames arrived: the shell now deals three trials at random
 * from the road's band, so rendering it here would test the needle only on the
 * runs where a lockpick happened to come up. Every assertion below is about
 * the needle, so the needle is what it mounts.
 */
const { default: Lockpick } = await import('../../pages/games/turtle/trials/Lockpick');
const {
  escapeZone, escapeZoneAt, escapeSpeed, ESCAPE_MARGIN, ESCAPE_LOCKS, ESCAPE_LIVES, MAX_RANK,
} = await import('../../utils/turtle/turtle');

/** What the shell hands a trial: the turtle's Shell rank, its gear and the
 *  road's lock scale. TURTLE below is kept for the cases that still want one. */
const CTX = { shell: 4, equipped: undefined, lockScale: undefined, lockIndex: 0 };

/**
 * THE VERDICTS, WHICH ARE NOW WHAT A TRIAL IS RESPONSIBLE FOR.
 *
 * These cases used to read the SHELL - "Lock 2", the row of hearts - because
 * the needle and the scoreboard were one component. Split apart, the lockpick
 * reports one thing and one thing only: onDone(true) or onDone(false). Reading
 * the callback is both a smaller claim and a truer one; the shell's own
 * counting is covered where the shell is.
 */
let verdicts;
const render1 = () => render(<Lockpick ctx={CTX} onDone={(hit) => verdicts.push(hit)} />);

const TURTLE = {
  name: 'Shelly', color: 'moss', pattern: 'plates',
  fortune: 4, speed: 3, shell: 4, satchel: 3,
  quest: { tier: 'day', captured: true },
};

// A hand-cranked frame clock. Real ids, and a cancel that really cancels —
// a no-op cancel would let a torn-down loop keep running and quietly pass the
// StrictMode case below.
let pending, nextId, clock;
beforeEach(() => {
  verdicts = [];
  pending = new Map();
  nextId = 1;
  clock = 0;
  vi.stubGlobal('requestAnimationFrame', (cb) => { pending.set(nextId, cb); return nextId++; });
  vi.stubGlobal('cancelAnimationFrame', (id) => { pending.delete(id); });
  // ONE CLOCK FOR THE WHOLE HARNESS. The component stamps each frame with the
  // timestamp rAF hands it, and reads performance.now() when judging a tap —
  // the same clock in a browser, two unrelated ones here unless this is
  // stubbed. Without it a "held" press below would measure the gap between a
  // synthetic frame number and real wall time, which is not a test of
  // anything.
  vi.stubGlobal('performance', { ...performance, now: () => clock });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const needle = () => document.querySelector('.tt-bar-needle');

/** Where the needle sits, 0..1, or null if nothing has been written to it. */
function at() {
  const m = /translateX\(([\d.]+)%\)/.exec(needle()?.style.transform || '');
  return m ? Number(m[1]) / 100 : null;
}

/** Where the green is actually DRAWN, read back off the element. */
function drawnZone() {
  const el = document.querySelector('.tt-bar-zone');
  const lo = parseFloat(el.style.left) / 100;
  const width = parseFloat(el.style.width) / 100;
  return { lo, hi: lo + width, width };
}

/** Lives still showing. */

/** Run frames until the needle satisfies `pred`, at a fine step so it can be
 *  parked precisely. Returns false if it never got there. */
function sweepUntil(pred, maxFrames = 600, stepMs = 16) {
  for (let i = 0; i < maxFrames; i += 1) {
    clock += stepMs;
    const due = [...pending.values()];
    pending.clear();
    for (const cb of due) cb(clock);
    if (pred(at())) return true;
  }
  return false;
}

/**
 * Hold a press for `holdMs` and then release it, the way a thumb does.
 *
 * FRAMES KEEP RUNNING WHILE THE FINGER IS DOWN, which is the whole point and
 * was missing from the first version of this helper. It advanced the clock
 * without running any frames, so the needle never actually moved during the
 * hold — and the sabotage of putting the judgement back on release passed all
 * twenty-three cases. A press-versus-release test that does not move the
 * needle between the two is not testing anything.
 */
function pressAndRelease(el, holdMs) {
  fireEvent.pointerDown(el);
  for (let held = 0; held < holdMs; held += 16) {
    clock += 16;
    const due = [...pending.values()];
    pending.clear();
    for (const cb of due) cb(clock);
  }
  fireEvent.click(el);
}

/** Run n frames and return the position after each one. 64ms is the clamp the
 *  loop applies, so this is the fastest honest wall-clock it will ever see. */
function sweep(frames, stepMs = 64) {
  const trace = [];
  for (let i = 0; i < frames; i++) {
    clock += stepMs;
    const due = [...pending.values()];
    pending.clear();
    for (const cb of due) cb(clock);
    trace.push(at());
  }
  return trace;
}

describe('the needle sweeps', () => {
  it('MOVES AT ALL — it does not sit at the left edge', () => {
    // The reported symptom, stated as plainly as it was reported.
    render(<Lockpick ctx={CTX} onDone={() => {}} />);
    expect(needle(), 'no needle in the bar').toBeTruthy();
    const trace = sweep(10);
    expect(Math.max(...trace), 'the needle never left the left edge').toBeGreaterThan(0.1);
  });

  it('GOES ALL THE WAY ACROSS, and turns around', () => {
    // The second half of the report: a needle that crawls a third of the way
    // and stops is as unplayable as one that never moves, and the target zone
    // is in the MIDDLE — so a sweep that dies early can still look like it is
    // working while making the game impossible to lose.
    render(<Lockpick ctx={CTX} onDone={() => {}} />);
    const trace = sweep(60);
    const peak = Math.max(...trace);
    expect(peak, 'never reached the far end').toBeGreaterThan(0.95);

    const after = trace.slice(trace.indexOf(peak));
    expect(Math.min(...after), 'reached the end and stuck there').toBeLessThan(peak - 0.3);
  });

  it('crosses the middle, where the target zone is', () => {
    render(<Lockpick ctx={CTX} onDone={() => {}} />);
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
        <Lockpick ctx={CTX} onDone={() => {}} />
      </StrictMode>,
    );
    const trace = sweep(10);
    expect(Math.max(...trace), 'the loop died on remount').toBeGreaterThan(0.1);
  });

  it('stops when the component goes away', () => {
    // The other direction: a loop that outlives its node writes to a detached
    // element forever.
    const { unmount } = render(<Lockpick ctx={CTX} onDone={() => {}} />);
    sweep(5);
    unmount();
    sweep(5);
    expect(pending.size, 'the sweep outlived the screen').toBe(0);
  });
});

describe('where the target sits', () => {
  it('IS NOT ALWAYS IN THE MIDDLE — the reason it used to be free', () => {
    // A needle sweeping at constant speed between two walls is at the midpoint
    // at a perfectly predictable moment. With the target parked there, the
    // whole minigame could be played on rhythm without looking at the bar.
    const centres = new Set();
    for (let r = 0; r <= 1; r += 0.05) {
      const z = escapeZoneAt(0, 4, r);
      centres.add(((z.lo + z.hi) / 2).toFixed(3));
    }
    expect(centres.size, 'the target never moved').toBeGreaterThan(10);
  });

  it('moves with the roll, in the direction the roll goes', () => {
    expect(escapeZoneAt(0, 4, 0).lo).toBeCloseTo(ESCAPE_MARGIN, 5);
    expect(escapeZoneAt(0, 4, 1).hi).toBeCloseTo(1 - ESCAPE_MARGIN, 5);
    expect(escapeZoneAt(0, 4, 0.9).lo).toBeGreaterThan(escapeZoneAt(0, 4, 0.1).lo);
  });

  it('NEVER FALLS OFF THE BAR, at any lock, rank or roll', () => {
    // A zone hanging off an end is unreachable, and the needle would sweep
    // past a target it can never be inside.
    for (let lock = 0; lock < ESCAPE_LOCKS; lock += 1) {
      for (let shell = 1; shell <= MAX_RANK; shell += 1) {
        for (const roll of [0, 0.5, 1, -3, 7, NaN, undefined]) {
          const z = escapeZoneAt(lock, shell, roll);
          expect(z.lo, `lock ${lock} shell ${shell} roll ${roll}`).toBeGreaterThanOrEqual(0);
          expect(z.hi, `lock ${lock} shell ${shell} roll ${roll}`).toBeLessThanOrEqual(1);
          expect(z.width).toBeCloseTo(escapeZone(lock, shell), 10);
        }
      }
    }
  });

  it('keeps clear of both walls, because a wall is a free hit', () => {
    // The needle turns around inside a zone at the end and sweeps straight
    // back through it — the one placement that must never be the easy one.
    for (let lock = 0; lock < ESCAPE_LOCKS; lock += 1) {
      for (const roll of [0, 0.25, 0.5, 0.75, 1]) {
        const z = escapeZoneAt(lock, 5, roll);
        expect(z.lo).toBeGreaterThanOrEqual(ESCAPE_MARGIN - 1e-9);
        expect(z.hi).toBeLessThanOrEqual(1 - ESCAPE_MARGIN + 1e-9);
      }
    }
  });
});

describe('how hard it actually is', () => {
  // The green is only under the needle for width / speed seconds per pass.
  // That number IS the difficulty, and it is what "way too easy" was about.
  const windowMs = (lock, shell) => (escapeZone(lock, shell) / escapeSpeed(lock)) * 1000;

  it('NEVER GIVES MORE THAN HALF A SECOND, even maxed out on the first lock', () => {
    expect(windowMs(0, MAX_RANK)).toBeLessThan(550);
  });

  it('stays above the limit of human reaction, even at rank one on the last lock', () => {
    // A window nobody can hit is not difficulty, it is a coin flip with extra
    // steps — and three lives are the only thing standing between a rank-1
    // player and losing the whole haul.
    expect(windowMs(ESCAPE_LOCKS - 1, 1)).toBeGreaterThan(90);
  });

  it('gets harder with every lock', () => {
    for (let lock = 1; lock < ESCAPE_LOCKS; lock += 1) {
      expect(windowMs(lock, 4)).toBeLessThan(windowMs(lock - 1, 4));
    }
  });

  it('MAKES SHELL WORTH BUYING, on the lock that decides it', () => {
    expect(windowMs(ESCAPE_LOCKS - 1, MAX_RANK))
      .toBeGreaterThan(windowMs(ESCAPE_LOCKS - 1, 1) * 1.5);
  });
});

describe('the green you see is the green you are judged against', () => {
  // Far more important than any difficulty number. Tightening a target while
  // scoring against a different one would read to a player as the game
  // cheating — and with the haul on the line, it would be.
  it('COUNTS A TAP INSIDE THE DRAWN GREEN AS A HIT', () => {
    render1();
    const z = drawnZone();
    const mid = (z.lo + z.hi) / 2;

    expect(sweepUntil((p) => p !== null && Math.abs(p - mid) < z.width / 4)).toBe(true);
    fireEvent.click(screen.getByText('Pick the lock'));

    expect(verdicts, 'a tap dead centre of the green was not a hit').toEqual([true]);
  });

  it('COUNTS A TAP OUTSIDE IT AS A MISS', () => {
    render1();
    const z = drawnZone();
    // Somewhere the green demonstrably is not, on whichever side has room.
    const target = z.lo > 0.3 ? z.lo / 2 : (z.hi + 1) / 2;

    expect(sweepUntil((p) => p !== null && Math.abs(p - target) < 0.03)).toBe(true);
    fireEvent.click(screen.getByText('Pick the lock'));

    expect(verdicts, 'a tap well outside the green was not a miss').toEqual([false]);
  });

  it('JUDGES THE PRESS, NOT THE RELEASE — the bug players reported', () => {
    // "People hit the green and it says they didn't."
    //
    // A click fires when the finger comes UP. A deliberate tap on a phone
    // holds for something between eighty and two hundred milliseconds, and on
    // the third lock the needle is inside the green for a hundred and ten — so
    // a player pressing dead centre was routinely judged after the needle had
    // left. Every test in this file fired a bare click, which in jsdom is
    // instantaneous, so none of them could see it.
    render1();
    const z = drawnZone();
    const mid = (z.lo + z.hi) / 2;
    expect(sweepUntil((p) => p !== null && Math.abs(p - mid) < z.width / 8)).toBe(true);

    // Hold for longer than the needle spends inside the green, derived from
    // the game's own numbers rather than picked. On the third lock that window
    // is 110ms, which is shorter than an ordinary deliberate tap — so this is
    // not a contrived hold, it is the common case at the hardest lock.
    const windowMs = (z.width / escapeSpeed(0)) * 1000;
    pressAndRelease(screen.getByText('Pick the lock'), Math.ceil(windowMs * 1.5));

    expect(verdicts, 'a press dead centre of the green was scored a miss').toEqual([true]);
  });

  it('DOES NOT SCORE THE SAME TAP TWICE', () => {
    // The click still fires after the press. If both were judged, one tap
    // would spend two locks — or two lives.
    render1();
    const z = drawnZone();
    const target = z.lo > 0.3 ? z.lo / 2 : (z.hi + 1) / 2;
    expect(sweepUntil((p) => p !== null && Math.abs(p - target) < 0.03)).toBe(true);

    pressAndRelease(screen.getByText('Pick the lock'), 60);
    expect(verdicts, 'one tap was judged twice').toEqual([false]);
  });

  it('STILL WORKS FROM THE KEYBOARD, which has no press to judge', () => {
    // A click with no pointer event before it is somebody on a keyboard. If
    // the duplicate guard swallowed those, the minigame would be unplayable
    // without a touchscreen.
    render1();
    const z = drawnZone();
    const mid = (z.lo + z.hi) / 2;
    expect(sweepUntil((p) => p !== null && Math.abs(p - mid) < z.width / 8)).toBe(true);
    fireEvent.click(screen.getByText('Pick the lock'));
    expect(verdicts, 'a keyboard tap did nothing at all').toEqual([true]);
  });

  it('READS THE NEEDLE AT THE TAP, not where the last frame left it', () => {
    // A frame is sixteen milliseconds and the hardest window is a hundred and
    // ten, so judging against a stale frame throws away a seventh of it. Park
    // the needle just short of the green, let real time pass WITHOUT running a
    // frame, and press: the needle has moved into the zone even though nothing
    // has been drawn yet.
    render1();
    const z = drawnZone();
    // Just outside the near edge, travelling towards it.
    const reached = sweepUntil((p, prev) => {
      void prev;
      return p !== null && p < z.lo && z.lo - p < 0.02;
    });
    if (!reached) return;               // the roll put the green against a wall
    const before = at();
    expect(before).toBeLessThan(z.lo);
    // No frames run — only the clock moves, as it does between two frames.
    clock += 40;
    fireEvent.pointerDown(screen.getByText('Pick the lock'));
    // The needle has travelled into the green in those 40ms even though no
    // frame has drawn it there. Judged against the last frame it is a miss;
    // judged against the clock it is a hit, and the hit is the honest answer.
    expect(verdicts, 'the tap was judged against a stale frame').toEqual([true]);
  });

  it('does not move the target out from under a lock in progress', () => {
    // The zone is rolled once and held. Re-rolling it on a re-render would
    // move the green after you had committed to a tap.
    render(<Lockpick ctx={CTX} onDone={() => {}} />);
    const first = drawnZone();
    sweep(20);
    expect(drawnZone()).toEqual(first);
  });

  it('gives each lock its own target', () => {
    // Three locks in the same place would be the old game with extra steps.
    const seen = new Set();
    for (let attempt = 0; attempt < 12; attempt += 1) {
      render(<Lockpick ctx={CTX} onDone={() => {}} />);
      seen.add(drawnZone().lo.toFixed(3));
      cleanup();
    }
    expect(seen.size, 'every attempt used the same placement').toBeGreaterThan(3);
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
