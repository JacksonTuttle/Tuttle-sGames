/**
 * shopRulesCatalog.test.js — the shop and the security rules agree on price.
 *
 * A rule cannot import anything, so every purchasable item's price is typed
 * out TWICE: once in src/utils/shop.js, once as a literal in
 * firestore.rules' shopItemPrices(). Nothing checked that the two lists
 * matched, and the failure is silent in the worst direction — the shop shows
 * the item, the card renders, the button is enabled, and the write is refused
 * by the server for a reason no player can see. A typo'd price is worse still:
 * the client deducts one number, the rule insists on another, and the purchase
 * fails every time for that one item while every other item works.
 *
 * This is the file that would have caught it. It parses the rules and compares
 * both directions, because both are bugs: an item missing from the rules is
 * unbuyable, and an id in the rules that no longer exists in the catalogue is
 * dead weight in a map the purchase path pays evaluation budget to build.
 *
 * The deliberate absences are the `lootOnly` sets — Dark Matter and God.
 * shopItemPrices() is what isValidShopPurchase buys FROM, so listing the two
 * rarest sets in the game would have made them purchasable for coins, the one
 * thing they must never be. They are granted by their own drop rules, which
 * check no price at all. That exception is pinned here rather than merely
 * commented, so nobody can quietly "fix" the gap by adding a price — and it is
 * expressed as `lootOnly` rather than as a list of ids, so a new item added to
 * either set inherits the protection instead of quietly going on sale.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/economy/coinLog', () => ({ logCoins: () => Promise.resolve(true) }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}), collection: () => ({}), getDoc: vi.fn(), writeBatch: vi.fn(),
  increment: vi.fn(), arrayUnion: vi.fn(), arrayRemove: vi.fn(), onSnapshot: vi.fn(),
}));

const { SHOP_ITEMS, EQUIP_SLOTS, TYPE_LABELS } = await import('../../utils/economy/shop');

const rules = fs.readFileSync('firestore.rules', 'utf8');

/**
 * The price maps, straight out of the rules text — BOTH of them.
 *
 * There are two because a hundred pieces of animal kit added to the single map
 * put every purchase in the game over Firestore's expression budget, and a
 * budget failure reads as a denial: the shop simply stopped selling anything.
 * isValidShopPurchase now picks a table by id, so an item priced in either one
 * is priced. Parsing only the first would have this file report a hundred
 * missing prices that are not missing — which is the same as reporting nothing.
 */
/**
 * ── EVERY PRICE FUNCTION IN THE RULES, FOUND BY SHAPE ───────────────────────
 *
 * The catalogue used to be one `shopItemPrices()` map and these tests named it.
 * It is now split by id prefix — carPrices(), framePrices(), and so on —
 * because one 214-entry map built per request pushed the sell-back clause past
 * Firestore's 1000-expression budget.
 *
 * So the functions are found by SHAPE rather than by a list of names. A list
 * would have to be edited every time a category is added, and the failure mode
 * of forgetting is this file reporting a hundred missing prices that are not
 * missing — or worse, reporting that an item has no price when it has one.
 */
const RULE_PRICE_FNS = [...rules.matchAll(/function ([A-Za-z]+Prices)\(\)/g)].map(m => m[1]);

const priceBlocks = () => {
  if (!RULE_PRICE_FNS.length) throw new Error('no *Prices() functions found in firestore.rules');
  return RULE_PRICE_FNS.map((name) => {
    const body = new RegExp(`function ${name}\\(\\)\\s*\\{\\s*return\\s*\\{([\\s\\S]*?)\\n\\s*\\};`).exec(rules);
    if (!body) throw new Error(`could not read ${name}() in firestore.rules`);
    return body[1];
  }).join('\n');
};

const rulePrices = (() => {
  const out = {};
  for (const m of priceBlocks().matchAll(/'([A-Za-z0-9_]+)'\s*:\s*(\d+)/g)) out[m[1]] = Number(m[2]);
  return out;
})();

/** Granted by a drop, never sold. */
const neverSold = SHOP_ITEMS.filter(i => i.lootOnly);

describe('the rules know about every item that can be bought', () => {
  it('parsed a real catalogue out of the rules', () => {
    // Guards the regex itself. If this file ever silently parsed nothing, both
    // directions below would pass vacuously and prove exactly nothing.
    expect(Object.keys(rulePrices).length).toBeGreaterThan(80);
  });

  it('EVERY SHOP ITEM HAS A PRICE IN THE RULES', () => {
    const missing = SHOP_ITEMS
      .filter(i => !(i.id in rulePrices))
      .filter(i => !i.lootOnly)
      .map(i => `${i.id} (${i.price})`);
    expect(missing, 'these are visible in the shop but the server will refuse them').toEqual([]);
  });

  it('AND IT IS THE SAME PRICE', () => {
    // The nastier half. A wrong number here fails only that one item, only at
    // the moment of purchase, with no message.
    const wrong = SHOP_ITEMS
      .filter(i => i.id in rulePrices && rulePrices[i.id] !== i.price)
      .map(i => `${i.id}: shop ${i.price} vs rules ${rulePrices[i.id]}`);
    expect(wrong).toEqual([]);
  });

  it('has no prices for items that no longer exist', () => {
    const ids = new Set(SHOP_ITEMS.map(i => i.id));
    expect(Object.keys(rulePrices).filter(id => !ids.has(id))).toEqual([]);
  });

  it('STILL REFUSES TO SELL DARK MATTER OR GOD', () => {
    expect(neverSold.length, 'no lootOnly items found — has the flag moved?')
      .toBeGreaterThan(0);
    for (const item of neverSold) {
      expect(rulePrices[item.id], `${item.id} became purchasable`).toBeUndefined();
    }
  });
});

describe('every equip slot is enforced', () => {
  // A slot the rules do not check is a slot anybody can wear without owning —
  // and it fails open, so nothing looks wrong until somebody notices a player
  // in a cosmetic they never bought.
  it('EVERY SLOT IN EQUIP_SLOTS IS CHECKED BY isValidEquip', () => {
    const fn = /function isValidEquip\(after\)\s*\{([\s\S]*?)\n\s*\}/.exec(rules);
    expect(fn, 'could not find isValidEquip').toBeTruthy();
    for (const slot of EQUIP_SLOTS) {
      expect(fn[1], `${slot} is equippable without being owned`).toContain(`'${slot}'`);
    }
  });

  it('every equippable type has a slot and a label', () => {
    const types = new Set(SHOP_ITEMS.map(i => i.type).filter(t => t !== 'consumable'));
    for (const type of types) {
      expect(EQUIP_SLOTS, `${type} has no equip slot`).toContain(type);
      expect(TYPE_LABELS[type], `${type} has no shop heading`).toBeTruthy();
    }
  });
});
