/**
 * lootConcentration.test.js — a box has to pay more than one thing.
 *
 * ── THE BUG THIS EXISTS TO STOP COMING BACK ─────────────────────────────────
 *
 * Measured over 50,000 simulated opens of each tier, on the catalogue as it
 * stood at v2.103.1.0:
 *
 *   Legendary box   Gold Ring 45.4%, Emerald Ring 45.2%  — 90.6% between two
 *                   ORDINARY SHOP FRAMES. Only 4.3% of opens paid an item
 *                   marked legendary at all. Own both rings, which takes about
 *                   three opens, and 90.3% of opens were DUPLICATES: 25,000
 *                   refunded against a 50,000 box, as the expected outcome
 *                   rather than a bad run.
 *   Mythic box      Quasar 67.2%. Own it and 64.8% were duplicates.
 *   Common box      the three 250-coin turtle items, 56.5% between them.
 *
 * ── WHY, BECAUSE THE MECHANISM IS THE THING TO GUARD ────────────────────────
 *
 * A box rolls `floor + (ceiling - floor) * r^skew`, then picks from everything
 * priced 75–100% of that roll and at or above the floor. Raise a number under 1
 * to the power of 48 — the Legendary box's skew — and it is nil for nearly
 * every roll, so the value lands ON the floor: the median came out at exactly
 * 25,000 and the 90th percentile at 31,365. The paying window was therefore
 * 25,000 to 25,000, and only two items in the whole catalogue were priced
 * there. Neither was legendary.
 *
 * The floor was never wrong and the skew was never wrong. What was wrong is
 * that ALMOST NOTHING WAS PRICED IN THE WINDOW, so 28 cosmetics were added
 * across the three tiers, priced into it — five legendaries at exactly 25,000
 * and six mythics at exactly 125,000, which is the shape the Rare box already
 * proved works with four rares sharing its 10,000 floor.
 *
 * ── WHY THIS IS A SIMULATION AND NOT AN ASSERTION ABOUT PRICES ──────────────
 *
 * "There are five legendaries priced at 25,000" would pass while a change to
 * the skew, the floor, the value bands or the pool filter quietly re-broke the
 * distribution — and every one of those is a plausible edit. What matters is
 * what comes OUT of a box, so that is what is measured.
 *
 * THE RANDOMNESS IS SEEDED, and it has to be: a flaky gate is one somebody
 * eventually deletes. The same seed gives the same 20,000 opens on every run,
 * so a failure here is a real change to the distribution and never a bad
 * afternoon. The thresholds sit well clear of both the measured figure and the
 * broken one — Legendary's top drop is 13.2% now and was 45.4%, so 25% cannot
 * be reached by noise from either side.
 */
import { describe, it, expect } from 'vitest';
import { LOOT_TIERS, rollLootValue, lootItemPool } from '../../utils/economy/lootBox';
import { SHOP_ITEMS } from '../../utils/economy/shop';

/** A tiny LCG. Deterministic across runs and machines, which Math.random is not. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const OPENS = 20000;
const byId = new Map(SHOP_ITEMS.map(i => [i.id, i]));
const tier = (id) => LOOT_TIERS.find(t => t.id === id);

/**
 * Open one tier `OPENS` times and report what came out.
 *
 * The pick within the pool is drawn from the same seeded stream as the value
 * roll, so the whole run is reproducible from the seed alone.
 */
function openMany(t, owned = [], seed = 20260902) {
  const rand = seeded(seed);
  const counts = new Map();
  const rarity = new Map();
  let duplicates = 0;
  for (let i = 0; i < OPENS; i++) {
    const value = rollLootValue(t, rand);
    const pool = lootItemPool(t, value, owned);
    if (!pool.length) continue;
    const pick = pool[Math.floor(rand() * pool.length)];
    counts.set(pick.id, (counts.get(pick.id) || 0) + 1);
    const r = pick.rarity || 'shop';
    rarity.set(r, (rarity.get(r) || 0) + 1);
    if (owned.includes(pick.id)) duplicates++;
  }
  const rows = [...counts.entries()].sort((a, z) => z[1] - a[1]);
  const share = (n) => (100 * n) / OPENS;
  return {
    topId: rows[0][0],
    topName: byId.get(rows[0][0])?.name || rows[0][0],
    topShare: share(rows[0][1]),
    distinct: rows.length,
    duplicateRate: share(duplicates),
    shareOfRarity: (r) => share(rarity.get(r) || 0),
  };
}

describe('no box pays one thing over and over', () => {
  // 25% is chosen against both figures, not plucked: the Legendary box's top
  // drop measured 13.2% after the fix and 45.4% before it, and the Mythic box's
  // 9.9% after and 67.2% before. Nothing can drift across this by accident.
  const CEILING = 25;

  for (const id of ['loot_legendary', 'loot_mythic']) {
    it(`${id} spreads its drops`, () => {
      const r = openMany(tier(id));
      expect(r.topShare,
        `${r.topName} takes ${r.topShare.toFixed(1)}% of every ${id} — this box `
        + 'is paying one item over and over, which is what 28 cosmetics were '
        + 'priced into the paying window to stop')
        .toBeLessThan(CEILING);
    });
  }

  it('the Eternal and Rare boxes are unchanged, so the gate is not vacuous', () => {
    // These two were healthy before the fix and are untouched by it. If they
    // ever fail, the mechanism moved rather than the catalogue — which is worth
    // knowing, and is why they are asserted rather than assumed.
    expect(openMany(tier('loot_rare')).topShare).toBeLessThan(CEILING);
    expect(openMany(tier('loot_eternal')).topShare).toBeLessThan(40);
  });
});

describe('a box pays its own rarity', () => {
  it('THE LEGENDARY BOX PAYS LEGENDARY ITEMS', () => {
    // 4.3% before, 69.7% after. A 50,000-coin box was handing out ordinary shop
    // frames nine times in ten, which is the complaint in one line.
    const r = openMany(tier('loot_legendary'));
    expect(r.shareOfRarity('legendary'),
      'the Legendary box is mostly paying items that are not legendary')
      .toBeGreaterThan(50);
  });

  it('the Mythic box pays mythic items', () => {
    expect(openMany(tier('loot_mythic')).shareOfRarity('mythic')).toBeGreaterThan(80);
  });

  it('the Common box reaches its own cosmetics at all', () => {
    // 17.2% before, 29.4% after. Still shop-heavy, and honestly so: a tenth of
    // this box's rolls land on its 250-coin floor, where only the three turtle
    // items live, and no amount of pricing above that changes where a floor
    // roll can shop. The 28 items moved it, they did not solve it.
    expect(openMany(tier('loot_common')).shareOfRarity('common')).toBeGreaterThan(22);
  });
});

describe('owning the good one does not break the box', () => {
  // The duplicate trap, and the half of this that costs real coins. The picker
  // prefers items you do not own, but when the window holds two items and you
  // own both, widening the band does not help — every band resolves to the same
  // two, there is nothing new to fall through to, and it pays a duplicate.
  it('OWNING BOTH OLD RINGS NO LONGER MAKES EVERY LEGENDARY BOX A REFUND', () => {
    const r = openMany(tier('loot_legendary'), ['frame_gold', 'frame_emerald']);
    expect(r.duplicateRate,
      `${r.duplicateRate.toFixed(1)}% of Legendary boxes pay a duplicate to `
      + 'somebody who owns the two rings — it was 90.3%, and at 50,000 a box '
      + 'that is a machine for turning 50,000 into 25,000')
      .toBeLessThan(10);
  });

  it('owning Quasar no longer makes every Mythic box a refund', () => {
    expect(openMany(tier('loot_mythic'), ['trail_quasar']).duplicateRate)
      .toBeLessThan(10);
  });
});
