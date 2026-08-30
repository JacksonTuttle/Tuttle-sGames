/**
 * challengeSummary.test.js — folding Tuttle's Challenges must never bury a box.
 *
 * The card pays loot boxes, and it can now be collapsed. The one thing that
 * makes that safe is the folded header reporting anything still owed. If it
 * ever stops, the screen gets tidier and the player quietly loses a reward
 * they earned, with nothing on screen to tell them — which is the whole reason
 * this is a tested function and not three lines of JSX.
 */
import { describe, it, expect } from 'vitest';
import { challengeSummary } from '../utils/daily/challengeSummary';
import { CHALLENGE_TIERS } from '../utils/daily/challenges';

/** A day with one challenge per tier, each needing 10 of some metric. */
const day = () => Object.fromEntries(CHALLENGE_TIERS.map((t, i) => [
  t.id, { id: `${t.id}-c`, metric: `m${i}`, target: 10, text: 'do a thing' },
]));

const state = (over = {}) => ({ prog: {}, claimedIds: [], freeBoxes: {}, ...over });

describe('the folded challenges header', () => {
  it('says nothing at all before the day has loaded, or for a guest', () => {
    expect(challengeSummary({ today: null, state: state() })).toBe(null);
    expect(challengeSummary({ today: day(), state: state(), guest: true })).toBe(null);
  });

  it('counts nothing when nothing is finished', () => {
    const s = challengeSummary({ today: day(), state: state() });
    expect(s).toEqual({ ready: 0, done: 0, total: 3 });
  });

  it('REPORTS A FINISHED CHALLENGE THAT HAS NOT BEEN CLAIMED', () => {
    // The obvious case: the Claim button is live behind the fold.
    const s = challengeSummary({
      today: day(),
      state: state({ prog: { m0: 10 } }),
    });
    expect(s.ready, 'a claimable challenge is not reported while folded').toBe(1);
    expect(s.done).toBe(1);
  });

  it('AND A CLAIMED ONE WHOSE BOX IS STILL UNOPENED', () => {
    /**
     * The half that is easy to miss, because the challenge itself looks
     * finished and dealt with. The box is banked and the card shows "Open it"
     * — money sitting there behind a fold.
     */
    const s = challengeSummary({
      today: day(),
      state: state({
        prog: { m0: 10 },
        claimedIds: ['uncommon-c'],
        freeBoxes: { [CHALLENGE_TIERS[0].box]: 1 },
      }),
    });
    expect(s.ready, 'a banked, unopened loot box is not reported while folded').toBe(1);
  });

  it('and stops reporting once it is claimed AND opened', () => {
    const s = challengeSummary({
      today: day(),
      state: state({
        prog: { m0: 10 },
        claimedIds: ['uncommon-c'],
        freeBoxes: { [CHALLENGE_TIERS[0].box]: 0 },
      }),
    });
    expect(s.ready, 'the header nags about a challenge that owes nothing').toBe(0);
    expect(s.done, 'a finished challenge stopped counting as finished').toBe(1);
  });

  it('adds up across all three tiers', () => {
    const s = challengeSummary({
      today: day(),
      state: state({
        prog: { m0: 10, m1: 10, m2: 10 },
        claimedIds: ['rare-c'],
        freeBoxes: { [CHALLENGE_TIERS[1].box]: 2 },
      }),
    });
    // uncommon: done, unclaimed. rare: claimed with boxes banked. legendary:
    // done, unclaimed. All three owe something.
    expect(s).toEqual({ ready: 3, done: 3, total: 3 });
  });

  it('survives a day that is missing a tier', () => {
    // resolveDayChallenges can return fewer than three if an admin edit
    // removes one; the header must not throw on the Games page over it.
    const partial = day();
    delete partial.legendary;
    expect(() => challengeSummary({ today: partial, state: state() })).not.toThrow();
    expect(challengeSummary({ today: partial, state: state() }).total).toBe(3);
  });
});
