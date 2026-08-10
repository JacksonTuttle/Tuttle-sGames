/**
 * lootBox.js — mystery boxes: pay a fixed price, get a reward worth somewhere
 * in that box's range.
 *
 * THE SHAPE OF THE GAMBLE
 *
 * Each tier names a range the reward can land in. Within that range the roll
 * is deliberately NOT uniform — it's `min + span · rᵏ`, which crowds results
 * toward the bottom and makes the top end a genuine jackpot. That matters
 * most for Legendary: uniform over 25,000–1,000,000 averages 512,500 on a
 * 50,000 box, so buying them forever would print money and the currency
 * would stop meaning anything within a day. The skews below are chosen so
 * each tier returns about 90% of its price on average — a house edge, like
 * the casino games — while the advertised range stays exactly as advertised.
 *
 * The ranges overlap on purpose (a lucky Rare can beat an unlucky
 * Legendary). What separates the tiers is the floor you're guaranteed and
 * how far the ceiling reaches, not a slot in a chain.
 *
 * ITEMS, AND THE DUPLICATE RULE
 *
 * A box can pay coins or a shop item. The item is picked from those priced
 * between 60% and 100% of the rolled value, so what you get is always worth
 * roughly what you rolled — and, critically, an item's price can never
 * exceed the value that was rolled. That is what keeps the duplicate path
 * safe: a duplicate refunds the ITEM'S price, so if it could outrun the roll
 * the box would be a money printer through the back door.
 *
 * Unique tags are excluded entirely. They're 1-of-1 and owning one means
 * holding a claim doc in shopTags; handing them out here would need that
 * claim and could hand two people the same tag.
 */
import { doc, getDoc, updateDoc, increment, arrayUnion, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { isGuest } from './guest';
import { SHOP_ITEMS } from './shop';

/**
 * How often a box pays an item rather than coins, when an item of the right
 * value exists at all. Rewards are worth the same either way — this only
 * decides which form it takes.
 */
export const ITEM_CHANCE = 0.55;

/**
 * An item may be worth no less than this fraction of the rolled value, so a
 * big roll can't hand back a 1,000-coin trail. The ceiling is the roll
 * itself — see the duplicate note in the module comment.
 */
export const ITEM_VALUE_FLOOR = 0.6;

/**
 * The three boxes. `skew` is the exponent described above: 1 would be
 * uniform, higher crowds toward `min`.
 *
 * Expected value at these skews is min + span/(skew+1):
 *   Common     ≈ 2,700 of 3,000    (90%)
 *   Rare       ≈ 11,000 of 12,000  (92%)
 *   Legendary  ≈ 44,900 of 50,000  (90%)
 *
 * Rare is the flat one by arithmetic, not by choice: its floor of 10,000 is
 * already 83% of its 12,000 price, so the most it can ever lose you is
 * 2,000 and the distribution has barely 800 coins of room to work in. It is
 * a low-variance box — nearly every one pays a little under what it cost,
 * with roughly 1 in 140 clearing 40,000.
 */
export const LOOT_TIERS = [
  {
    id: 'loot_common', name: 'Common Loot Box', tone: 'common', icon: '📦',
    price: 3000, min: 0, max: 10000, skew: 2.7,
    desc: 'A mystery box. Anything from nothing at all up to 10,000 coins.',
  },
  {
    id: 'loot_rare', name: 'Rare Loot Box', tone: 'rare', icon: '🎁',
    price: 12000, min: 10000, max: 50000, skew: 39,
    desc: 'Never pays under 10,000, and can reach 50,000.',
  },
  {
    id: 'loot_legendary', name: 'Legendary Loot Box', tone: 'legendary', icon: '🏆',
    price: 50000, min: 25000, max: 1000000, skew: 48,
    desc: 'At least 25,000, and the only place a million can come from. Rarely.',
  },
];

export const tierById = (id) => LOOT_TIERS.find(t => t.id === id) || null;

/** The dearest box, which is what bounds a single open's cost. */
export const MAX_LOOT_PRICE = Math.max(...LOOT_TIERS.map(t => t.price));
/** The most any box can pay, which is what the security rule bounds. */
export const MAX_LOOT_REWARD = Math.max(...LOOT_TIERS.map(t => t.max));

/** The reward value for one open: `min + span · rᵏ`, rounded to a coin. */
export function rollLootValue(tier, rand = Math.random) {
  const r = Math.min(Math.max(rand(), 0), 1);
  return Math.round(tier.min + (tier.max - tier.min) * Math.pow(r, tier.skew));
}

/** Items a roll of `value` could hand out — see ITEM_VALUE_FLOOR. */
export function lootItemPool(tier, value) {
  const floor = Math.max(tier.min, value * ITEM_VALUE_FLOOR);
  return SHOP_ITEMS.filter(i => i.type !== 'tag' && i.price <= value && i.price >= floor);
}

/**
 * Rolls one open against the player's current inventory.
 *
 * Returns { kind, item, coins, value } where kind is:
 *   'coins'     — plain coins, `coins` of them
 *   'item'      — a new item, no coins
 *   'duplicate' — an item they already had, refunded at the item's price
 *
 * `rand` is injectable so tests can pin an outcome.
 */
export function rollLootBox(tier, inventory = [], rand = Math.random) {
  const value = rollLootValue(tier, rand);
  const pool = lootItemPool(tier, value);
  if (pool.length && rand() < ITEM_CHANCE) {
    const item = pool[Math.min(Math.floor(rand() * pool.length), pool.length - 1)];
    if (inventory.includes(item.id)) {
      return { kind: 'duplicate', item, coins: item.price, value };
    }
    return { kind: 'item', item, coins: 0, value };
  }
  return { kind: 'coins', item: null, coins: value, value };
}

/**
 * Buys and opens a box in one write, returning what was in it.
 *
 * The reward lands BEFORE the tap-to-open animation runs, on purpose: the
 * taps are presentation, and a player who closes the screen half way through
 * has still been paid. Deciding it at the end would mean a closed tab could
 * take the price and give nothing.
 *
 * Like every other payout in this app the outcome is client-rolled; the rule
 * bounds how much a single open can move and how often one can happen. See
 * isValidLootBoxOpen in firestore.rules.
 */
export async function openLootBox(uid, tier) {
  if (isGuest()) throw new Error('Create an account to shop');
  if (!uid || !tier) throw new Error('Not enough coins');
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  const data = snap.exists() ? snap.data() : {};
  const coins = typeof data.coins === 'number' ? data.coins : 100;
  const inventory = data.inventory || [];
  if (coins < tier.price) throw new Error('Not enough coins');

  const result = rollLootBox(tier, inventory);
  const update = {
    coins: increment(result.coins - tier.price),
    lootOpens: increment(1),
    lootLastOpenAt: serverTimestamp(),
  };
  if (result.kind === 'item') update.inventory = arrayUnion(result.item.id);
  await updateDoc(userRef, update);
  return result;
}
