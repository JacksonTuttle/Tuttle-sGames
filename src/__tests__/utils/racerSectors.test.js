/**
 * racerSectors.test.js — what a Daily Racer run actually credits.
 *
 * WHY A REAL TEST AND NOT THE ONE THAT ALREADY EXISTED. The guard for "practice
 * runs count" was a search through DailyRacerGame.jsx checking that the call to
 * reportRacerRun appeared BEFORE the official-run branch. That is a proxy for
 * the thing that matters, and a weak one: it passes if the call is above the
 * branch and does nothing, and it says nothing at all about which counters a
 * run bumps. Everything below calls the hook and reads what came out.
 *
 * The bug it was written for: a purple sector credited the purple counters and
 * nothing else, so a player who took all three sectors purple made ZERO
 * progress on "set 11 green sectors" — a challenge that got harder the better
 * they drove.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';

const bumps = [];
vi.mock('../../utils/daily/challengeProgress', () => ({
  bumpChallenge: (uid, metric, n) => bumps.push({ uid, metric, n }),
}));

const { reportRacerRun } = await import('../../utils/daily/challengeHooks');
const { METRICS, BASE_CHALLENGES } = await import('../../utils/daily/challenges');

/** What one run credited, as { metric: total }. */
const run = (colors) => {
  bumps.length = 0;
  reportRacerRun('me', colors);
  const out = {};
  for (const b of bumps) out[b.metric] = (out[b.metric] || 0) + b.n;
  return out;
};

beforeEach(() => { bumps.length = 0; });

describe('what a run credits', () => {
  it('COUNTS A PURPLE AS A GREEN TOO', () => {
    // The ask, and the reason for it: the two are the same achievement at two
    // strengths. Green beats your own best today; purple beats the whole
    // field's, and the field includes you — so a purple has almost always
    // passed your own best on the way.
    const out = run(['purple', 'purple', 'purple']);
    expect(out.racerPurples, 'three purples were not counted as purples').toBe(3);
    expect(out.racerGreens, 'a perfect run made no progress on green sectors').toBe(3);
  });

  it('COUNTS A MIXED LAP ONCE EACH, and does not double a green', () => {
    const out = run(['purple', 'green', 'yellow']);
    expect(out.racerGreens, 'a purple and a green should be two').toBe(2);
    expect(out.racerPurples).toBe(1);
    expect(out.racerRuns).toBe(1);
  });

  it('STILL COUNTS A PLAIN GREEN', () => {
    const out = run(['green', 'green', 'yellow']);
    expect(out.racerGreens).toBe(2);
    expect(out.racerPurples, 'a green was credited as a purple').toBeUndefined();
  });

  it('CREDITS NOTHING COLOURED FOR A YELLOW LAP, but still counts the run', () => {
    // The inverted half. If every colour credited everything, all four cases
    // above would pass on a hook that simply bumped every counter.
    const out = run(['yellow', 'yellow', 'yellow']);
    expect(out.racerRuns).toBe(1);
    expect(out.racerGreens, 'a yellow lap set green sectors').toBeUndefined();
    expect(out.racerPurples, 'a yellow lap set purple sectors').toBeUndefined();
    expect(out.racerPurpleRun).toBeUndefined();
  });

  it('KEEPS "IN ONE RUN" A HIGH-WATER MARK, not a running total', () => {
    // racerPurpleRun is mode 'best', so three separate purples must not read
    // as a perfect lap.
    expect(METRICS.racerPurpleRun.mode).toBe('best');
    expect(run(['purple', 'purple', 'purple']).racerPurpleRun).toBe(3);
    expect(run(['purple', 'yellow', 'yellow']).racerPurpleRun).toBe(1);
  });

  it('COUNTS A RUN WITH NO SECTOR TIMES AT ALL', () => {
    // The results screen passes an empty array when a lap did not record three
    // sectors. That must still be a finished run, or racerRuns quietly
    // undercounts on exactly the laps that go wrong.
    expect(run([]).racerRuns).toBe(1);
    expect(run(null).racerRuns).toBe(1);
    expect(run('purple').racerRuns, 'a string was treated as three sectors').toBe(1);
  });

  it('CANNOT EXCEED WHAT A DAY HOLDS, at the top of the ladder', () => {
    // Four runs of three sectors is twelve, whatever colour they come out, and
    // nothing may ask for a thirteenth — including now that purple counts
    // toward green, which is the change most likely to have broken this.
    const perDay = 4 * 3;
    for (const metric of ['racerGreens', 'racerPurples']) {
      const top = Math.max(...BASE_CHALLENGES.filter(c => c.metric === metric).map(c => c.target));
      expect(top, `${metric} asks for more than a day holds`).toBeLessThanOrEqual(perDay);
    }
    // And a full day of perfect runs really does reach the top green target.
    let greens = 0;
    for (let i = 0; i < 4; i++) greens += run(['purple', 'purple', 'purple']).racerGreens;
    const topGreen = Math.max(
      ...BASE_CHALLENGES.filter(c => c.metric === 'racerGreens').map(c => c.target));
    expect(greens, 'a perfect day cannot finish the hardest green challenge')
      .toBeGreaterThanOrEqual(topGreen);
  });

  it('SAYS SO ON THE CHALLENGE ITSELF', () => {
    // A rule the player cannot see is a rule they will assume the other way
    // round — and this one looks like a bug from the outside: purple sectors
    // appearing to do nothing for a green challenge.
    const green = BASE_CHALLENGES.find(c => c.metric === 'racerGreens');
    expect(green.text.toLowerCase(), 'the challenge does not mention purple')
      .toContain('purple');
  });
});

describe('practice runs, measured rather than inferred', () => {
  it('IS CALLED OUTSIDE THE OFFICIAL-RUN BRANCH', () => {
    // Kept from the case this file replaces, because it is the one thing a
    // unit test of the hook genuinely cannot see: WHERE the game calls it. The
    // official run is once a day, so a hook fired only there would leave every
    // racer challenge unattemptable the moment it is used.
    const game = fs.readFileSync('src/pages/games/dailyRacer/DailyRacerGame.jsx', 'utf8');
    const call = game.indexOf('reportRacerRun(');
    const officialOnly = game.indexOf('if (!isPracticeRef.current && user) {');
    expect(call, 'no game calls reportRacerRun').toBeGreaterThan(-1);
    expect(officialOnly, 'the official-run branch has been renamed — this guard is now blind')
      .toBeGreaterThan(-1);
    expect(call, 'the racer hook only fires on official runs').toBeLessThan(officialOnly);
  });

  it('COLOURS A PRACTICE LAP FROM THE SAME ARRAY THE SCREEN PAINTS', () => {
    // The other half of the promise: a challenge can never credit a purple the
    // player was not shown, because both read one array.
    const game = fs.readFileSync('src/pages/games/dailyRacer/DailyRacerGame.jsx', 'utf8');
    expect(game, 'the results screen and the challenge read different arrays')
      .toContain('reportRacerRun(user.uid, sectorColors || [])');
    expect(game).toContain('setLastSectorColors(sectorColors)');
  });
});
