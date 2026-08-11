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
import { DARK_MATTER_IDS, DARK_MATTER_ITEMS, DARK_MATTER_VALUE,
  ETERNAL_IDS, ETERNAL_ITEMS, ETERNAL_VALUE } from './lootItems';

/**
 * How often a box pays an item rather than coins, when any item at all fits
 * the roll. A box is a mystery box: coins are the consolation, not the
 * usual result, so this is deliberately high.
 */
export const ITEM_CHANCE = 0.9;

/**
 * Value bands tried in order, as a fraction of the rolled value. The first
 * one with anything in it wins, so a reward is normally worth 75–100% of
 * what was rolled and only drifts cheaper when nothing that dear exists.
 *
 * Widening like this instead of holding one narrow band is what stopped
 * coins being the common outcome: with a single 60% floor there was often
 * simply nothing priced in the window, and an empty pool means coins no
 * matter how high ITEM_CHANCE is.
 *
 * TWO FLOORS, AND BOTH MATTER.
 *
 * Every band is additionally clamped up to the TIER's own minimum, because
 * that minimum is a promise printed on the card — "never pays under 10,000".
 * Without the clamp a Rare rolling 10,667 could hand out an 8,000 banner
 * through the 75% band and break its own advertisement, which is exactly
 * what it did. The clamp costs nothing: every tier has several items priced
 * at its floor, so the widest band is never empty.
 *
 * The CEILING is the roll itself in every band, and that is the part that
 * must not move — see the duplicate note in the module comment.
 */
export const ITEM_VALUE_BANDS = [0.75, 0.4, 0];

/**
 * The Dark Matter set's chance on a single Legendary box — 1 in 500.
 *
 * It is checked BEFORE the value roll and replaces the whole reward, because
 * the set is worth three times the most a box can ever roll: there is no
 * value that could legitimately produce it. At 50,000 a box that's about
 * 25,000,000 coins of expected spend for the pair, which is the point.
 *
 * It costs the house nothing in coins — the two pieces can't be sold and
 * can't drop twice — so the tiers' ~90% coin return is unchanged bar the
 * 0.2% of Legendary boxes that pay cosmetics instead.
 */
export const DARK_MATTER_CHANCE = 1 / 500;

/**
 * ETERNAL — 1 in 10,000 Legendary boxes, and nowhere else at all.
 *
 * Twenty times rarer than Dark Matter, which is the point: there had to be a
 * rung above the thing that was already the rarest, and a rung that is merely
 * twice as hard is not a rung anybody feels. At 50,000 a box that's about
 * 500,000,000 coins of expected spend for the pair — not a number reached by
 * grinding, which is what makes it worth having.
 *
 * Checked BEFORE Dark Matter, so on the vanishing chance both roll on the
 * same box the rarer one wins. Costs the house nothing in coins: the pieces
 * can't be sold and can't drop twice.
 */
export const ETERNAL_CHANCE = 1 / 10000;
export const ETERNAL_TIER_ID = 'loot_legendary';

/**
 * The lucky drop: any box can hand out anything, once in a long while.
 *
 * It ignores the value roll entirely — that is the whole appeal, a 2,000
 * Common turning up a 150,000 ring — which means it also ignores the rule
 * that keeps an item's price under the roll. That rule exists to stop a
 * DUPLICATE refunding more than the roll could pay, so the lucky drop is
 * made safe from the other end instead: it only ever picks something the
 * player does NOT already own, and pays no coins. There is nothing to
 * refund, so there is nothing to exploit.
 *
 * It still respects the tier's FLOOR. A Legendary box "luckily" handing over
 * an 800-coin Rustbucket would be a downgrade dressed as a prize, and would
 * break the never-pays-under promise printed on the card.
 */
export const LUCKY_DROP_CHANCE = 1 / 200;

/**
 * How much rarer an item gets for reaching further past the box's ceiling.
 *
 * Picking uniformly made a 1,000,000 frame exactly as likely as an 800 one,
 * which is not what "any box can drop anything" should mean. Anything within
 * the box's own ceiling keeps full weight; past it the weight falls off as
 * (ceiling / price)^POWER, so at 1 it reads simply as "twice as dear, half
 * as likely".
 *
 * That one line produces the shape the tiers ought to have on their own: a
 * Legendary box's ceiling is a million, so nothing is ever penalised there
 * and its shot at the dear items is the plain one. A Common box's ceiling is
 * 8,000, so the same item is 125 times less likely out of it. The dearer the
 * box, the better your odds on the dear things — and a Common turning up a
 * Millionaire is the genuine fluke it should be.
 */
export const LUCKY_OVERREACH_POWER = 1;
export const DARK_MATTER_TIER_ID = 'loot_legendary';
export { DARK_MATTER_IDS, DARK_MATTER_VALUE, ETERNAL_IDS, ETERNAL_VALUE };

/**
 * The three boxes. `skew` is the exponent described above: 1 would be
 * uniform, higher crowds toward `min`.
 *
 * Expected value at these skews is min + span/(skew+1):
 *   Common     ≈ 1,600 of 2,000    (80%)
 *   Uncommon   ≈ 4,500 of 5,000    (90%)
 *   Rare       ≈ 18,000 of 20,000  (90%)
 *   Legendary  ≈ 44,900 of 50,000  (90%)
 *
 * Common is the harsh one on purpose. Its skew is what makes beating 3,000
 * hard — about 1 box in 5, against 5 in 8 for the Uncommon it sits under —
 * and that steepness is also what drags its average to ~82% rather than 90%.
 * A cheap box being the worse deal per coin is the trade for being the one
 * you can afford.
 *
 * WHY THE TWO CHEAP BOXES DON'T FLOOR AT ZERO
 *
 * Nothing in the game costs less than 250, so a roll under that can't buy
 * anything and has to pay coins instead. With a floor of 0 and a curve steep
 * enough to make 3,000 rare, a QUARTER of Common rolls came in under 31 —
 * and the box paid coins about half the time, which is the opposite of what
 * a box of things is for. Flooring both at 250 means every roll can afford
 * something, and items land on ~90% of opens across all four tiers.
 *
 * Each floor sits at or below half its price, so every box is a real gamble
 * — at 12,000 Rare guaranteed 83% of its price back and had almost nowhere
 * to move, which made it a near-risk-free box wearing a gambler's clothes.
 *
 * EVERY FLOOR NEEDS AN ITEM STANDING ON IT
 *
 * The pool for a roll is everything priced between the floor and the roll, so
 * a floor with no item AT it means every roll in the gap has nothing to give
 * and pays coins. The skews crowd rolls toward the floor, which puts the gap
 * exactly where the rolls are: repricing the cheapest Legendary from 25,000
 * to 30,000 — half a percent of a range a million wide — put 90% of Legendary
 * rolls in the dead zone and took the box from 96% items to 10%.
 *
 * So a floor can't be chosen on its own. It moves with the cheapest item of
 * that tier, and raising it to follow an item is limited by the half-price
 * rule above: 30,000 guaranteed on a 50,000 box isn't a gamble any more.
 */
export const LOOT_TIERS = [
  {
    id: 'loot_common', name: 'Common Loot Box', tone: 'common', icon: '📦',
    price: 2000, min: 250, max: 8000, skew: 4.6,
    desc: 'The cheap one. Up to 8,000 — but anything over 3,000 is a genuine stroke of luck.',
  },
  {
    id: 'loot_uncommon', name: 'Uncommon Loot Box', tone: 'uncommon', icon: '🎊',
    price: 5000, min: 250, max: 10000, skew: 1.294,
    desc: 'A step up. Up to 10,000 coins, and over 3,000 more often than not.',
  },
  {
    id: 'loot_rare', name: 'Rare Loot Box', tone: 'rare', icon: '🎁',
    price: 20000, min: 10000, max: 50000, skew: 4,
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

/**
 * Items a roll of `value` could hand out, from the tightest band that has
 * anything in it — see ITEM_VALUE_BANDS.
 *
 * Bounded at BOTH ends. Nothing dearer than the roll is ever eligible, in
 * any band, which is what keeps the duplicate refund safe: a duplicate pays
 * the item's price, and an item above the roll would pay more than the roll
 * could. And nothing cheaper than the tier's floor is eligible either, which
 * is what makes "never pays under 10,000" true of the item as well as the
 * coins.
 *
 * Dark Matter is excluded explicitly as well as being priced above every
 * possible roll, because it has its own drop path — a duplicate refund of
 * 1,500,000 out of a 50,000 box would end the economy in an afternoon.
 */
export function lootItemPool(tier, value) {
  const affordable = SHOP_ITEMS.filter(i => i.type !== 'tag'
    && !DARK_MATTER_IDS.includes(i.id)
    && !ETERNAL_IDS.includes(i.id)
    && i.price <= value
    // The tier's own floor. A box may never hand out something worth less
    // than it promised, whatever the band widening does.
    && i.price >= tier.min);
  if (!affordable.length) return [];
  for (const band of ITEM_VALUE_BANDS) {
    const pool = affordable.filter(i => i.price >= value * band);
    if (pool.length) return pool;
  }
  return affordable;
}

/**
 * The lucky drop for one open, or null. See LUCKY_DROP_CHANCE.
 *
 * Owned items are filtered out BEFORE the pool is picked from rather than
 * after, so owning most of the catalogue makes a lucky drop rarer but never
 * turns one into a duplicate.
 */
export function rollLuckyDrop(tier, inventory = [], rand = Math.random) {
  if (rand() >= LUCKY_DROP_CHANCE) return null;
  const pool = SHOP_ITEMS.filter(i => i.type !== 'tag'
    && !DARK_MATTER_IDS.includes(i.id)
    && !ETERNAL_IDS.includes(i.id)
    && i.price >= tier.min
    && !inventory.includes(i.id));
  if (!pool.length) return null;
  return weightedPick(pool, i => luckyWeight(tier, i), rand);
}

/** How likely one item is in a lucky drop — see LUCKY_OVERREACH_POWER. */
export function luckyWeight(tier, item) {
  return Math.pow(Math.min(1, tier.max / item.price), LUCKY_OVERREACH_POWER);
}

/** Picks from `pool` in proportion to `weightOf`. Falls back to the last
 *  entry only for floating-point drift at the very top of the range. */
function weightedPick(pool, weightOf, rand) {
  const total = pool.reduce((sum, i) => sum + weightOf(i), 0);
  if (!(total > 0)) return pool[Math.min(Math.floor(rand() * pool.length), pool.length - 1)];
  let ticket = rand() * total;
  for (const item of pool) {
    ticket -= weightOf(item);
    if (ticket < 0) return item;
  }
  return pool[pool.length - 1];
}

/** Whether this open is the Dark Matter drop. Legendary only, never twice. */
/**
 * Does this box produce the Eternal set?
 *
 * Legendary only, once ever. Holding either piece rules it out — half a set
 * arriving twice would be a state nobody could undo.
 */
export function rollsEternal(tier, inventory = [], rand = Math.random) {
  if (tier?.id !== ETERNAL_TIER_ID) return false;
  if (ETERNAL_IDS.some(id => inventory.includes(id))) return false;
  return rand() < ETERNAL_CHANCE;
}

export function rollsDarkMatter(tier, inventory = [], rand = Math.random) {
  if (tier.id !== DARK_MATTER_TIER_ID) return false;
  if (DARK_MATTER_IDS.some(id => inventory.includes(id))) return false;
  return rand() < DARK_MATTER_CHANCE;
}

/**
 * Rolls one open against the player's current inventory.
 *
 * Returns { kind, item, coins, value } where kind is:
 *   'coins'      — plain coins, `coins` of them
 *   'item'       — a new item, no coins
 *   'lucky'       — a new item from ANY price, ignoring the roll entirely.
 *                  Never one already owned, so it can never become a refund.
 *   'duplicate'  — an item they already had, refunded at the item's price
 *   'darkMatter' — the two-piece set, granted together. Never a duplicate:
 *                  it can't drop for anyone who already owns it.
 *
 * `rand` is injectable so tests can pin an outcome.
 */
export function rollLootBox(tier, inventory = [], rand = Math.random) {
  // The rarest thing first, so that on the vanishing chance both roll on the
  // same box the better one wins — see ETERNAL_CHANCE.
  if (rollsEternal(tier, inventory, rand)) {
    return { kind: 'eternal', item: null, items: ETERNAL_ITEMS, coins: 0, value: ETERNAL_VALUE };
  }
  // Then Dark Matter, which also replaces everything — see DARK_MATTER_CHANCE.
  if (rollsDarkMatter(tier, inventory, rand)) {
    return { kind: 'darkMatter', item: null, items: DARK_MATTER_ITEMS, coins: 0, value: DARK_MATTER_VALUE };
  }
  // Then the lucky drop, which also replaces the ordinary roll — see
  // LUCKY_DROP_CHANCE. Always a new item, so never a refund.
  const lucky = rollLuckyDrop(tier, inventory, rand);
  if (lucky) return { kind: 'lucky', item: lucky, coins: 0, value: lucky.price };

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
export async function openLootBox(uid, tier, { free = false } = {}) {
  if (isGuest()) throw new Error('Create an account to shop');
  if (!uid || !tier) throw new Error('Not enough coins');
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  const data = snap.exists() ? snap.data() : {};
  const coins = typeof data.coins === 'number' ? data.coins : 100;
  const inventory = data.inventory || [];
  // A box won from a challenge is paid for already — it costs a counter
  // rather than coins, so the balance check doesn't apply to it.
  const held = free ? (data.freeBoxes?.[tier.id] || 0) : 0;
  if (free && held < 1) throw new Error('No free box of that kind');
  if (!free && coins < tier.price) throw new Error('Not enough coins');

  const result = rollLootBox(tier, inventory);
  const update = {
    coins: increment(result.coins - (free ? 0 : tier.price)),
    lootOpens: increment(1),
    lootLastOpenAt: serverTimestamp(),
  };
  if (result.kind === 'item' || result.kind === 'lucky') {
    update.inventory = arrayUnion(result.item.id);
  }
  // Both halves land in the same write — the set is one gift, and a half of
  // it arriving on its own would be a bug nobody could undo.
  if (result.kind === 'darkMatter') update.inventory = arrayUnion(...DARK_MATTER_IDS);
  if (result.kind === 'eternal') update.inventory = arrayUnion(...ETERNAL_IDS);
  if (free) update[`freeBoxes.${tier.id}`] = increment(-1);
  await updateDoc(userRef, update);
  return result;
}
