/**
 * golfChallengeCredit.test.js — golf actually counting towards challenges.
 *
 * Reported as "golf isn't counting", and it was two separate things:
 *
 *   1. A WEEKLY ROUND THAT DID NOT BEAT YOUR BEST COUNTED FOR NOTHING.
 *      `reportGolfRound` had been written inside the branch that decides
 *      whether the card is worth STORING, and a worse card is not. So "finish
 *      a round of golf" quietly meant "finish your best round yet", and once
 *      somebody's best got good, an afternoon of golf moved the bar not at
 *      all. roundFinishPlan now answers the two questions apart.
 *
 *   2. FOR-FUN HOLES COUNTED FOR NOTHING AT ALL. They are five at a time and
 *      unlimited, so they are not a round — but eighteen of them are
 *      eighteen holes of golf, and they now add up to one.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ bumps: [], today: '2026-08-22' }));

vi.mock('../../utils/daily/challengeProgress', () => ({
  bumpChallenge: (uid, metric, amount) => { h.bumps.push({ uid, metric, amount }); },
}));
vi.mock('../../utils/golf/dailyGolf', () => ({ todayDateStr: () => h.today }));

const hooks = await import('../../utils/daily/challengeHooks');
const { roundFinishPlan } = await import('../../pages/games/dailyGolf/utils/roundFinish');

const rounds = () => h.bumps.filter(b => b.metric === 'golfRounds')
  .reduce((a, b) => a + b.amount, 0);

beforeEach(() => { h.bumps = []; h.today = '2026-08-22'; localStorage.clear(); });
afterEach(() => { localStorage.clear(); });

describe('a finished round counts, whatever it scored', () => {
  it('COUNTS A WEEKLY ROUND THAT DID NOT BEAT THE BEST', () => {
    // The bug, stated as a case: 61 against a stored 54.
    const plan = roundFinishPlan({ tour: false, myBest: { totalStrokes: 54 }, totalStrokes: 61 });
    expect(plan.countsAsRound, 'a worse round counted for nothing').toBe(true);
    expect(plan.submitsWeeklyBest, 'a worse round was written to the board').toBe(false);
    expect(plan.beatBest).toBe(false);
  });

  it('counts a weekly round that DID beat the best, and stores it', () => {
    const plan = roundFinishPlan({ tour: false, myBest: { totalStrokes: 61 }, totalStrokes: 54 });
    expect(plan.countsAsRound).toBe(true);
    expect(plan.submitsWeeklyBest).toBe(true);
    expect(plan.beatBest).toBe(true);
  });

  it('counts a first round, when there is no best to beat', () => {
    const plan = roundFinishPlan({ tour: false, myBest: null, totalStrokes: 80 });
    expect(plan.countsAsRound).toBe(true);
    expect(plan.submitsWeeklyBest).toBe(true);
  });

  it('COUNTS A TOURNAMENT ROUND, and posts the card either way', () => {
    for (const total of [40, 100]) {
      const plan = roundFinishPlan({ tour: true, myBest: { totalStrokes: 54 }, totalStrokes: total });
      expect(plan.countsAsRound, `tournament round of ${total}`).toBe(true);
      expect(plan.postsTournamentCard, 'the attempt was not posted').toBe(true);
      expect(plan.submitsWeeklyBest, 'a tournament card went to the weekly board').toBe(false);
    }
  });

  it('treats a stored document with no card as nothing to beat', () => {
    // A forfeit leaves exactly that behind.
    const plan = roundFinishPlan({ tour: true, myBest: { attempts: 1 }, totalStrokes: 70 });
    expect(plan.beatBest).toBe(true);
    expect(plan.countsAsRound).toBe(true);
  });

  it('HAS NO CONDITION ON COUNTING AT ALL', () => {
    // The property rather than the cases: nothing about the score, the
    // competition, or the stored best may ever make a finished round not
    // count. This is the one that fails if a future `if` creeps back.
    for (const tour of [true, false]) {
      for (const best of [null, { totalStrokes: 30 }, { totalStrokes: 200 }]) {
        for (const total of [30, 54, 200]) {
          expect(roundFinishPlan({ tour, myBest: best, totalStrokes: total }).countsAsRound,
            `tour=${tour} best=${best?.totalStrokes} shot=${total}`).toBe(true);
        }
      }
    }
  });
});

describe('for-fun holes adding up to a round', () => {
  const play = (n) => { for (let i = 0; i < n; i += 1) hooks.reportFunGolfHole('me'); };

  it('IS EIGHTEEN HOLES, not one for-fun round', () => {
    // The mode deals five at a time, so a round of it is not a round of golf.
    expect(hooks.FUN_HOLES_PER_ROUND).toBe(18);
  });

  it('COUNTS NOTHING BEFORE THE EIGHTEENTH', () => {
    play(17);
    expect(rounds(), 'a round was credited early').toBe(0);
    expect(hooks.funHolesBanked(), 'the tally is not being kept').toBe(17);
  });

  it('CREDITS ONE ROUND ON THE EIGHTEENTH', () => {
    play(18);
    expect(rounds()).toBe(1);
    expect(hooks.funHolesBanked(), 'the tally did not reset after paying out').toBe(0);
  });

  it('KEEPS COUNTING — thirty-six holes are two rounds', () => {
    play(36);
    expect(rounds()).toBe(2);
  });

  it('carries the remainder ACROSS for-fun rounds, since each deals five', () => {
    play(5); play(5); play(5);      // three for-fun rounds, fifteen holes
    expect(rounds()).toBe(0);
    play(3);
    expect(rounds(), 'the tally was thrown away between for-fun rounds').toBe(1);
  });

  it('THROWS THE REMAINDER AWAY AT MIDNIGHT, with the challenges', () => {
    // The counters this feeds reset at Central midnight. Seventeen holes left
    // over from yesterday would be a round handed out for one hole today.
    play(17);
    h.today = '2026-08-23';
    expect(hooks.funHolesBanked(), 'yesterday\'s tally is still banked').toBe(0);
    play(1);
    expect(rounds(), 'yesterday\'s holes paid out today').toBe(0);
  });

  it('credits the round it belongs to and nothing else', () => {
    play(18);
    const golf = h.bumps.filter(b => b.metric.startsWith('golf'));
    expect(golf.map(b => b.metric), 'for-fun play credited a per-hole challenge')
      .toEqual(['golfRounds']);
  });

  it('survives storage being unavailable rather than throwing', () => {
    // Private mode, a full quota, an embedded browser. A challenge counter
    // must never be able to break a golf hole.
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new Error('nope'); };
    try {
      expect(() => hooks.reportFunGolfHole('me')).not.toThrow();
    } finally {
      Storage.prototype.setItem = real;
    }
  });
});
