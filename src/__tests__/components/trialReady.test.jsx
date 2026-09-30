/**
 * trialReady.test.jsx — a timed trial does not start before the player can
 * read it.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "This one feels broken", with a screenshot of Close the ring mid-close on
 * the Great Voyage. Nothing was broken, which is why it was worse than a bug:
 * that trial's whole life on that road is 1,240 milliseconds, it started the
 * instant it appeared, and it gives ONE moment. So the sequence was: the trial
 * arrives, the player reads "Tap as the ring closes on the mark", looks up,
 * and a life is already gone. The instruction and the clock were racing and
 * the clock always won.
 *
 * Three tumblers dropped its first pin in 725ms on the same road, and Against
 * the current and Fish not crabs both started moving on mount. All of them now
 * wait a beat (useReady), and this file is what keeps them waiting.
 *
 * ── WHY THE ASSERTION IS "NO VERDICT YET" ───────────────────────────────────
 *
 * Reading the "Ready..." label would pass on a trial that printed the word
 * while its clock ran underneath - which is exactly the bug, with a label on
 * it. What matters is that the trial has not JUDGED anything: no verdict can
 * be reported, for or against, until the beat has passed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import fs from 'node:fs';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));

const { default: Trial } = await import('../../pages/games/turtle/trials');
const { READY_MS } = await import('../../pages/games/turtle/trials/useReady');
const { TRIALS, ROCK_FROM } = await import('../../utils/turtle/escapeTrials');

/**
 * The trials that start a clock of their own on arrival. The others - Odd one
 * out, Slip past him, Steady hand (which starts on the press) and Memory chain
 * (which plays its sequence and only then takes an answer) - cannot run out
 * from under anybody, so there is nothing here to hold.
 *
 * Untie the knot moved ONTO this list when it was given a ten-second limit,
 * and the case at the bottom of this file is what made that happen rather than
 * being remembered: it reads every trial's source and fails a timed one that
 * is not guarded. It caught this the moment the clock was added.
 */
const TIMED = ['ring', 'tumblers', 'crabs', 'current', 'mash', 'bubbles', 'knot'];

/**
 * ── WHAT "THE CLOCK HAS NOT STARTED" LOOKS LIKE, PER TRIAL ──────────────────
 *
 * The first version of this file asserted only that no VERDICT had been
 * reported before the beat, and that is worthless for the trial the report was
 * about: an unguarded ring at band 5 does not report its miss until 1,500ms,
 * which is after the beat anyway. Starting the ring's clock on mount again -
 * the exact reported bug - left the case green.
 *
 * So each timed trial is checked on the thing that MOVES. A clock that has not
 * started has not moved anything, and that is observable in the node the
 * animation writes to, which is where a player sees it too.
 */
const notMoved = {
  // The ring is written a transform every frame; before the beat it must
  // still be sitting at the size it was drawn at.
  ring: () => {
    const el = document.querySelector('.tt-trial-ring');
    return { what: 'the ring closed', still: /scale\(3\)/.test(el?.style.transform || '') };
  },
  // The pin's `top` is written every frame; untouched it is the empty string.
  tumblers: () => {
    const el = document.querySelector('.tt-trial-pin');
    return { what: 'the pin fell', still: (el?.style.top || '') === '' };
  },
  /**
   * The rock row's `top`, which is written every frame.
   *
   * THIS USED TO READ `style.transform`, AND THAT WENT VACUOUS UNDER IT. The
   * row was moved with translateY(%) until "these are the games that don't
   * work" — a percentage in a transform is a percentage of the ELEMENT, so a
   * 26px row shuffled 26px at the top of a 170px stage and never reached the
   * swimmer at all. The fix writes `top` instead, at which point "transform is
   * still empty" became a sentence about a property nothing sets: true for
   * ever, whatever the clock did.
   *
   * So it reads the property the component actually writes, and compares
   * against the row's own starting position rather than against the empty
   * string — the row now starts off the top of the stage, so "untouched" has a
   * value rather than being blank.
   */
  current: () => {
    const el = document.querySelector('.tt-trial-rocks');
    return {
      what: 'the rocks moved',
      still: (el?.style.top || '') === `${ROCK_FROM}%`,
    };
  },
  // These three have no animation - their clock is a deadline, so the thing
  // that must not have happened is the verdict.
  crabs: () => ({ what: 'the field timed out', still: true }),
  mash: () => ({ what: 'the rope slipped', still: true }),
  // The knot gained a ten-second limit, so it joined this list. Its clock is a
  // deadline with nothing animating, so the thing that must not have happened
  // is the verdict - and, visibly, the countdown must not have started.
  knot: () => ({ what: 'the knot ran down', still: true }),
  // The flash IS the question, so it must not have been shown yet.
  bubbles: () => ({
    what: 'the bubbles flashed',
    still: document.querySelectorAll('.tt-trial-bubbles span').length === 0,
  }),
};

const CTX = { shell: 5, equipped: undefined, lockScale: 1, lockIndex: 0 };

/**
 * ── A HAND-CRANKED FRAME CLOCK, AND WHY THIS FILE NEEDS ONE ─────────────────
 *
 * Three of these trials animate with requestAnimationFrame, which jsdom never
 * runs. Without this the ring and the pin would sit exactly where they were
 * drawn no matter how much time passed - so "it has not moved yet" would be
 * true for the whole test whatever the component did, and the case would be
 * decoration. Caught by sabotage: starting the ring's clock on mount again,
 * which is the reported bug, left it green.
 *
 * So frames are driven here, off the same clock the components read through
 * performance.now() - one clock, as it is in a browser.
 */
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

/** Advance everything together: timers, the clock, and the frames. */
const tick = async (ms) => {
  const step = 16;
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

describe('a timed trial waits for the player', () => {
  it.each(TIMED)('%s has not started at all before the beat has passed', async (id) => {
    const verdicts = [];
    render(<Trial id={id} hardness={5} ctx={CTX} onDone={(hit) => verdicts.push(hit)} />);

    // Hardness 5 on purpose: the shortest version of every trial, so this is
    // the case where the clock would have beaten the reader by the most.
    await tick(READY_MS - 50);

    expect(verdicts, `${id} judged the player while they were still reading`)
      .toEqual([]);
    const { what, still } = notMoved[id]();
    expect(still, `${what} while the player was still reading the blurb`).toBe(true);
  });

  it('AND THE RING DOES START once the beat has passed', async () => {
    // The other half: a beat that never ended would be a trial nobody can
    // play, which is the same screen from the player's side.
    render(<Trial id="ring" hardness={5} ctx={CTX} onDone={() => {}} />);
    await tick(READY_MS + 300);
    const el = document.querySelector('.tt-trial-ring');
    expect(/scale\(3\)/.test(el?.style.transform || ''),
      'the ring never started closing').toBe(false);
  });

  it('EVERY TIMED TRIAL IS ON THE LIST, or one of them starts unguarded', () => {
    /**
     * The list above is hand-written, so it can go stale the moment a
     * thirteenth trial arrives - and a timed trial missing from it is exactly
     * the bug that was reported, shipped again with a test that says nothing.
     *
     * So: the file for every trial in the registry must either import useReady
     * or be one of the ones named here as not needing it, with the reason.
     */
    const untimedByDesign = {
      lockpick: 'the needle sweeps for ever; there is no deadline to miss',
      oddOne: 'no clock at all - a wrong tap is the only way to lose',
      dodge: 'no clock at all',
      steady: 'the clock starts on the press, so the player starts it',
      chain: 'plays its sequence first and only then takes an answer',
    };
    const names = {
      lockpick: 'Lockpick', mash: 'Mash', oddOne: 'OddOne', dodge: 'Dodge',
      steady: 'Steady', bubbles: 'Bubbles', ring: 'Ring', crabs: 'Crabs',
      tumblers: 'Tumblers', chain: 'Chain', knot: 'Knot', current: 'Current',
    };
    for (const t of TRIALS) {
      const file = `src/pages/games/turtle/trials/${names[t.id]}.jsx`;
      const src = fs.readFileSync(file, 'utf8');
      const guarded = src.includes('useReady');
      if (untimedByDesign[t.id]) {
        expect(guarded, `${t.id} is listed as needing no beat but takes one`).toBe(false);
      } else {
        expect(guarded, `${t.id} starts a clock with no beat in front of it`).toBe(true);
        expect(TIMED, `${t.id} is guarded but not covered above`).toContain(t.id);
      }
    }
  });
});
