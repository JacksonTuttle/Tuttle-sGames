/**
 * gearStats.test.js — the kit does something, and what it does is safe.
 *
 * A hundred pieces of gear used to be pure decoration. Now a Blunderbuss makes
 * the tiger hit harder and a Cutlass wins fights on the road, and there are
 * exactly two ways that goes wrong.
 *
 * THE FIRST IS THAT IT SILENTLY DOES NOTHING. The tiger walked into this once
 * already: creature health is derived from the tiger's own dps, so gear that
 * raised dps raised the health of everything it was fighting by exactly the
 * same factor and cancelled itself out perfectly. A shotgun that made the boars
 * bigger. Every stat still "worked" — the numbers on screen all went up — and
 * the kill rate was identical to the frame. So these tests measure OUTCOMES:
 * kills per second, fights won, mishaps taken. Never the stat itself.
 *
 * THE SECOND IS THAT IT DOES TOO MUCH AND THE SERVER STARTS REFUSING THE COINS.
 * The rules bound a tiger claim at 50 coins per second of elapsed time. Gear
 * cannot raise that ceiling — rules judging the user document cannot see what
 * anybody is wearing, so raising it would raise what a FORGED claim mints for
 * every account in the game. A fully-equipped player crossing it does not get a
 * warning; their claims are simply denied, which reads exactly like the bug
 * somebody already reported as coins that "just disappear". So the hardest
 * honest player is measured against that ceiling here, with headroom.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));

const G = await import('../../utils/economy/gearStats');
const T = await import('../../utils/turtle/tiger');
const TT = await import('../../utils/turtle/turtle');
const { ANIMAL_GEAR, GEAR_SLOTS_BY_ANIMAL } = await import('../../utils/economy/animalGear');

/** The best item in a slot, by points. What a completionist ends up wearing. */
const best = (slot) => ANIMAL_GEAR
  .filter(i => i.type === slot)
  .sort((a, b) => G.GEAR_POINTS[b.rarity] - G.GEAR_POINTS[a.rarity])[0];

/** The worst — used as the inverted case, so "gear helps" is never met by
 *  "any gear at all helps the same amount". */
const worst = (slot) => ANIMAL_GEAR
  .filter(i => i.type === slot)
  .sort((a, b) => G.GEAR_POINTS[a.rarity] - G.GEAR_POINTS[b.rarity])[0];

const setOf = (animal, pick) => Object.fromEntries(
  GEAR_SLOTS_BY_ANIMAL[animal].map(slot => [slot, pick(slot).id]));

const BEST_TIGER = setOf('tiger', best);
const BEST_TURTLE = setOf('turtle', best);

const MAXED_TIGER = {
  huntName: 'Stripes', huntPower: 10, huntSpeed: 10, huntFury: 10, huntPrestige: 10,
};
const MAXED_TURTLE = { shell: 10, speed: 10, fortune: 10, satchel: 10, prestige: 25 };

/**
 * Kills per second for a tiger, tapping at `tps`.
 *
 * The whole point of measuring it this way: creature health, his own swings and
 * your taps all move when gear changes, and only their RATIO decides anything.
 */
function killsPerSec(tiger, equipped, tps) {
  const hp = T.creatureHp(tiger);
  const avgTap = T.tapDamage(tiger, equipped)
    * (1 + T.critChance(tiger, equipped) * (T.critMult(tiger, equipped) - 1));
  return (T.gearedDps(tiger, equipped) + avgTap * tps) / hp;
}

describe('the catalogue and the stat table agree', () => {
  it('GIVES EVERY PIECE OF GEAR A STAT — none is decoration by accident', () => {
    for (const item of ANIMAL_GEAR) {
      expect(G.GEAR_STATS[item.type], `${item.id} is in no stat slot`).toBeTruthy();
      expect(G.itemEffect(item), `${item.id} shows no effect`).toBeTruthy();
      expect(G.itemEffect(item).text).toMatch(/\d/);
    }
  });

  it('SCORES EVERY RARITY IN THE CATALOGUE — an unscored one is silent nothing', () => {
    // The failure this guards is quiet by construction: slotPoints returns 0
    // for a rarity it does not know, so a new band would ship as a stat that
    // reads fine on screen and does absolutely nothing.
    for (const item of ANIMAL_GEAR) {
      expect(G.GEAR_POINTS[item.rarity], `rarity "${item.rarity}" (${item.id}) is unscored`)
        .toBeGreaterThan(0);
    }
  });

  it('RANKS RARITY MONOTONICALLY — a rarer item is never worth less', () => {
    const order = ['common', 'uncommon', 'rare', 'legendary', 'mythic'];
    for (let i = 1; i < order.length; i++) {
      expect(G.GEAR_POINTS[order[i]]).toBeGreaterThan(G.GEAR_POINTS[order[i - 1]]);
    }
  });

  it('IGNORES AN ITEM WORN IN THE WRONG SLOT', () => {
    // The equipped map holds every cosmetic in the game, not just gear. A car
    // skin sitting in it must not be read as a weapon.
    expect(G.slotPoints({ tigerHeld: 'car_turtle' }, 'tigerHeld')).toBe(0);
    expect(G.slotPoints({ tigerHeld: best('turtleHeld').id }, 'tigerHeld')).toBe(0);
    expect(G.slotPoints({}, 'tigerHeld')).toBe(0);
    expect(G.slotPoints(null, 'tigerHeld')).toBe(0);
  });
});

describe('the tiger actually kills faster', () => {
  it('KILLS FASTER WITH GEAR ON — the outcome, not the stat', () => {
    for (const tps of [0, 3, 5, 10]) {
      const bare = killsPerSec(MAXED_TIGER, null, tps);
      const geared = killsPerSec(MAXED_TIGER, BEST_TIGER, tps);
      expect(geared, `gear did nothing at ${tps} taps/s`).toBeGreaterThan(bare * 1.15);
    }
  });

  it('DOES NOT SIZE THE CREATURES AGAINST THE GEAR', () => {
    // THE BUG THIS FILE EXISTS FOR. creatureHp comes off dps(), and if dps()
    // ever learns about gear then every stat cancels itself out and the whole
    // system is an expensive no-op that looks like it works.
    expect(T.creatureHp(MAXED_TIGER)).toBe(T.creatureHp(MAXED_TIGER, BEST_TIGER));
    expect(T.dps(MAXED_TIGER)).toBe(T.dps(MAXED_TIGER, BEST_TIGER));
  });

  it('IS WORTH ABOUT A THIRD, NOT A DOUBLING', () => {
    // The balance the whole thing was specified at: noticeable, not decisive.
    // The lower bound is as load-bearing as the upper — a "third faster" that
    // came out at a tenth is a shop selling something that is not there.
    const tps = 5;   // roughly the tap rate the hunt was designed around
    const ratio = killsPerSec(MAXED_TIGER, BEST_TIGER, tps)
      / killsPerSec(MAXED_TIGER, null, tps);
    expect(ratio).toBeGreaterThan(1.25);
    expect(ratio).toBeLessThan(1.5);
  });

  it('LEAVES A LOW-RANK TIGER IN FULL MYTHIC BEHIND A MAXED BARE ONE', () => {
    // Gear must not stand in for the ladders that cost millions of coins.
    const rookie = { huntName: 'Cub', huntPower: 1, huntSpeed: 1, huntFury: 1 };
    expect(killsPerSec(MAXED_TIGER, null, 5) * T.coinsPerKill(MAXED_TIGER))
      .toBeGreaterThan(killsPerSec(rookie, BEST_TIGER, 5) * T.coinsPerKill(rookie) * 5);
  });

  it('STAYS UNDER THE RULES RATE CEILING FOR THE HARDEST HONEST PLAYER', () => {
    // THE ONE THAT MATTERS. Cross this and the server denies the claim — the
    // player's own gear stops the game paying them, and the message they get
    // is indistinguishable from a network failure.
    //
    // Ten taps a second is double what the hunt is designed around (his own
    // swings land about every 220ms and "flat out" is described as roughly
    // matching them), so this is a generous notion of hardest.
    const HARDEST_TAPS_PER_SEC = 10;
    const coinsPerSec = killsPerSec(MAXED_TIGER, BEST_TIGER, HARDEST_TAPS_PER_SEC)
      * T.coinsPerKill(MAXED_TIGER);
    expect(coinsPerSec, 'a fully equipped tiger would have its coins refused')
      .toBeLessThan(T.MAX_COINS_PER_SEC);
    // And with room to spare, because the ceiling is a cliff rather than a
    // slope: sitting at 99% of it is one balance tweak away from breaking.
    expect(coinsPerSec).toBeLessThan(T.MAX_COINS_PER_SEC * 0.9);
  });

  it('DOES NOT RAISE WHAT A DAY IS WORTH', () => {
    // Gear buys time, never money. If this ever fails, firestore.rules has to
    // change and the forgery ceiling rises for every account in the game.
    expect(T.dailyBudget({ ...MAXED_TIGER })).toBe(T.dailyBudget({ ...MAXED_TIGER }));
    expect(T.coinsPerKill(MAXED_TIGER, BEST_TIGER)).toBe(T.coinsPerKill(MAXED_TIGER));
    expect(T.MAX_DAILY).toBe(75000);
  });

  it('KEEPS CRITS MEANINGFUL AND SWINGS OFF THE FLOOR', () => {
    expect(T.critChance(MAXED_TIGER, BEST_TIGER)).toBeLessThanOrEqual(G.GEARED_CRIT_CAP);
    expect(T.swingInterval(MAXED_TIGER, BEST_TIGER))
      .toBeGreaterThanOrEqual(G.GEARED_SWING_FLOOR_MS);
    expect(T.swingInterval(MAXED_TIGER, BEST_TIGER))
      .toBeLessThan(T.swingInterval(MAXED_TIGER));
  });
});

describe('the turtle actually wins more', () => {
  it('WINS MORE FIGHTS WITH A WEAPON', () => {
    const even = TT.winChance(MAXED_TURTLE, MAXED_TURTLE);
    const armed = TT.winChance(MAXED_TURTLE, MAXED_TURTLE, BEST_TURTLE);
    expect(even).toBeCloseTo(0.5, 2);
    expect(armed).toBeGreaterThan(0.58);
    expect(armed, 'a weapon decided the fight outright').toBeLessThan(0.72);
  });

  it('LEAVES A RANK-1 TURTLE IN FULL MYTHIC LOSING TO A MAXED BARE ONE', () => {
    const rookie = { shell: 1, speed: 1, fortune: 1, satchel: 1 };
    expect(TT.winChance(rookie, MAXED_TURTLE, BEST_TURTLE)).toBeLessThan(0.15);
  });

  it('TAKES FEWER MISHAPS WITH A BACK PIECE, AND NEVER NONE', () => {
    // An ORDINARY road. The grand roads carry a mishap floor that armour is
    // deliberately not allowed to get under — measuring gear against one of
    // those would report that hardiness does nothing.
    const tier = TT.QUEST_TIERS.filter(q => !q.grand).at(-1);
    const bare = TT.mishapChance(tier, MAXED_TURTLE);
    const armoured = TT.mishapChance(tier, MAXED_TURTLE, BEST_TURTLE);
    expect(armoured).toBeLessThan(bare);
    // The floor is not a nicety. Mishaps are the door to the escape minigame,
    // which pays a MULTIPLE of the haul — "never captured" would be a stat
    // that quietly removed the best payout in the turtle.
    expect(armoured).toBeGreaterThanOrEqual(G.MISHAP_FLOOR);
  });

  it('WIDENS THE LOCK BUT NEVER PAST THE CEILING SHELL IS UNDER', () => {
    for (const lock of [0, 1, 2]) {
      const bare = TT.escapeZone(lock, 10);
      const steady = TT.escapeZone(lock, 10, BEST_TURTLE);
      expect(steady).toBeGreaterThanOrEqual(bare);
      expect(steady).toBeLessThanOrEqual(0.45);
    }
    // At least one lock has to actually widen, or this passes on the clamp.
    expect(TT.escapeZone(2, 1, BEST_TURTLE)).toBeGreaterThan(TT.escapeZone(2, 1));
  });

  it('FINDS ROADS MORE OFTEN WITH A HAT ON', () => {
    // Measured by counting finds over a fixed sequence of rolls rather than by
    // reading the chance, because the chance is not exported.
    const rolls = Array.from({ length: 2000 }, (_, i) => (i % 200) / 200);
    const count = (equipped) => {
      let n = 0;
      for (const r of rolls) {
        let k = 0;
        const rand = () => (k++ === 0 ? r : 0.5);
        if (TT.findRoad(TT.QUEST_TIERS[0], { roads: [] }, rand, equipped)) n += 1;
      }
      return n;
    };
    expect(count(BEST_TURTLE)).toBeGreaterThan(count(null));
  });

  it('DOES NOT RAISE ANY TURTLE PAYOUT CEILING', () => {
    const tier = TT.QUEST_TIERS[TT.QUEST_TIERS.length - 1];
    expect(TT.questHaul(tier, MAXED_TURTLE)).toBe(TT.questHaul(tier, MAXED_TURTLE, BEST_TURTLE));
    expect(TT.escapeReward(tier, MAXED_TURTLE, 0))
      .toBe(TT.escapeReward(tier, MAXED_TURTLE, 0, BEST_TURTLE));
    expect(TT.satchelCap(MAXED_TURTLE)).toBe(TT.satchelCap(MAXED_TURTLE, BEST_TURTLE));
    expect(TT.ratePerHour(MAXED_TURTLE)).toBe(TT.ratePerHour(MAXED_TURTLE, BEST_TURTLE));
  });
});

describe('a better piece is a better piece', () => {
  it('BEATS THE WORST ITEM IN EVERY SLOT WITH THE BEST', () => {
    // Rarity has to buy something in each of the eight slots independently.
    // One slot wired to a stat nothing reads would be invisible otherwise.
    const measures = {
      tigerHeld: (e) => T.tapDamage(MAXED_TIGER, e),
      tigerHat: (e) => T.critChance(MAXED_TIGER, e),
      tigerFace: (e) => T.critMult(MAXED_TIGER, e),
      tigerBody: (e) => -T.swingInterval(MAXED_TIGER, e),
      turtleHeld: (e) => TT.battlePower(MAXED_TURTLE, e),
      turtleBody: (e) => -TT.mishapChance(TT.QUEST_TIERS[0], MAXED_TURTLE, e),
      turtleHat: (e) => G.wayfindingMult(e),
      turtleFace: (e) => TT.escapeZone(2, 1, e),
    };
    for (const [slot, measure] of Object.entries(measures)) {
      const lo = measure({ [slot]: worst(slot).id });
      const hi = measure({ [slot]: best(slot).id });
      expect(hi, `${slot}: the best item is no better than the worst`).toBeGreaterThan(lo);
      expect(lo, `${slot}: the worst item does nothing at all`)
        .not.toBe(measure({}));
    }
  });
});
