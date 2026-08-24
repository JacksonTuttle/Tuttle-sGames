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
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/economy/coinLog', () => ({ logCoins: () => Promise.resolve(true) }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ col, id }),
  getDoc: vi.fn(), setDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(),
  onSnapshot: vi.fn(), increment: vi.fn(), serverTimestamp: vi.fn(),
}));

const t = await import('../../utils/turtle/tiger');

const HOUR = 3600000;
const cub = (over = {}) => ({ huntName: 'Rajah', huntPower: 1, huntSpeed: 1, huntFury: 1, huntKills: 0, ...over });
const maxed = () => cub({ huntPower: 10, huntSpeed: 10, huntFury: 10 });
/** Maxed AND at the top of his own prestige ladder — the best legitimate
 *  tiger there is, and therefore the one the rules' ceilings are cut to. */
const topped = () => cub({ huntPower: 10, huntSpeed: 10, huntFury: 10, huntPrestige: 10 });

/** Tapping alongside his swings roughly quarters a creature's life. The
 *  pacing and the rate-ceiling headroom are both measured against this. */
const KILL_SECONDS_TAPPING = 1.5;

describe('what a tiger is worth', () => {
  it('IS THE GAP A TURTLE LEAVES, not a second income', () => {
    // It was worth 100,000 a day when it was its own game, because a separate
    // game that pays nothing is not one. Folded into the tycoon that would
    // have been a straight doubling — one game paying 200,000 a day, twice
    // what everything else was balanced against.
    expect(t.dailyBudget(cub())).toBe(600);
    expect(t.dailyBudget(maxed())).toBe(30000);
    // And the ceiling is the top of BOTH ladders, because the rules cannot see
    // a tiger to read a prestige level off.
    expect(t.dailyBudget(topped())).toBe(75000);
    expect(t.MAX_DAILY).toBe(75000);
  });

  it('leaves the tycoon a quarter better off, not twice', () => {
    // A perfectly-played maxed turtle already makes about 114,000 a day. The
    // combined top has to read as a bonus for playing actively rather than as
    // a second full game bolted on.
    //
    // MEASURED AT MATCHING POINTS ON THE TWO LADDERS, which is the whole point
    // of the tiger having one. A tiger who has never prestiged beside a turtle
    // who has done it twenty-five times is not a balance question, it is the
    // gap this was built to close.
    const turtlePerDay = 114000;
    const combined = turtlePerDay + t.dailyBudget(maxed());
    expect(combined / turtlePerDay).toBeGreaterThan(1.1);
    expect(combined / turtlePerDay).toBeLessThan(1.4);
  });

  it('KEEPS THE ACTIVE HALF WORTH PLAYING at the top of both ladders', () => {
    // The reason this exists. The turtle's income multiplies as it goes round
    // and the hunt's did not, so the further in a player got, the smaller the
    // active half became beside the patient one — a drift nobody chose.
    //
    // Numbers from src/utils/turtle.js at prestige 25: the idle trickle alone
    // is 78,912 a day, and a day of well-chained quests is about 300,000.
    const turtleIdlePerDay = 78912;
    const turtleQuestsPerDay = 300000;
    expect(t.MAX_DAILY).toBeGreaterThan(turtleIdlePerDay * 0.5);
    // And still a limb rather than the whole animal: the patient half must
    // remain the larger one, or the tycoon stops being a game about waiting.
    expect(t.MAX_DAILY).toBeLessThan(turtleQuestsPerDay);
  });

  it('rises with every track, not just one', () => {
    // If any single track carried the budget, the other two would be traps.
    for (const track of t.TRACKS) {
      expect(t.dailyBudget(cub({ [t.trackField(track.id)]: 10 })), `${track.id} does nothing`)
        .toBeGreaterThan(t.dailyBudget(cub()));
    }
  });

  it('never lets a real tiger exceed the ceiling the rules enforce', () => {
    expect(t.dailyBudget(maxed())).toBeLessThanOrEqual(t.MAX_DAILY);
    expect(t.dailyBudget(topped())).toBeLessThanOrEqual(t.MAX_DAILY);
    expect(t.dailyBudget(cub({ huntPower: 99, huntSpeed: 99, huntFury: 99 }))).toBeLessThanOrEqual(t.MAX_DAILY);
    // Nonsense off the document must not lift the ceiling either — the level
    // is clamped, so a hand-edited 99 is worth exactly what 10 is.
    expect(t.dailyBudget(cub({ huntPower: 99, huntSpeed: 99, huntFury: 99, huntPrestige: 99 })))
      .toBeLessThanOrEqual(t.MAX_DAILY);
  });

  it('AGREES WITH firestore.rules ON BOTH CEILINGS', () => {
    // The most valuable test here. A rule cannot import, so these are literals
    // over there — and if the curve is re-tuned without them, a maxed player's
    // honest claim starts being refused by the server for no visible reason.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    expect(rules, 'daily ceiling').toContain(`dCoins <= ${t.MAX_DAILY}`);
    expect(rules, 'daily total ceiling').toContain(`earned <= ${t.MAX_DAILY}`);
    expect(rules, 'rate ceiling').toContain(`elapsedMs * ${t.MAX_COINS_PER_SEC}`);
    // The prestige cap belongs on this list for the same reason: the daily
    // ceiling above is DERIVED from it, so the two drifting apart means either
    // a rung nobody can climb or a ceiling wider than any honest tiger needs.
    const huntPrestigeRule = /function isHuntPrestige\(\)[\s\S]*?\n {4}\}/.exec(rules)[0];
    expect(huntPrestigeRule, 'hunt prestige cap')
      .toContain(`next <= ${t.MAX_HUNT_PRESTIGE}`);
    expect(rules, 'upgrade floor').toContain(`dCoins >= -${t.UPGRADE_COST[t.UPGRADE_COST.length - 1]}`);
  });

  it('keeps the rate ceiling above anything honest play can reach', () => {
    // A whole day's budget claimed in one go still has to fit under the rate
    // ceiling, or the ceiling would refuse the very player it was sized for.
    const secondsToEarnADay = t.MAX_DAILY / t.MAX_COINS_PER_SEC;
    expect(secondsToEarnADay).toBeGreaterThan(300);   // not claimable in a blink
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
    expect(t.tapDamage(cub({ huntPower: 10 }))).toBeGreaterThan(t.tapDamage(cub()));
    expect(t.swingDamage(cub({ huntSpeed: 10 }))).toBeGreaterThan(t.swingDamage(cub()));
    expect(t.critChance(cub({ huntFury: 10 }))).toBeGreaterThan(t.critChance(cub()));
    expect(t.critMult(cub({ huntFury: 10 }))).toBeGreaterThan(t.critMult(cub()));
  });

  it('never swings so fast it is a lag spike', () => {
    expect(t.swingInterval(maxed())).toBeGreaterThanOrEqual(220);
    expect(t.swingInterval(cub())).toBeLessThanOrEqual(1100);
  });

  it('never crits more than half the time', () => {
    expect(t.critChance(cub({ huntFury: 99 }))).toBeLessThanOrEqual(0.5);
  });

  it('KEEPS A KILL ABOUT THE SAME LENGTH AT EVERY RANK', () => {
    // The design decision this game hangs on. Creatures grow WITH the tiger,
    // so what actually rises is what a kill pays. Left to run away instead,
    // the numbers reach the millions by the evening and — with a hard daily
    // cap — that only means reaching the cap sooner and then stopping, which
    // is the worst possible pacing.
    for (const him of [cub(), cub({ huntSpeed: 5, huntFury: 5 }), maxed()]) {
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
    expect(t.remainingToday(topped(), {})).toBe(t.MAX_DAILY);
  });

  it('comes down as it is spent', () => {
    const user = { tgDate: t.todayKey(), tgEarnedToday: 10000 };
    expect(t.remainingToday(topped(), user)).toBe(t.MAX_DAILY - 10000);
  });

  it('IGNORES YESTERDAY, and never goes negative', () => {
    expect(t.remainingToday(topped(), { tgDate: '1999-01-01', tgEarnedToday: 99999 }))
      .toBe(t.MAX_DAILY);
    expect(t.remainingToday(cub(), { tgDate: t.todayKey(), tgEarnedToday: 999999 })).toBe(0);
  });

  it('IS THE PRESTIGED BUDGET, not the un-prestiged one', () => {
    // remainingToday is what the client pays against, so a prestige that did
    // not reach it would be a multiplier the player was told about and never
    // given.
    expect(t.remainingToday(topped(), {})).toBeGreaterThan(t.remainingToday(maxed(), {}));
  });
});

describe('where the hunt lives', () => {
  it('WRITES TO THE TURTLE DOCUMENT, on prefixed fields', () => {
    // One game means one document. The prefix is not tidiness: `speed` already
    // means something else here, and two tracks called Speed on one object is
    // a bug waiting for somebody to write the wrong one.
    expect(t.trackField('power')).toBe('huntPower');
    expect(t.trackField('speed')).toBe('huntSpeed');
    expect(t.trackField('fury')).toBe('huntFury');
    for (const track of t.TRACKS) {
      expect(t.trackField(track.id).startsWith('hunt')).toBe(true);
    }
  });

  it('reads a turtle who has never woken him as asleep', () => {
    expect(t.huntAwake({ name: 'Shelly' })).toBe(false);
    expect(t.huntAwake(cub())).toBe(true);
    expect(t.huntAwake(null)).toBe(false);
  });

  it('never reads the turtle\'s own ranks by mistake', () => {
    // A turtle with maxed Speed and a sleeping tiger must not have a fast
    // tiger — which is exactly what an unprefixed read would produce.
    const turtleOnly = { name: 'Shelly', fortune: 10, speed: 10, shell: 10, satchel: 10 };
    expect(t.ranks(turtleOnly)).toEqual({ power: 1, speed: 1, fury: 1 });
    expect(t.dailyBudget(turtleOnly)).toBe(t.dailyBudget(cub()));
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

/**
 * THE PRESTIGE LADDER.
 *
 * Two things here are easy to break and invisible once broken. The CURVE, whose
 * rungs must never get further apart — a ladder that pays most near the top is
 * the opposite of the intent and looks perfectly reasonable in a table of
 * numbers. And the CEILING, which is derived from the top of the curve and
 * mirrored as a literal in firestore.rules: re-tune one without the other and
 * an honest maxed player starts being refused by the server for no visible
 * reason.
 */
describe('the tiger’s prestige ladder', () => {
  it('is ten rungs, as asked for', () => {
    expect(t.MAX_HUNT_PRESTIGE).toBe(10);
    expect(t.HUNT_PRESTIGE_MULT).toHaveLength(t.MAX_HUNT_PRESTIGE + 1);
  });

  it('starts at exactly 1× — a tiger who has never done it is unchanged', () => {
    expect(t.HUNT_PRESTIGE_MULT[0]).toBe(1);
    expect(t.huntPrestigeMult(cub())).toBe(1);
    expect(t.dailyBudget(cub())).toBe(600);
  });

  it('DIMINISHES, and never speeds up again', () => {
    // Walked step by step rather than checked at the ends, because a curve that
    // is right at both ends and wrong in the middle is the exact failure this
    // guards — it happened on the turtle's ladder and was caught the same way.
    const m = t.HUNT_PRESTIGE_MULT;
    let lastStep = Infinity;
    let lastGain = Infinity;
    for (let i = 1; i < m.length; i += 1) {
      const step = m[i] - m[i - 1];
      const gain = m[i] / m[i - 1];
      expect(step, `rung ${i} does not rise`).toBeGreaterThan(0);
      expect(step, `rung ${i} is a bigger step than the one before`)
        .toBeLessThanOrEqual(lastStep + 1e-9);
      expect(gain, `rung ${i} is proportionally better than the one before`)
        .toBeLessThan(lastGain);
      lastStep = step;
      lastGain = gain;
    }
  });

  it('is worth climbing — the first rung is felt, the last still moves', () => {
    const m = t.HUNT_PRESTIGE_MULT;
    expect(m[1] / m[0]).toBeGreaterThan(1.15);
    expect(m[m.length - 1] / m[m.length - 2]).toBeGreaterThan(1.01);
    expect(m[m.length - 1]).toBe(2.5);
  });

  it('CANNOT BE CLIMBED PAST THE TOP, whatever the document says', () => {
    expect(t.huntPrestigeLevel({ huntPrestige: 99 })).toBe(t.MAX_HUNT_PRESTIGE);
    expect(t.huntPrestigeLevel({ huntPrestige: -5 })).toBe(0);
    expect(t.huntPrestigeLevel({ huntPrestige: 'nonsense' })).toBe(0);
    expect(t.huntPrestigeLevel({})).toBe(0);
    expect(t.huntPrestigeMult({ huntPrestige: 99 })).toBe(2.5);
  });

  it('multiplies EVERYTHING the hunt pays, not just one half of it', () => {
    // Both limbs come off dailyBudget, so this is really a check that nothing
    // was left reading an un-prestiged number.
    expect(t.coinsPerKill(topped())).toBeGreaterThan(t.coinsPerKill(maxed()));
    expect(t.idlePerHour(topped())).toBeGreaterThan(t.idlePerHour(maxed()));
    expect(t.idleCap(topped())).toBeGreaterThan(t.idleCap(maxed()));
    expect(t.coinsPerKill(topped()) / t.coinsPerKill(maxed())).toBeCloseTo(2.5, 5);
  });

  it('leaves the rate ceiling enough headroom at the NEW top', () => {
    // The ceiling that stops a burst is coins per elapsed second, and the
    // hardest-playing honest player has to fit under it. Raising the daily
    // budget without checking this is how you build a game whose best players
    // are the ones the server refuses.
    const perSecond = t.coinsPerKill(topped()) / KILL_SECONDS_TAPPING;
    expect(perSecond).toBeLessThan(t.MAX_COINS_PER_SEC);
  });

  it('lets a whole idle pile be claimed in one write', () => {
    // Idle accrues against `huntAt`, which every claim stamps — so the elapsed
    // time backing a full pile is the same time that grew it. A cap the rate
    // could not pass would strand it.
    const pile = t.idleCap(topped());
    const secondsThatGrewIt = t.IDLE_CAP_HOURS * 3600;
    expect(pile).toBeLessThanOrEqual(secondsThatGrewIt * t.MAX_COINS_PER_SEC);
  });
});

describe('who may go round again', () => {
  it('NOT A TIGER WITH A CLAW STILL SHORT', () => {
    expect(t.canHuntPrestige(cub({ huntPower: 10, huntSpeed: 10, huntFury: 9 }))).toBe(false);
    expect(t.canHuntPrestige(cub({ huntPower: 10, huntSpeed: 9, huntFury: 10 }))).toBe(false);
    expect(t.canHuntPrestige(cub({ huntPower: 9, huntSpeed: 10, huntFury: 10 }))).toBe(false);
    expect(t.canHuntPrestige(cub())).toBe(false);
  });

  it('not a tiger who was never woken', () => {
    // The claws would read as rank 1 anyway, but a turtle carrying stray hunt
    // fields and no name must not be offered a ladder he is not on.
    expect(t.canHuntPrestige({ huntPower: 10, huntSpeed: 10, huntFury: 10 })).toBe(false);
    expect(t.canHuntPrestige(null)).toBe(false);
  });

  it('yes to a fully-clawed tiger', () => {
    expect(t.canHuntPrestige(maxed())).toBe(true);
  });

  it('AND NOT AT THE TOP OF THE LADDER — there is nothing above ten', () => {
    expect(t.canHuntPrestige(topped())).toBe(false);
    expect(t.canHuntPrestige(cub({
      huntPower: 10, huntSpeed: 10, huntFury: 10, huntPrestige: 9,
    }))).toBe(true);
    expect(t.nextHuntPrestige(topped())).toBeNull();
  });

  it('names what the next rung is worth', () => {
    const next = t.nextHuntPrestige(maxed());
    expect(next.level).toBe(1);
    expect(next.mult).toBe(t.HUNT_PRESTIGE_MULT[1]);
    expect(next.from).toBe(1);
  });
});
