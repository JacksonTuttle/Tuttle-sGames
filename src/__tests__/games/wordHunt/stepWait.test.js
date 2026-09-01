/**
 * stepWait.test.js — the reveal must not restart its own step.
 *
 * Reported as "when a game ends it will end for the host quickly but it won't
 * end for the others that joined. So the host will see the final score WAY
 * before the others."
 *
 * The reveal holds each step on screen with a setTimeout, in an effect that
 * depends on the steps array. That array is rebuilt from `entries`, which is a
 * fresh array on every Firestore snapshot — so every entry that lands re-runs
 * the effect, and the effect used to clear the pending timeout and start the
 * step again from full. The host's entries settle first, so the host's reveal
 * marches; a phone that joined keeps receiving entries after the reveal opens
 * and has its current step reset by each one.
 *
 * Holding the step's END TIME instead of its duration makes a re-render resume
 * the remaining wait.
 */
import { describe, it, expect } from 'vitest';
import { stepWait } from '../../../pages/games/wordHunt/utils/wordHuntRoom';

describe('holding a reveal step open', () => {
  it('starts a fresh step running for its full time', () => {
    const { deadline, wait } = stepWait({ deadline: 0, ms: 1400, now: 1000 });
    expect(wait).toBe(1400);
    expect(deadline).toBe(2400);
  });

  it('RESUMES a step already running, rather than starting it over', () => {
    // The bug, stated directly. Half a step has elapsed and a snapshot lands.
    const first = stepWait({ deadline: 0, ms: 2200, now: 1000 });
    const resumed = stepWait({ deadline: first.deadline, ms: 2200, now: 2100 });
    expect(resumed.deadline, 'the deadline moved').toBe(first.deadline);
    expect(resumed.wait, 'the step restarted instead of resuming').toBe(1100);
  });

  it('does not drift however many snapshots arrive mid-step', () => {
    /**
     * The shape of the real failure: six players is six entry writes plus
     * cache echoes, so the effect can re-run a dozen times inside one step. The
     * step must still end when it was always going to.
     */
    let deadline = 0;
    let wait = 0;
    const start = 5000;
    ({ deadline, wait } = stepWait({ deadline, ms: 1400, now: start }));
    for (let i = 1; i <= 12; i++) {
      ({ deadline, wait } = stepWait({ deadline, ms: 1400, now: start + i * 100 }));
    }
    expect(deadline).toBe(start + 1400);
    expect(start + 1200 + wait, 'the step no longer ends when it should')
      .toBe(start + 1400);
  });

  it('fires immediately for a deadline that has already passed', () => {
    // A phone asleep through a reveal comes back to a deadline in the past. It
    // should move on, not sit on a negative timer or wait a fresh full step.
    const { wait } = stepWait({ deadline: 900, ms: 1400, now: 5000 });
    expect(wait).toBe(1400);
  });

  it('never returns a negative wait', () => {
    for (const now of [0, 1, 999, 1000, 1001, 99999]) {
      expect(stepWait({ deadline: 1000, ms: 1400, now }).wait).toBeGreaterThanOrEqual(0);
    }
  });

  it('treats a missing deadline as a fresh step', () => {
    // First step of a reveal, and every step after one completes — the caller
    // clears the ref to 0 rather than tracking a separate "started" flag.
    for (const empty of [0, null, undefined]) {
      expect(stepWait({ deadline: empty, ms: 1400, now: 2000 }).wait).toBe(1400);
    }
  });
});
