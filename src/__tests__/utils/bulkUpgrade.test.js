/**
 * bulkUpgrade.test.js — levelling a whole type in one tap.
 *
 * ASKED FOR because a base at Headquarters 15 holds NINETY WALLS, and levelling
 * them was ninety selections, ninety Upgrade buttons and a hundred and eighty
 * writes: "so you don't have to go around clicking on every wall".
 *
 * The two things worth pinning are not "it upgrades things".
 *
 *   IT CHARGES WHAT IT SAYS. The button's label is built from this plan, so a
 *   plan that disagrees with what the store spends is a price quoted and a
 *   different one taken — out of a treasury, in one tap, with no undo.
 *
 *   IT STAYS UNDER THE RULES' PER-WRITE FLOOR. The dearest one-level sweep of
 *   ninety walls is over twenty-three million and a single write may move
 *   3,120,000. Get that wrong and the sweep is not slow, it is REFUSED — which
 *   this app has just spent a fix learning is how a player loses something.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import * as B from '../../utils/warfare/base';

/**
 * A base whose Headquarters is at `hq`, plus `n` walls at `level`.
 *
 * THE WALLS ARE ON DISTINCT CELLS, and that is not tidiness. layoutOf drops a
 * building standing on one already taken, so a fixture that stacks ninety walls
 * on fourteen squares is a fixture with fourteen walls in it — and every count
 * asserted against it would be quietly measuring the wrong base. This app has
 * already been bitten once by a maxed-base fixture that packed only the
 * interior and silently contained none of ten building types.
 */
const withWalls = (hq, n, level = 1) => {
  const layout = [];
  for (let i = 0; i < n; i++) layout.push({ type: 'wall', x: i % B.GRID, y: Math.floor(i / B.GRID), level });
  layout.push({ type: B.HQ_TYPE, x: B.GRID - 4, y: B.GRID - 4, level: hq });
  // Held to it, so a bigger `n` or a smaller board fails here rather than
  // somewhere downstream that looks like a bug in the planner.
  const kept = B.layoutOf({ layout });
  expect(kept.filter(b => b.type === 'wall'), `only ${kept.length} of ${n} walls fit`)
    .toHaveLength(n);
  return kept;
};

describe('planning a sweep', () => {
  it('TAKES EVERY ONE OF THAT TYPE when the coins are there', () => {
    const layout = withWalls(10, 20, 1);
    const plan = B.bulkUpgradePlan(layout, 'wall', Infinity);
    expect(plan.indices).toHaveLength(20);
    expect(plan.cost).toBe(20 * B.upgradeCost('wall', 1));
    expect(plan.able).toBe(20);
  });

  it('TOUCHES NOTHING ELSE — a wall sweep is walls', () => {
    const layout = withWalls(10, 5, 1);
    layout.push({ type: 'cannon', x: 2, y: 2, level: 1 });
    const plan = B.bulkUpgradePlan(layout, 'wall', Infinity);
    for (const i of plan.indices) {
      expect(layout[i].type, 'the sweep picked up something that is not a wall').toBe('wall');
    }
    // Found by TYPE, not by position — the fixture puts the Headquarters last,
    // and an index written down here is a test that breaks when a fixture is
    // rearranged rather than when the code is wrong.
    const hq = layout.findIndex(b => b.type === B.HQ_TYPE);
    expect(plan.indices, 'the sweep picked up the Headquarters').not.toContain(hq);
  });

  it('STOPS AT WHAT YOU CAN AFFORD, and says how many that is', () => {
    const layout = withWalls(10, 20, 1);
    const each = B.upgradeCost('wall', 1);
    const plan = B.bulkUpgradePlan(layout, 'wall', each * 7 + (each - 1));
    expect(plan.indices, 'it planned to spend coins that are not there').toHaveLength(7);
    expect(plan.cost).toBe(each * 7);
    expect(plan.able, 'it forgot how many there were altogether').toBe(20);
  });

  it('NEVER PLANS A SPEND LARGER THAN THE COINS IT WAS GIVEN', () => {
    // The property, over a mix of levels and budgets, because this number goes
    // straight onto a button and then straight to the store.
    const layout = withWalls(15, 40, 1).map((b, i) => (
      b.type === 'wall' ? { ...b, level: 1 + (i % 9) } : b));
    for (const coins of [0, 1, 500, 5000, 100000, 5000000]) {
      const plan = B.bulkUpgradePlan(layout, 'wall', coins);
      expect(plan.cost, `planned ${plan.cost} with ${coins}`).toBeLessThanOrEqual(coins);
    }
  });

  it('GOES CHEAPEST AND WEAKEST FIRST, which are the same walls', () => {
    // A player who cannot afford the whole sweep should get the half that
    // matters — the lowest wall is the one a raider walks through, and it is
    // also the one that costs least to lift.
    const layout = [{ type: B.HQ_TYPE, x: 6, y: 6, level: 12 }];
    [7, 2, 9, 4].forEach((lvl, i) => layout.push({ type: 'wall', x: i, y: 12, level: lvl }));
    const plan = B.bulkUpgradePlan(layout, 'wall', Infinity);
    const levels = plan.indices.map(i => layout[i].level);
    expect(levels).toEqual([...levels].sort((a, z) => a - z));
    expect(levels[0]).toBe(2);
  });

  it('LEAVES OUT WHAT THE HEADQUARTERS CAPS, rather than being refused later', () => {
    // Same rule the build tray follows: an offer that cannot be taken reads as
    // the editor being broken.
    const layout = withWalls(3, 6, 3);        // every wall already at the cap
    const plan = B.bulkUpgradePlan(layout, 'wall', Infinity);
    expect(plan.indices, 'it offered levels the Headquarters refuses').toHaveLength(0);
    expect(plan.able).toBe(0);
    expect(plan.total, 'it forgot the walls exist at all').toBe(6);
  });

  it('leaves out what is already fully upgraded', () => {
    const layout = withWalls(B.MAX_LEVEL, 4, B.MAX_LEVEL);
    expect(B.bulkUpgradePlan(layout, 'wall', Infinity).indices).toHaveLength(0);
  });

  it('is empty for a type that is not there', () => {
    const plan = B.bulkUpgradePlan(withWalls(10, 3), 'shellbreaker', Infinity);
    expect(plan.indices).toHaveLength(0);
    expect(plan.total).toBe(0);
  });
});

describe('applying a sweep', () => {
  it('RAISES EVERY PLANNED ONE BY EXACTLY ONE LEVEL', () => {
    const layout = withWalls(10, 5, 4);
    const plan = B.bulkUpgradePlan(layout, 'wall', Infinity);
    const next = B.applyBulkUpgrade(layout, plan.indices);
    for (const i of plan.indices) expect(next[i].level).toBe(5);
    const hq = layout.findIndex(b => b.type === B.HQ_TYPE);
    expect(next[hq].level, 'it moved the Headquarters').toBe(10);
  });

  it('does not mutate the layout it was given', () => {
    const layout = withWalls(10, 3, 2);
    const before = JSON.stringify(layout);
    B.applyBulkUpgrade(layout, [1, 2, 3]);
    expect(JSON.stringify(layout)).toBe(before);
  });
});

/**
 * THE PART THAT DECIDES WHETHER A SWEEP WORKS AT ALL.
 */
describe('staying under what one write may spend', () => {
  it('NEVER BUILDS A BATCH THE RULES WOULD REFUSE', () => {
    // The worst case in the game: ninety walls, all one rung from the top.
    const layout = withWalls(B.MAX_LEVEL, 90, B.MAX_LEVEL - 1);
    const plan = B.bulkUpgradePlan(layout, 'wall', Infinity);
    expect(plan.cost, 'this case no longer exceeds the floor — the test is moot')
      .toBeGreaterThan(B.MAX_WARFARE_DEBIT);
    const batches = B.bulkUpgradeBatches(layout, plan.indices);
    expect(batches.length).toBeGreaterThan(1);
    for (const b of batches) {
      expect(b.cost, 'a batch would be refused by the rules')
        .toBeLessThanOrEqual(B.MAX_WARFARE_DEBIT);
    }
  });

  it('SPENDS AND DOES EXACTLY WHAT THE PLAN SAID, split or not', () => {
    // Batching must not lose or duplicate a single upgrade — a sweep that
    // charged for ninety and applied eighty-eight is the worst outcome here.
    for (const level of [1, 8, B.MAX_LEVEL - 1]) {
      const layout = withWalls(B.MAX_LEVEL, 90, level);
      const plan = B.bulkUpgradePlan(layout, 'wall', Infinity);
      const batches = B.bulkUpgradeBatches(layout, plan.indices);
      const flat = batches.flatMap(b => b.indices);
      expect(flat, `level ${level}: the batches lost or gained an upgrade`)
        .toEqual(plan.indices);
      expect(new Set(flat).size, `level ${level}: something was upgraded twice`)
        .toBe(flat.length);
      expect(batches.reduce((a, b) => a + b.cost, 0),
        `level ${level}: the batches do not add up to the price quoted`).toBe(plan.cost);
    }
  });

  it('keeps a cheap sweep as one write', () => {
    // The common case, and it should not pay for the expensive one's machinery.
    const layout = withWalls(10, 40, 1);
    const plan = B.bulkUpgradePlan(layout, 'wall', Infinity);
    expect(B.bulkUpgradeBatches(layout, plan.indices)).toHaveLength(1);
  });

  it('still makes a batch for a single item dearer than the floor', () => {
    // A batch may never be EMPTY, whatever the price — an item that costs more
    // than the floor on its own would otherwise be dropped silently, and the
    // rules already allow it as a single purchase.
    const layout = withWalls(B.MAX_LEVEL, 1, B.MAX_LEVEL - 1);
    const batches = B.bulkUpgradeBatches(layout, [1]);
    expect(batches).toHaveLength(1);
    expect(batches[0].indices).toEqual([1]);
  });
});

describe('the client and the rules agree on the per-write floor', () => {
  it('holds MAX_WARFARE_DEBIT equal to the rules', () => {
    // Written twice, because firestore.rules cannot import anything. A copy
    // nothing checks is how this app ships a limit that refuses the one
    // purchase somebody has been saving for.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const body = rules.slice(rules.indexOf('function isValidWarfareUpgrade('));
    const m = /dCoins >= -(\d+)/.exec(body.slice(0, body.indexOf('\n    }')));
    expect(m, 'the warfare debit clause has no floor any more').toBeTruthy();
    expect(B.MAX_WARFARE_DEBIT).toBe(Number(m[1]));
  });
});
