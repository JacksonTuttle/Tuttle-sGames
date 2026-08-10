/**
 * rarity.test.js — the rarity ladder shown on every shop and inventory card.
 *
 * Rarity is derived from price rather than stored, which is only safe if the
 * bands actually line up with how the catalogue was priced. These check that
 * they do — and, in particular, that the 52 loot-box items land on the tier
 * their own `rarity` field already claims, since a Common box item labelled
 * RARE on the shelf would be a straightforwardly wrong thing to tell someone.
 */
import { describe, it, expect } from 'vitest';
import { SHOP_ITEMS, RARITY_TIERS, itemRarity } from '../../utils/shop';
import {
  COMMON_LOOT_ITEMS, RARE_LOOT_ITEMS, LEGENDARY_LOOT_ITEMS, DARK_MATTER_ITEMS,
} from '../../utils/lootItems';

const cosmetics = SHOP_ITEMS.filter(i => i.type !== 'tag' && i.type !== 'consumable');

describe('the ladder', () => {
  it('puts every catalogue item on exactly one rung', () => {
    for (const item of SHOP_ITEMS) {
      const r = itemRarity(item);
      expect(r, `${item.id} (${item.price}) has no rarity`).toBeTruthy();
      expect(RARITY_TIERS).toContain(r);
    }
  });

  it('climbs, so a dearer item is never rarer than a cheaper one', () => {
    const rank = (item) => RARITY_TIERS.indexOf(itemRarity(item));
    const sorted = [...cosmetics].sort((a, b) => a.price - b.price);
    for (let i = 1; i < sorted.length; i++) {
      expect(rank(sorted[i]), `${sorted[i].id} vs ${sorted[i - 1].id}`)
        .toBeGreaterThanOrEqual(rank(sorted[i - 1]));
    }
  });

  it('has bands in ascending order with an open top', () => {
    for (let i = 1; i < RARITY_TIERS.length; i++) {
      expect(RARITY_TIERS[i].under).toBeGreaterThan(RARITY_TIERS[i - 1].under);
    }
    expect(RARITY_TIERS[RARITY_TIERS.length - 1].under).toBe(Infinity);
  });

  it('handles an item with no price rather than mislabelling it', () => {
    expect(itemRarity(null)).toBe(null);
    expect(itemRarity({})).toBe(null);
    expect(itemRarity({ price: -1 })).toBe(null);
    expect(itemRarity({ price: 0 })).toBe(RARITY_TIERS[0]);
  });
});

describe('it agrees with the loot boxes', () => {
  // The stored `rarity` on a loot item is what decides which box it drops
  // from. If the shelf label disagreed with the box, one of them is lying.
  const shows = (items, id) => {
    for (const item of items) {
      expect(itemRarity(item).id, `${item.id} at ${item.price}`).toBe(id);
    }
  };

  it('labels Common box items COMMON', () => shows(COMMON_LOOT_ITEMS, 'common'));
  it('labels Rare box items RARE', () => shows(RARE_LOOT_ITEMS, 'rare'));
  it('labels Legendary box items LEGENDARY', () => shows(LEGENDARY_LOOT_ITEMS, 'legendary'));
  it('labels the Dark Matter set MYTHIC', () => shows(DARK_MATTER_ITEMS, 'mythic'));
});

describe('the spread is real', () => {
  it('actually uses every rung', () => {
    // A ladder where everything lands on one rung tells a player nothing.
    for (const tier of RARITY_TIERS) {
      const n = cosmetics.filter(i => itemRarity(i) === tier).length;
      expect(n, `nothing in the shop is ${tier.label}`).toBeGreaterThan(0);
    }
  });

  it('keeps most things common and the top rung nearly empty', () => {
    // "Super rare and super common" is a shape, not a label: the bulk should
    // sit at the bottom and only a handful at the top, or rare means nothing.
    const count = (id) => cosmetics.filter(i => itemRarity(i).id === id).length;
    expect(count('common')).toBeGreaterThan(cosmetics.length * 0.3);
    expect(count('mythic')).toBeLessThan(cosmetics.length * 0.05);
    expect(count('mythic')).toBeGreaterThan(0);
  });

  it('spans a genuinely wide price range', () => {
    const prices = cosmetics.map(i => i.price);
    expect(Math.max(...prices) / Math.min(...prices)).toBeGreaterThan(1000);
  });
});
