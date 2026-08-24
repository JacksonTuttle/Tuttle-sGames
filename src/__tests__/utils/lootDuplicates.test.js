/**
 * lootDuplicates.test.js — "we keep getting duplicates."
 *
 * Reported by players, and true. The pick was blind: it chose uniformly from
 * everything the roll could afford and handed back a coin refund whenever it
 * landed on something already owned. So the duplicate rate WAS your collection
 * — own two thirds of a tier's pool and two opens in three paid coins instead
 * of an item. The better you did, the worse the box got, which is exactly
 * backwards for a thing you buy to collect.
 *
 * The pick now prefers what you do not own. A duplicate is still possible, but
 * only when every item the roll can reach is already yours.
 *
 * MEASURED, NOT ASSERTED. "Rarely" is a rate, and a rate is the one thing a
 * single-case test cannot show — a pool filter that worked for one seed and
 * fell back to the blind path for the rest would sail through "it returned an
 * item once". So the cases below run thousands of opens against real
 * inventories at several levels of completeness and read the rate off the
 * result, with the old behaviour computed alongside as the control.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';

vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/economy/escrow', () => ({ ownedIncludingListed: async (_u, inv) => inv }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(), getDoc: vi.fn(), updateDoc: vi.fn(), increment: vi.fn(),
  arrayUnion: vi.fn(), serverTimestamp: vi.fn(),
}));

const { LOOT_TIERS, lootItemPool, rollLootBox, rollLootValue, tierById,
  lootTierProgress, reachUpItems } = await import('../../utils/economy/lootBox');
const { SHOP_ITEMS } = await import('../../utils/economy/shop');
const { DARK_MATTER_IDS, GOD_IDS } = await import('../../utils/economy/lootItems');

/** Deterministic uniform stream, so a rate test cannot flake. */
function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Everything a box may hand out, which is what "owning most of it" means. */
const DROPPABLE = SHOP_ITEMS.filter(i => i.type !== 'tag'
  && !DARK_MATTER_IDS.includes(i.id) && !GOD_IDS.includes(i.id));

/** The items a given tier can actually reach, ordered cheapest first, so a
 *  partial inventory can be built out of the pool that matters to that box
 *  rather than out of the catalogue at large. */
const reachable = (tier) => DROPPABLE
  .filter(i => i.price >= tier.min && i.price <= tier.max)
  .sort((a, b) => a.price - b.price);

/** Own the first `fraction` of what this tier can reach. */
const ownFraction = (tier, fraction) => {
  const pool = reachable(tier);
  return pool.slice(0, Math.floor(pool.length * fraction)).map(i => i.id);
};

/** The measured duplicate rate over `n` opens. */
function dupeRate(tier, owned, n = 3000, seed = 7) {
  const rand = seeded(seed);
  let dupes = 0;
  for (let i = 0; i < n; i++) {
    if (rollLootBox(tier, owned, rand).kind === 'duplicate') dupes += 1;
  }
  return dupes / n;
}

/**
 * What the OLD blind pick would have done on the same inventory: pick from
 * the value bands without regard to ownership. Written out here rather than
 * imported because it no longer exists — it is the control, and without it
 * "the rate is low" could just mean the inventories aren't big enough to
 * produce duplicates in the first place.
 */
function blindDupeRate(tier, owned, n = 3000, seed = 7) {
  const rand = seeded(seed);
  let dupes = 0;
  for (let i = 0; i < n; i++) {
    const value = rollLootValue(tier, rand);
    const pool = lootItemPool(tier, value);          // no `owned` — the old call
    if (!pool.length) continue;
    const item = pool[Math.min(Math.floor(rand() * pool.length), pool.length - 1)];
    if (owned.includes(item.id)) dupes += 1;
  }
  return dupes / n;
}

describe('the reported complaint, measured', () => {
  // Rare and Legendary are where it bit hardest: deep pools, and the people
  // opening them are the ones with collections.
  for (const id of ['loot_rare', 'loot_legendary', 'loot_mythic']) {
    const tier = tierById(id);

    it(`${id}: owning most of the pool no longer means mostly duplicates`, () => {
      const owned = ownFraction(tier, 0.8);
      const before = blindDupeRate(tier, owned);
      const after = dupeRate(tier, owned);
      // The control has to actually show the problem, or the fix proves
      // nothing. Eight in ten owned should be duplicates most of the time.
      expect(before, `${id}: the old pick was already fine — bad control`)
        .toBeGreaterThan(0.4);
      expect(after, `${id}: still duplicating at ${(after * 100).toFixed(1)}%`)
        .toBeLessThan(0.02);
    });
  }

  it('THE WHOLE CLAIM: a player still collecting never sees one', () => {
    // The honest statement of "rarely". A frozen inventory is a snapshot; this
    // is the thing players actually described — buying box after box and
    // keeping what comes out. It opens boxes until the tier's collection is
    // complete and counts the duplicates along the way, across every tier.
    //
    // Zero is the right bar rather than "low": while anything a box can give
    // is still missing, the reach-up can always find it, so a duplicate in
    // this window would mean the escalation had failed.
    const rand = seeded(31);
    let dupes = 0, opens = 0;
    for (const tier of LOOT_TIERS) {
      for (let trial = 0; trial < 15; trial++) {
        const inv = [];
        while (!lootTierProgress(tier, inv).complete && opens < 200000) {
          const r = rollLootBox(tier, inv, rand);
          opens += 1;
          if (r.kind === 'duplicate') dupes += 1;
          else if (r.items) inv.push(...r.items.map(x => x.id));
          else inv.push(r.item.id);
        }
      }
    }
    expect(opens, 'the simulation barely ran').toBeGreaterThan(3000);
    expect(dupes, `${dupes} duplicates in ${opens} opens while still collecting`).toBe(0);
  });

  it('is unchanged for a new player, who could not duplicate anyway', () => {
    // The fix must not be a behaviour change for the people it isn't for.
    for (const tier of LOOT_TIERS) {
      expect(dupeRate(tier, [], 500)).toBe(0);
    }
  });
});

describe('reaching up, which is what actually fixed it', () => {
  // The un-owned filter alone did nothing, and the reason is the curve rather
  // than the pick: HALF of every Legendary roll lands on exactly 25,000 and
  // nine in ten land under 32,000, so the pool a typical open chooses from is
  // the handful of items priced at the floor — not "everything under a
  // million". Own those few and the filter has nothing left to prefer.
  it('confirms the curve that caused it, so the fix is not cargo-culted', () => {
    const tier = tierById('loot_legendary');
    const at = (q) => rollLootValue(tier, () => q);
    expect(at(0.5)).toBe(tier.min);
    expect(at(0.9)).toBeLessThan(tier.min * 1.3);
  });

  it('finds the next thing up that is missing, and takes the smallest step', () => {
    const tier = tierById('loot_legendary');
    const owned = DROPPABLE.filter(i => i.price <= 40000).map(i => i.id);
    const up = reachUpItems(tier, tier.min, owned);
    expect(up.length).toBeGreaterThan(0);
    const cheapestMissing = Math.min(...DROPPABLE
      .filter(i => i.price > tier.min && i.price <= tier.max && !owned.includes(i.id))
      .map(i => i.price));
    for (const i of up) {
      expect(i.price).toBe(cheapestMissing);
      expect(owned).not.toContain(i.id);
    }
  });

  it('never reaches past the ceiling printed on the card', () => {
    for (const tier of LOOT_TIERS) {
      const owned = DROPPABLE.filter(i => i.price <= tier.max).map(i => i.id);
      expect(reachUpItems(tier, tier.min, owned)).toEqual([]);
      for (const i of reachUpItems(tier, tier.min, [])) {
        expect(i.price).toBeLessThanOrEqual(tier.max);
      }
    }
  });

  it('pays an ITEM, never coins — so there is no refund to exploit', () => {
    // The reach-up is the one path that can hand over something dearer than
    // the value rolled. That is only safe because it never pays out.
    const tier = tierById('loot_legendary');
    const owned = DROPPABLE.filter(i => i.price <= 40000).map(i => i.id);
    const rand = seeded(11);
    let reached = 0;
    for (let i = 0; i < 2000; i++) {
      const r = rollLootBox(tier, owned, rand);
      if (r.kind === 'item' && r.item.price > 40000) {
        reached += 1;
        expect(r.coins).toBe(0);
      }
    }
    expect(reached, 'the reach-up path never ran').toBeGreaterThan(0);
  });
});

describe('a duplicate is still possible when it is the honest answer', () => {
  it('happens when the whole reachable range is already owned', () => {
    // Not "duplicates are gone" — they are the truthful outcome for somebody
    // holding everything a box can give. Removing them entirely would mean
    // handing over an item they own, which the security rule refuses outright.
    const owned = DROPPABLE.map(i => i.id);
    expect(dupeRate(tierById('loot_rare'), owned, 300)).toBe(1);
  });

  it('still refunds at the ITEM price, never above the roll OR THE BOX', () => {
    // The money-printer guard, re-checked on the path that can still reach a
    // duplicate — it is the one place the band walk still runs blind.
    //
    // The BOX price is the newer of the two ceilings and the one the security
    // rule leans on: a duplicate is the only outcome that pays coins and the
    // only one that names nothing in the write, so firestore.rules cannot
    // price it and can only say `dCoins <= 0`. That is true because of this
    // cap. See duplicateRefund.
    const owned = DROPPABLE.map(i => i.id);
    const rand = seeded(21);
    for (const tier of LOOT_TIERS) {
      for (let i = 0; i < 800; i++) {
        const r = rollLootBox(tier, owned, rand);
        if (r.kind !== 'duplicate') continue;
        expect(r.coins).toBe(Math.min(r.item.price, tier.price));
        expect(r.coins, `${tier.id} refunded ${r.coins} on a roll of ${r.value}`)
          .toBeLessThanOrEqual(r.value);
        expect(r.coins, `${tier.id} refunded ${r.coins} on a ${tier.price} box`)
          .toBeLessThanOrEqual(tier.price);
      }
    }
  });
});

describe('a box says how much of it you already hold', () => {
  // The hard limit on "rarely": a Rare box's range holds 25 items, so owning
  // all 25 means every open repeats one and no pick can change that. It is not
  // a bug, it is a finished box — and the real harm was that it was invisible,
  // discovered one wasted 20,000 at a time.
  it('counts the collection, and knows when it is complete', () => {
    const tier = tierById('loot_rare');
    const all = reachable(tier).map(i => i.id);
    expect(lootTierProgress(tier, []).held).toBe(0);
    expect(lootTierProgress(tier, []).total).toBe(all.length);
    expect(lootTierProgress(tier, []).complete).toBe(false);
    expect(lootTierProgress(tier, all.slice(0, 3)).held).toBe(3);
    expect(lootTierProgress(tier, all).complete).toBe(true);
  });

  it('is not fooled by items from outside the box', () => {
    // Owning the whole Eternal shelf must not mark the Common box complete.
    const tier = tierById('loot_common');
    const elsewhere = DROPPABLE.filter(i => i.price > tier.max).map(i => i.id);
    expect(lootTierProgress(tier, elsewhere)).toMatchObject({ held: 0, complete: false });
  });

  it('shows it on the card and warns before a box that can only repeat', () => {
    const page = fs.readFileSync('src/pages/ShopPage.jsx', 'utf8');
    expect(page, 'the shelf never asks').toContain('lootTierProgress(tier, inventory)');
    expect(page).toContain('Collected ');
    expect(page).toMatch(/WILL be a duplicate/);
  });
});

describe('preferring the unowned changes nothing else about a box', () => {
  const owned = ownFraction(tierById('loot_legendary'), 0.6);

  it('never breaks the floor printed on the card', () => {
    // The reason the fix walks the bands twice instead of filtering once: a
    // cheaper unowned item must never be reached for by dropping under the
    // tier's own minimum.
    const rand = seeded(3);
    for (const tier of LOOT_TIERS) {
      for (let i = 0; i < 600; i++) {
        const r = rollLootBox(tier, ownFraction(tier, 0.6), rand);
        if (!r.item) continue;                       // the God / Dark Matter sets
        expect(r.item.price, `${tier.id} paid under its floor`)
          .toBeGreaterThanOrEqual(tier.min);
      }
    }
  });

  it('never hands out something dearer than the roll', () => {
    const rand = seeded(5);
    for (let i = 0; i < 2000; i++) {
      const r = rollLootBox(tierById('loot_legendary'), owned, rand);
      if (r.kind === 'item' || r.kind === 'duplicate') {
        expect(r.item.price).toBeLessThanOrEqual(r.value);
      }
    }
  });

  it('keeps the pool inside the tightest band that has anything new in it', () => {
    // Widening is a fallback, not the new normal. Owning nothing at all, the
    // pool must be exactly what it always was.
    for (const tier of LOOT_TIERS) {
      for (const v of [tier.min, Math.round((tier.min + tier.max) / 2), tier.max]) {
        expect(lootItemPool(tier, v, []).map(i => i.id).sort())
          .toEqual(lootItemPool(tier, v).map(i => i.id).sort());
      }
    }
  });

  it('prefers a NEW item from a wider band over a duplicate from a tight one', () => {
    // The ordering that matters. Own everything in the tightest band and the
    // box must reach further down rather than shrug and refund.
    const tier = tierById('loot_legendary');
    const value = 200000;
    const tight = lootItemPool(tier, value).map(i => i.id);
    const pool = lootItemPool(tier, value, tight);
    expect(pool.length, 'nothing left to give').toBeGreaterThan(0);
    for (const item of pool) {
      expect(tight, `${item.id} was already owned`).not.toContain(item.id);
      expect(item.price).toBeLessThanOrEqual(value);
      expect(item.price).toBeGreaterThanOrEqual(tier.min);
    }
  });
});
