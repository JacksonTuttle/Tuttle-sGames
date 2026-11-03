/**
 * rarity.test.js — the rarity ladder shown on every shop and inventory card.
 *
 * Rarity used to be DERIVED FROM PRICE, and that worked while the catalogue
 * was one ladder. It stopped working when the Mythic and Eternal boxes
 * arrived: their ranges overlap by design, so a 155,000 Mythic item sits
 * below a 160,000 Legendary one, and price can no longer tell them apart.
 * Deriving it from price is also exactly how Ouroboros — merely the dearest
 * thing the bands knew about — ended up describing itself as the rarest thing
 * in the game while four rarities sat above it.
 *
 * So an item's own `rarity` now wins, and the price bands are the fallback
 * for the cosmetics that predate loot boxes and carry no rarity at all. These
 * check both halves.
 */
import { describe, it, expect } from 'vitest';
import { SHOP_ITEMS, RARITY_TIERS, PRICE_BANDS, itemRarity } from '../../utils/economy/shop';
import {
  COMMON_LOOT_ITEMS, RARE_LOOT_ITEMS, LEGENDARY_LOOT_ITEMS, DARK_MATTER_ITEMS,
  MYTHIC_LOOT_ITEMS, ETERNAL_LOOT_ITEMS, GOD_ITEMS,
} from '../../utils/economy/lootItems';

const cosmetics = SHOP_ITEMS.filter(i => i.type !== 'tag' && i.type !== 'consumable');

describe('the ladder', () => {
  it('puts every catalogue item on exactly one rung', () => {
    for (const item of SHOP_ITEMS) {
      const r = itemRarity(item);
      expect(r, `${item.id} (${item.price}) has no rarity`).toBeTruthy();
      expect(RARITY_TIERS).toContain(r);
    }
  });

  it('climbs for the items that have no rarity of their own', () => {
    // The original catalogue is still one price ladder, and for it the bands
    // are the whole story — so within that set, dearer must never be rarer.
    const rank = (item) => RARITY_TIERS.indexOf(itemRarity(item));
    const sorted = cosmetics.filter(i => !i.rarity).sort((a, b) => a.price - b.price);
    expect(sorted.length, 'no unrarified items left to check').toBeGreaterThan(20);
    for (let i = 1; i < sorted.length; i++) {
      expect(rank(sorted[i]), `${sorted[i].id} vs ${sorted[i - 1].id}`)
        .toBeGreaterThanOrEqual(rank(sorted[i - 1]));
    }
  });

  it('reads an item\'s OWN rarity ahead of its price', () => {
    // The overlap that broke the price-only ladder, pinned as the reason this
    // works the way it does: a cheaper Mythic outranks a dearer Legendary.
    const mythic = cosmetics.find(i => i.rarity === 'mythic');
    const legendary = cosmetics
      .filter(i => i.rarity === 'legendary' && i.price > mythic.price)
      .sort((a, b) => a.price - b.price)[0];
    expect(legendary, 'no dearer Legendary to compare against').toBeTruthy();
    expect(RARITY_TIERS.indexOf(itemRarity(mythic)))
      .toBeGreaterThan(RARITY_TIERS.indexOf(itemRarity(legendary)));
  });

  it('has bands in ascending order with an open top', () => {
    /**
     * PRICE_BANDS, not RARITY_TIERS, and the difference is the bug this now
     * guards. The whole ladder used to carry `under` numbers, and the four
     * rungs above Mythic held sentinels picked to sit out of the fallback's
     * way — with `god` on Infinity, because something had to be. The comment
     * said "Mythic is the top of what price alone can reach" and the code
     * said otherwise: every item dearer than 4,000,000 read as GOD.
     *
     * Nothing was dearer than 4,000,000 until the Sovereign deep end arrived
     * at up to 1.5 billion, and sixteen buyable banners became the rarest
     * thing in the game. So the set-only rungs carry no band at all now, the
     * fallback walks PRICE_BANDS, and this asks the question of the list that
     * is actually walked.
     *
     * Sabotage: drop `!t.setOnly` from PRICE_BANDS and the open top moves to
     * a rung no price should reach — godSet.test.js names it immediately.
     */
    expect(PRICE_BANDS.length, 'the price ladder has collapsed to nothing')
      .toBeGreaterThan(3);
    for (let i = 1; i < PRICE_BANDS.length; i++) {
      expect(PRICE_BANDS[i].under).toBeGreaterThan(PRICE_BANDS[i - 1].under);
    }
    expect(PRICE_BANDS[PRICE_BANDS.length - 1].under).toBe(Infinity);
    expect(PRICE_BANDS[PRICE_BANDS.length - 1].id,
      'price alone can now reach a rung that is supposed to be set-only')
      .toBe('mythic');
    // And no set-only rung carries a band for the fallback to land on.
    for (const t of RARITY_TIERS.filter(t => t.setOnly)) {
      expect(t.under, `${t.id} still has a price band`).toBeUndefined();
    }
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
  it('labels the Dark Matter set DARK MATTER, not MYTHIC', () => {
    // It wore the MYTHIC label back when that was simply the dearest band.
    // Mythic is now a box with 25 items of its own, and calling a Dark Matter
    // piece by that name would point at the wrong box entirely.
    shows(DARK_MATTER_ITEMS, 'darkmatter');
  });
  it('labels Mythic box items MYTHIC', () => shows(MYTHIC_LOOT_ITEMS, 'mythic'));
  it('labels Eternal box items ETERNAL', () => shows(ETERNAL_LOOT_ITEMS, 'eternal'));
  it('labels the God set GOD', () => shows(GOD_ITEMS, 'god'));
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
    expect(count('common')).toBeGreaterThan(cosmetics.length * 0.2);
    // The top rung is the one that has to stay nearly empty, and it is the
    // God pair alone — two items out of two hundred.
    expect(count('god')).toBe(2);
    expect(count('darkmatter')).toBe(2);
  });

  it('spans a genuinely wide price range', () => {
    const prices = cosmetics.map(i => i.price);
    expect(Math.max(...prices) / Math.min(...prices)).toBeGreaterThan(1000);
  });
});
