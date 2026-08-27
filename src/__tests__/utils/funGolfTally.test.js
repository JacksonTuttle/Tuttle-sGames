/**
 * funGolfTally.test.js — what for-fun golf holes count for, and saying so.
 *
 * ── THE COMPLAINT, TWICE ────────────────────────────────────────────────────
 *
 * First "golf isn't counting towards the challenges", then "eagles for golf
 * challenge don't count from the play for fun?". Both times the code was doing
 * exactly what it was designed to: per-hole challenges — eagles, birdies, pars,
 * holes — are scored golf only, because for-fun is unlimited and a challenge
 * you can grind until it lands is not a challenge.
 *
 * What was actually wrong is that nothing anywhere said so, and the one thing
 * for-fun holes DO count for — eighteen of them make a round — was tallied in
 * localStorage and shown to nobody. An invisible tally is indistinguishable
 * from no tally, which is why the answer both times looked like "it counts for
 * nothing".
 *
 * So this pins the tally the screen now reads, and in particular that it counts
 * the hole just played rather than the one before it.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  reportFunGolfHole, funHolesToNextRound, FUN_HOLES_PER_ROUND,
} from '../../utils/daily/challengeHooks';

const DATE = '2026-08-27';

beforeEach(() => { localStorage.clear(); });

describe('what a for-fun hole is worth', () => {
  it('starts a fresh day needing a full round of holes', () => {
    expect(funHolesToNextRound(DATE)).toBe(FUN_HOLES_PER_ROUND);
  });

  it('COUNTS THE HOLE JUST PLAYED, not the one before it', () => {
    // The off-by-one the screen would show: read the tally before reporting and
    // every result card is one hole stale, which for somebody counting down to
    // a round is exactly the number they would notice being wrong.
    reportFunGolfHole('u1', DATE);
    expect(funHolesToNextRound(DATE)).toBe(FUN_HOLES_PER_ROUND - 1);
  });

  it('counts down hole by hole', () => {
    for (let i = 1; i < FUN_HOLES_PER_ROUND; i++) {
      reportFunGolfHole('u1', DATE);
      expect(funHolesToNextRound(DATE), `after ${i}`).toBe(FUN_HOLES_PER_ROUND - i);
    }
  });

  it('completes a round on the eighteenth and starts over', () => {
    let rounds = 0;
    for (let i = 0; i < FUN_HOLES_PER_ROUND; i++) rounds += reportFunGolfHole('u1', DATE);
    expect(rounds).toBe(1);
    // Back to a full round to go, not zero — zero would read as "a round is
    // due" for ever on the result card.
    expect(funHolesToNextRound(DATE)).toBe(FUN_HOLES_PER_ROUND);
  });

  it('never offers a number nobody can act on', () => {
    // Always between 1 and 18: a "0 more for the next one" would be a lie the
    // moment it was painted, and a negative one is nonsense.
    for (let i = 0; i < FUN_HOLES_PER_ROUND * 3; i++) {
      reportFunGolfHole('u1', DATE);
      const left = funHolesToNextRound(DATE);
      expect(left).toBeGreaterThan(0);
      expect(left).toBeLessThanOrEqual(FUN_HOLES_PER_ROUND);
    }
  });

  it('does not carry a part-finished round across midnight', () => {
    // The tally feeds challenges that reset at Central midnight, so a remainder
    // carried over would hand out a cheap round the next morning.
    for (let i = 0; i < 10; i++) reportFunGolfHole('u1', DATE);
    expect(funHolesToNextRound('2026-08-28')).toBe(FUN_HOLES_PER_ROUND);
  });
});
