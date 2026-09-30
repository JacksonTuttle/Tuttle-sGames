/**
 * trialTicking.test.jsx — a trial must survive its parent redrawing.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "These games are broken", with the admin sandbox open: Three tumblers
 * showing "Fumbled it" under a pin still sitting at the TOP of the shaft, and
 * Against the current rolling rocks past the turtle without ever reaching a
 * verdict. Both had been "fixed" the day before, both passed every test in
 * this repo, and both were completely unwinnable on a phone.
 *
 * Every timed trial kept its clock in an effect whose dependency array ended
 * in `onDone`. Both parents — TrialSandbox and EscapeGame — write that as an
 * inline arrow, so it is a new function on every render of the parent, so the
 * effect was torn down and re-created on every render of the parent, and the
 * first line of the new effect is `startRef.current = performance.now()`.
 *
 * And the parent is TurtleTycoonGame, which runs
 * `setInterval(() => setNow(Date.now()), 1000)` to redraw the satchel
 * countdown. So every timed trial was being reset to its first frame ONCE A
 * SECOND, and every trial takes longer than a second to play.
 *
 * ── WHY NOTHING CAUGHT IT, WHICH IS THE POINT OF THIS FILE ──────────────────
 *
 * Because every other test renders `<Trial onDone={() => {}} />` directly, and
 * a test's parent never re-renders. The failure lives entirely in the
 * relationship between a trial and a parent that redraws, and nothing modelled
 * a parent that redraws — so the suite was green while the game was unplayable,
 * twice in a row.
 *
 * It was found by driving the real components in real Chromium against a real
 * clock. At band 3 with the parent ticking, the tumbler pin never got past 26%
 * of its fall in six and a half seconds; it has to reach 64% to be catchable,
 * and no verdict ever fired. With the tick removed the same trial reached 89%
 * and resolved in 2.8 seconds.
 *
 * So: every trial here is mounted under a parent that re-renders on a timer,
 * exactly like the real screen, and asked to finish anyway.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useState, useEffect, useRef } from 'react';
import { render, cleanup, act } from '@testing-library/react';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));

const { default: Trial } = await import('../../pages/games/turtle/trials');
const { READY_MS } = await import('../../pages/games/turtle/trials/useReady');
const { KNOT_MS } = await import('../../utils/turtle/escapeTrials');

const CTX = { shell: 5, equipped: undefined, lockScale: 1, lockIndex: 0 };

/**
 * The real screen, reduced to the one thing that mattered: a parent that
 * redraws on a timer and hands the trial a fresh inline callback each time.
 * That is TurtleTycoonGame's satchel countdown plus TrialSandbox's `onDone`,
 * which is exactly the pair that broke this.
 */
function TickingHost({ id, hardness, onVerdict, tickMs = 1000 }) {
  const [, setNow] = useState(0);
  const renders = useRef(0);
  renders.current += 1;
  useEffect(() => {
    const h = setInterval(() => setNow(Date.now()), tickMs);
    return () => clearInterval(h);
  }, [tickMs]);
  return (
    <>
      <span data-testid="renders">{renders.current}</span>
      {/* Inline on purpose — a new identity every render, like both parents. */}
      <Trial id={id} hardness={hardness} ctx={CTX} onDone={(hit) => onVerdict(hit)} />
    </>
  );
}

let pending, nextId, clock;
beforeEach(() => {
  pending = new Map();
  nextId = 1;
  clock = 0;
  vi.stubGlobal('requestAnimationFrame', (cb) => { pending.set(nextId, cb); return nextId++; });
  vi.stubGlobal('cancelAnimationFrame', (id) => { pending.delete(id); });
  vi.stubGlobal('performance', { ...performance, now: () => clock });
  vi.useFakeTimers({ shouldAdvanceTime: false });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const tick = async (ms) => {
  const step = 8;
  for (let left = ms; left > 0; left -= step) {
    const dt = Math.min(step, left);
    clock += dt;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(dt);
      const due = [...pending.entries()];
      pending.clear();
      for (const [, cb] of due) cb(clock);
    });
  }
};

/**
 * The trials that run out on their own — the ones whose clock ENDS the trial.
 *
 * Bubbles is deliberately not here. Its clock only takes the flash away and
 * then it waits for an answer for as long as you like, so "it reaches a
 * verdict by itself" is not true of a working one either. It gets its own case
 * below, on the thing its clock does do.
 */
const DEADLINE = ['ring', 'tumblers', 'crabs', 'current', 'mash', 'knot'];

/**
 * How long to wait before calling a trial stuck.
 *
 * The knot is the longest thing here by a distance — its own limit is the
 * whole trial — so the budget is read off that plus room, rather than being a
 * number somebody has to remember to raise. A trial that has not finished by
 * then is not slow, it is being restarted.
 */
const PATIENCE = KNOT_MS + 5000;

describe('a trial under a parent that redraws every second', () => {
  it.each(DEADLINE)('%s still reaches a verdict', async (id) => {
    /**
     * The whole report in one assertion. A trial whose clock is restarted by
     * the parent's timer can never finish, because every run of it is shorter
     * than the gap between restarts.
     *
     * PATIENCE is DERIVED rather than typed, and that is not tidiness. It was
     * twelve seconds, on the reasoning that the longest trial took about
     * seven — and then the knot's limit was raised from ten seconds to twenty
     * and this case started failing on a trial that was working perfectly.
     * A hand-typed budget in a test about "did it finish" quietly becomes an
     * assertion about how long the longest trial happens to be.
     *
     * Sabotage: put `onDone` back in any one of these dependency arrays and
     * that trial fails here by name while every other test in the repo stays
     * green — which is exactly what happened in production, twice.
     */
    const verdicts = [];
    render(<TickingHost id={id} hardness={3} onVerdict={(h) => verdicts.push(h)} />);
    await tick(READY_MS + PATIENCE);
    expect(verdicts.length, `${id} never finished — its clock is being restarted`)
      .toBeGreaterThan(0);
  });

  it('bubbles still gets from its flash to its answers', async () => {
    // Its clock does not end the trial, it ends the FLASH - so the failure to
    // rule out is a question that never arrives, which is the same unplayable
    // screen by a different route.
    render(<TickingHost id="bubbles" hardness={3} onVerdict={() => {}} />);
    await tick(READY_MS + 6000);
    expect(document.querySelectorAll('.tt-trial-answer').length,
      'the flash never ended, so there was nothing to answer').toBeGreaterThan(0);
  });

  it('THE PARENT REALLY IS REDRAWING, or this file proves nothing', async () => {
    // The guard on the guard. If the ticking host stopped ticking — a changed
    // timer, a test-clock that no longer drives intervals — every case above
    // would pass for the wrong reason and the report would come back a third
    // time.
    render(<TickingHost id="ring" hardness={3} onVerdict={() => {}} />);
    const before = Number(document.querySelector('[data-testid="renders"]').textContent);
    await tick(5000);
    const after = Number(document.querySelector('[data-testid="renders"]').textContent);
    expect(after - before, 'the parent never re-rendered, so nothing was tested')
      .toBeGreaterThanOrEqual(4);
  });

  it('AND THE CLOCK ITSELF IS NOT RESTARTED, measured on the tumbler pin',
    async () => {
      /**
       * The verdict check above would also pass if a trial finished by
       * accident — a restarted clock that happened to be judged on a tap, say.
       * This measures the thing that actually broke: how far the pin gets.
       *
       * In the browser, with the parent ticking, it never passed 26% of its
       * fall in six seconds. It has to reach TUMBLER_CATCH to be catchable at
       * all, so that is the bar.
       */
      const { TUMBLER_CATCH, pinTopPct } = await import('../../utils/turtle/escapeTrials');
      render(<TickingHost id="tumblers" hardness={3} onVerdict={() => {}} />);
      await tick(READY_MS);
      let furthest = 0;
      for (let i = 0; i < 60; i += 1) {
        await tick(40);
        const raw = document.querySelector('.tt-trial-pin')?.style.top || '';
        const m = /^([\d.]+)%$/.exec(raw);
        if (m) furthest = Math.max(furthest, Number(m[1]));
      }
      expect(furthest, 'the pin never became catchable — the fall keeps restarting')
        .toBeGreaterThanOrEqual(pinTopPct(TUMBLER_CATCH));
    });
});
