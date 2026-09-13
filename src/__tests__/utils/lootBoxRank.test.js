/**
 * lootBoxRank.test.js — a box never pays an item that reads below its name.
 *
 * Measured over 4,000 opens with nothing owned, before this rule:
 *   Uncommon box → an item labelled COMMON   50% of the time
 *   Eternal box  → an item labelled MYTHIC   20% of the time
 *   Mythic box   → an item labelled LEGENDARY 1% of the time
 * The label is what a player sees, and a box that can pay less than its name
 * promised is a box people stop buying. "Fix both loot boxes" is the owner's
 * decision; this file is what it means.
 */
import { describe, it, expect } from 'vitest';
import {
  LOOT_TIERS, rollLootBox, lootItemPool, reachUpItems, reachableLootItems, rollLuckyDrop,
  boxEligibleItems,
} from '../../utils/economy/lootBox';
import { SHOP_ITEMS, RARITY_TIERS, itemRarity } from '../../utils/economy/shop';

const rank = (id) => RARITY_TIERS.findIndex(t => t.id === id);
const byId = Object.fromEntries(LOOT_TIERS.map(t => [t.id, t]));
const seeded = (s) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const readsBelow = (tier, item) => rank(itemRarity(item).id) < rank(tier.tone);

describe('what a box may hand out', () => {
  it('NEVER READS BELOW THE BOX, for every box, over thousands of opens', () => {
    const rand = seeded(7);
    for (const tier of LOOT_TIERS) {
      const below = new Map();
      for (let i = 0; i < 3000; i++) {
        const r = rollLootBox(tier, [], rand);
        for (const item of (r.items || [r.item]).filter(Boolean)) {
          if (readsBelow(tier, item)) below.set(item.id, itemRarity(item).id);
        }
      }
      expect([...below], `${tier.id} paid items that read below it: ${[...below].map(([id, r]) => `${id} (${r})`).join(', ')}`)
        .toEqual([]);
    }
  });

  it('the Uncommon box never pays a COMMON-labelled item', () => {
    const rand = seeded(11);
    for (let i = 0; i < 3000; i++) {
      const r = rollLootBox(byId.loot_uncommon, [], rand);
      expect(itemRarity(r.item).id, `${r.item.id} reads ${itemRarity(r.item).id}`).not.toBe('common');
    }
  });

  it('the Eternal box never pays a MYTHIC-labelled item', () => {
    const rand = seeded(13);
    for (let i = 0; i < 3000; i++) {
      const r = rollLootBox(byId.loot_eternal, [], rand);
      for (const item of (r.items || [r.item])) {
        expect(itemRarity(item).id, `${item.id}`).not.toBe('mythic');
      }
    }
  });

  it('still reaches UP — a Rare box can pay a Legendary', () => {
    // The overlapping ranges are the upside; only the downside is closed.
    const rand = seeded(17);
    let up = 0;
    for (let i = 0; i < 3000; i++) {
      const r = rollLootBox(byId.loot_rare, [], rand);
      if (r.item && itemRarity(r.item).id === 'legendary') up++;
    }
    expect(up).toBeGreaterThan(0);
  });

  it('applies to the pool, the reach-up, the collection and the lucky drop alike', () => {
    for (const tier of LOOT_TIERS) {
      for (let v = tier.min; v <= tier.max; v += Math.max(1, Math.floor((tier.max - tier.min) / 150))) {
        for (const item of lootItemPool(tier, v)) expect(readsBelow(tier, item), `${tier.id} pool: ${item.id}`).toBe(false);
        for (const item of reachUpItems(tier, v)) expect(readsBelow(tier, item), `${tier.id} reach-up: ${item.id}`).toBe(false);
      }
      for (const item of reachableLootItems(tier)) expect(readsBelow(tier, item), `${tier.id} collection: ${item.id}`).toBe(false);
      for (const item of boxEligibleItems(tier)) expect(readsBelow(tier, item)).toBe(false);
      // The lucky drop, forced: rand() below the chance, then a pick.
      const rand = seeded(19);
      for (let i = 0; i < 300; i++) {
        const item = rollLuckyDrop(tier, [], () => (i % 2 ? rand() : 0));
        if (item) expect(readsBelow(tier, item), `${tier.id} lucky: ${item.id}`).toBe(false);
      }
    }
  });

  it('EVERY FLOOR HAS AN ITEM OF THE BOX\'S OWN RANK STANDING ON IT', () => {
    // The rank rule shrinks every pool, so the guarantee that no roll lands
    // in an empty one has to be re-proved with the rank applied: a roll of
    // exactly the floor must still find something.
    for (const tier of LOOT_TIERS) {
      const atFloor = boxEligibleItems(tier).filter(i => i.price === tier.min);
      expect(atFloor.length, `${tier.id}: nothing of its rank is priced at its ${tier.min} floor`).toBeGreaterThan(0);
      expect(lootItemPool(tier, tier.min).length, `${tier.id} rolls its floor into an empty pool`).toBeGreaterThan(0);
    }
  });

  it('the Uncommon floor is the bottom of the UNCOMMON label, and the box is still a gamble', () => {
    const uncommonStartsAt = RARITY_TIERS.find(t => t.id === 'common').under;
    expect(byId.loot_uncommon.min).toBe(uncommonStartsAt);
    expect(byId.loot_uncommon.min).toBeLessThanOrEqual(byId.loot_uncommon.price / 2);
  });

  it('keeps the Uncommon box worth about 90% of its price, like every other tier', () => {
    const t = byId.loot_uncommon;
    const ev = t.min + (t.max - t.min) / (t.skew + 1);
    expect(ev / t.price).toBeGreaterThan(0.85);
    expect(ev / t.price).toBeLessThan(0.95);
  });

  it('is measured against the same ladder the shop prints', () => {
    // Every box tone is a rung on the ladder; a tone that is not would rank
    // -1 and let everything through.
    for (const tier of LOOT_TIERS) expect(rank(tier.tone), tier.tone).toBeGreaterThanOrEqual(0);
    for (const item of SHOP_ITEMS) expect(rank(itemRarity(item)?.id), item.id).toBeGreaterThanOrEqual(0);
  });
});
