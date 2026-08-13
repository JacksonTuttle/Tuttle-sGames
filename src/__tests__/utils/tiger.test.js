/**
 * tiger.test.js — the two ceilings, and the economy slot they define.
 *
 * The combat in this game is not verified and cannot be: a tap has no
 * server-visible clock, so "I killed three hundred creatures" is
 * indistinguishable from typing a number. That is stated plainly in the module
 * header and it is not a gap to be tested around — it is the premise.
 *
 * What IS load-bearing is the money, and there are exactly two numbers holding
 * it: a rate per elapsed second and a total per day. Both are mirrored as
 * literals in firestore.rules, because a rule cannot import anything, so the
 * most valuable test in this file is the one that checks the two files still
 * agree. The rest is balance — that a fresh tiger and a maxed one land where
 * they were designed to land, since a curve drifts the moment somebody nudges
 * one number in it.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../utils/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/coinLog', () => ({ logCoins: () => Promise.resolve(true) }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ col, id }),
  getDoc: vi.fn(), setDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(),
  onSnapshot: vi.fn(), increment: vi.fn(), serverTimestamp: vi.fn(),
}));

const t = await import('../../utils/tiger');

const HOUR = 3600000;
const cub = (over = {}) => ({ name: 'Rajah', power: 1, speed: 1, fury: 1, kills: 0, ...over });
const maxed = () => cub({ power: 10, speed: 10, fury: 10 });

/** Tapping alongside his swings roughly quarters a creature's life. The
 *  pacing and the rate-ceiling headroom are both measured against this. */
const KILL_SECONDS_TAPPING = 1.5;

describe('what a tiger is worth', () => {
  it('starts at about a good round of golf a day', () => {
    // The same low end the turtle was balanced against, on purpose.
    expect(t.dailyBudget(cub())).toBe(2000);
  });

  it('reaches the same slot as a maxed turtle', () => {
    // Two games that are meant to be alternatives should not be a choice
    // between one that pays and one that does not.
    expect(t.dailyBudget(maxed())).toBe(100000);
    expect(t.MAX_DAILY).toBe(100000);
  });

  it('rises with every track, not just one', () => {
    // If any single track carried the budget, the other two would be traps.
    for (const track of t.TRACKS) {
      expect(t.dailyBudget(cub({ [track.id]: 10 })), `${track.id} does nothing`)
        .toBeGreaterThan(t.dailyBudget(cub()));
    }
  });

  it('never lets a real tiger exceed the ceiling the rules enforce', () => {
    expect(t.dailyBudget(maxed())).toBeLessThanOrEqual(t.MAX_DAILY);
    expect(t.dailyBudget(cub({ power: 99, speed: 99, fury: 99 }))).toBeLessThanOrEqual(t.MAX_DAILY);
  });

  it('AGREES WITH firestore.rules ON BOTH CEILINGS', () => {
    // The most valuable test here. A rule cannot import, so these are literals
    // over there — and if the curve is re-tuned without them, a maxed player's
    // honest claim starts being refused by the server for no visible reason.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    expect(rules, 'daily ceiling').toContain(`dCoins <= ${t.MAX_DAILY}`);
    expect(rules, 'daily total ceiling').toContain(`earned <= ${t.MAX_DAILY}`);
    expect(rules, 'rate ceiling').toContain(`elapsedMs * ${t.MAX_COINS_PER_SEC}`);
    expect(rules, 'upgrade floor').toContain(`dCoins >= -${t.UPGRADE_COST[t.UPGRADE_COST.length - 1]}`);
  });

  it('keeps the rate ceiling above anything honest play can reach', () => {
    // A whole day's budget claimed in one go still has to fit under the rate
    // ceiling, or the ceiling would refuse the very player it was sized for.
    const secondsToEarnADay = t.MAX_DAILY / t.MAX_COINS_PER_SEC;
    expect(secondsToEarnADay).toBeGreaterThan(600);   // not claimable in a blink
    expect(secondsToEarnADay).toBeLessThan(7200);     // and not an all-day grind
  });
});

describe('idle, and what tapping is for', () => {
  it('pays about forty percent of the budget over a full day', () => {
    const day = t.idlePerHour(maxed()) * 24;
    expect(day / t.dailyBudget(maxed())).toBeCloseTo(t.IDLE_SHARE, 2);
  });

  it('makes active play worth roughly two and a half times idle', () => {
    // Much higher and tapping is pointless; much lower and the game punishes
    // anybody who cannot sit and tap, which is most people most of the time.
    expect(1 / t.IDLE_SHARE).toBeGreaterThan(2);
    expect(1 / t.IDLE_SHARE).toBeLessThan(3);
  });

  it('stops piling up after half a day', () => {
    // A week away must not be a week of income, and a normal night must lose
    // nothing.
    const him = maxed();
    expect(t.idleCoins(him, Date.now() - 8 * HOUR)).toBeGreaterThan(0);
    expect(t.idleCoins(him, Date.now() - 8 * HOUR)).toBeLessThan(t.idleCap(him));
    expect(t.idleCoins(him, Date.now() - 7 * 24 * HOUR)).toBe(t.idleCap(him));
  });

  it('pays nothing before the first stamp lands', () => {
    expect(t.idleCoins(maxed(), 0)).toBe(0);
    expect(t.idleCoins(maxed(), null)).toBe(0);
  });

  it('never pays for time that has not happened', () => {
    expect(t.idleCoins(maxed(), Date.now() + 10 * HOUR)).toBe(0);
  });
});

describe('the fight itself', () => {
  it('hits harder on every track that should make it hit harder', () => {
    expect(t.tapDamage(cub({ power: 10 }))).toBeGreaterThan(t.tapDamage(cub()));
    expect(t.swingDamage(cub({ speed: 10 }))).toBeGreaterThan(t.swingDamage(cub()));
    expect(t.critChance(cub({ fury: 10 }))).toBeGreaterThan(t.critChance(cub()));
    expect(t.critMult(cub({ fury: 10 }))).toBeGreaterThan(t.critMult(cub()));
  });

  it('never swings so fast it is a lag spike', () => {
    expect(t.swingInterval(maxed())).toBeGreaterThanOrEqual(220);
    expect(t.swingInterval(cub())).toBeLessThanOrEqual(1100);
  });

  it('never crits more than half the time', () => {
    expect(t.critChance(cub({ fury: 99 }))).toBeLessThanOrEqual(0.5);
  });

  it('KEEPS A KILL ABOUT THE SAME LENGTH AT EVERY RANK', () => {
    // The design decision this game hangs on. Creatures grow WITH the tiger,
    // so what actually rises is what a kill pays. Left to run away instead,
    // the numbers reach the millions by the evening and — with a hard daily
    // cap — that only means reaching the cap sooner and then stopping, which
    // is the worst possible pacing.
    for (const him of [cub(), cub({ speed: 5, fury: 5 }), maxed()]) {
      const seconds = t.creatureHp(him) / t.dps(him);
      expect(seconds).toBeCloseTo(t.KILL_SECONDS, 0);
    }
  });

  it('always has a creature to show, whatever the counter says', () => {
    for (const n of [0, 1, 5, 6, 12345, -3]) {
      expect(t.FOES).toContain(t.foeAt(n));
    }
  });

  it('pays a kill in step with the budget, so the two cannot drift', () => {
    expect(t.coinsPerKill(maxed()) * t.KILLS_FOR_BUDGET)
      .toBeCloseTo(t.dailyBudget(maxed()), 0);
  });

  it('PACES AN ACTIVE SESSION AT ABOUT THREE QUARTERS OF AN HOUR', () => {
    // Tapping roughly quarters the time a creature takes, so this is the
    // stopwatch the pacing dial is set against. Ten minutes finishes the game
    // before lunch; three hours makes it a job.
    const tappingKillSeconds = KILL_SECONDS_TAPPING;
    const minutes = (t.KILLS_FOR_BUDGET * tappingKillSeconds) / 60;
    expect(minutes).toBeGreaterThan(30);
    expect(minutes).toBeLessThan(60);
  });

  it('LEAVES AN ACTIVE PLAYER HEADROOM UNDER THE RATE CEILING', () => {
    // The one that would break the game silently: if the hardest-playing
    // honest player earns faster than the ceiling allows, the server starts
    // refusing exactly the people who play the most.
    const seconds = t.KILLS_FOR_BUDGET * KILL_SECONDS_TAPPING;
    const perSecond = t.MAX_DAILY / seconds;
    expect(perSecond).toBeLessThan(t.MAX_COINS_PER_SEC * 0.85);
  });
});

describe("today's budget", () => {
  it('is the whole budget with nothing spent', () => {
    expect(t.remainingToday(maxed(), {})).toBe(100000);
  });

  it('comes down as it is spent', () => {
    const user = { tgDate: t.todayKey(), tgEarnedToday: 30000 };
    expect(t.remainingToday(maxed(), user)).toBe(70000);
  });

  it('IGNORES YESTERDAY, and never goes negative', () => {
    expect(t.remainingToday(maxed(), { tgDate: '1999-01-01', tgEarnedToday: 99999 }))
      .toBe(100000);
    expect(t.remainingToday(cub(), { tgDate: t.todayKey(), tgEarnedToday: 999999 })).toBe(0);
  });
});

describe('naming him', () => {
  it('takes an ordinary name', () => {
    expect(t.validateTigerName('Rajah')).toBeNull();
  });

  it('refuses an empty one, an overlong one, and one full of symbols', () => {
    expect(t.validateTigerName('  ')).toMatch(/name/i);
    expect(t.validateTigerName('x'.repeat(t.MAX_NAME_LEN + 1))).toMatch(/characters/i);
    expect(t.validateTigerName('<script>')).toMatch(/letters/i);
  });
});
