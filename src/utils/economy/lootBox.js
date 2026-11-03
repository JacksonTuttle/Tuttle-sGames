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
 * A box always pays a shop item. It is picked from those priced between 60%
 * and 100% of the rolled value, so what you get is always worth roughly what
 * you rolled — and, critically, an item's price can never exceed the value
 * that was rolled. That is what keeps the duplicate path safe: a duplicate
 * refunds the ITEM'S price, so if it could outrun the roll the box would be a
 * money printer through the back door.
 *
 * The refund is capped a second time, at the BOX'S price — see
 * duplicateRefund. That cap is not about the roll, it is the only thing
 * standing between the Firestore rule and a coin faucet, and the note on that
 * function is the one to read before touching any of this.
 *
 * The pick PREFERS something you do not already own, so a duplicate only
 * happens when every item the roll could reach is already yours. It used to
 * pick blind, which made duplicates the ordinary outcome for anybody with a
 * decent collection — see lootItemPool.
 *
 * Unique tags are excluded entirely. They're 1-of-1 and owning one means
 * holding a claim doc in shopTags; handing them out here would need that
 * claim and could hand two people the same tag.
 */
import { doc, getDoc, updateDoc, increment, arrayUnion, serverTimestamp } from 'firebase/firestore';
import { db } from '../../firebase';
import { isGuest } from '../social/guest';
import { ownedIncludingListed } from './escrow';
import { SHOP_ITEMS, RARITY_TIERS, itemRarity } from './shop';
import { DARK_MATTER_IDS, DARK_MATTER_ITEMS, DARK_MATTER_VALUE,
  GOD_IDS, GOD_ITEMS, GOD_VALUE } from './lootItems';
import { logCoins } from './coinLog';

/**
 * A box ALWAYS pays an item. Coins are no longer an outcome.
 *
 * They used to be the consolation when the value roll landed somewhere no
 * item could fill, and they were never popular: paying 20,000 for a mystery
 * box and being handed 18,000 coins back is not a mystery, it is a fee. The
 * fallback in lootItemPool now guarantees a non-empty pool for every possible
 * roll, so there is nothing left for coins to be a consolation FOR.
 *
 * Duplicates still refund coins. That is a different thing — it is what you
 * get when the item you won is one you already own, and it is bounded twice:
 * by the item's own price, which can never exceed the roll, and by the box's
 * price, so an open can never come back worth more than it cost.
 */
export const ITEM_CHANCE = 1;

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
 * THE GOD SET — one Eternal box in ten, and nowhere else at all.
 *
 * It used to be 1 in 10,000 Legendary boxes. That made it something almost
 * nobody would ever hold; now there is a box built for it, so the odds moved
 * onto the box instead. At 1,500,000 a go, a tenth works out at about
 * 15,000,000 coins of expected spend for the pair — reachable, and a long way
 * from cheap.
 *
 * The other nine tenths pay an ordinary Eternal-tier item, which is why the
 * box is worth opening even when the set doesn't come.
 *
 * It cannot drop for anyone already holding a piece; that check turns the
 * tenth into a real ceiling rather than a repeating tax on the same person.
 */
export const GOD_CHANCE = 0.1;
export const GOD_TIER_ID = 'loot_eternal';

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
/**
 * ── THE DEAREST ITEM ANY BOX MAY PAY, AT ALL, EVER ─────────────────────────
 *
 * The lucky drop IGNORES THE VALUE ROLL — that is the whole appeal, and it is
 * why a Common box can turn up a Millionaire. The only thing standing between
 * it and the top of the catalogue is `luckyWeight`, which makes a dear item
 * unlikely rather than impossible: a weight of (8000/1500000000)^1 is not
 * zero, and `weightedPick` will land on it eventually.
 *
 * That was fine for as long as the catalogue stopped at 3,000,000 — about one
 * Eternal box, so the worst fluke in the game was worth two of the dearest
 * box. The deep end runs to 1.5 BILLION, and "unlikely" is not a bound: a
 * 2,000-coin Common box handing over a billion-coin ring would be the single
 * largest unearned payout in the app, arriving as a surprise rather than as a
 * bug report, and nothing in the rules would refuse it (isValidLootBoxOpen
 * cannot afford to price the item it grants — see SELL_BACK_MAX_PRICE).
 *
 * So boxes draw from the catalogue BELOW this line. 3,000,000 is exactly the
 * dearest item a box could already pay (frame_seraphim, out of an Eternal
 * box), so no shipped roll changes; it is a ceiling on what gets added next,
 * which is the thing that actually went wrong.
 */
export const LOOT_MAX_PRICE = 3000000;

/**
 * The dearest item THIS tier may pay, lucky drop included.
 *
 * It started as the single number above, and a single number stopped working
 * the moment a box was supposed to reach the deep end: raising it to
 * 1,500,000,000 for the Sovereign box would have handed the same reach to the
 * 2,000-coin Common one, through the lucky drop, which ignores the value roll
 * on purpose.
 *
 * So the ceiling moved onto the tier. Every shipped tier keeps LOOT_MAX_PRICE,
 * which is exactly the dearest item they could already pay, and the Sovereign
 * box names its own. The default is the SAFE one, so a tier added later
 * without thinking about this gets the old behaviour rather than the top of
 * the catalogue.
 */
export const ceilingOf = (tier) => tier?.ceiling ?? LOOT_MAX_PRICE;
export const LUCKY_OVERREACH_POWER = 1;
export const DARK_MATTER_TIER_ID = 'loot_legendary';
export { DARK_MATTER_IDS, DARK_MATTER_VALUE, GOD_IDS, GOD_VALUE };

/**
 * The three boxes. `skew` is the exponent described above: 1 would be
 * uniform, higher crowds toward `min`.
 *
 * Expected value at these skews is min + span/(skew+1):
 *   Common     ≈ 1,600 of 2,000    (80%)
 *   Uncommon   ≈ 6,330 of 7,000    (90%)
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
    desc: 'The cheap one. An item worth up to 8,000 — but anything over 3,000 is a genuine stroke of luck.',
  },
  {
    id: 'loot_uncommon', name: 'Uncommon Loot Box', tone: 'uncommon', icon: '🎊',
    // 5,000 / 250 / 1.294 → 7,000 / 3,500 / 1.3. It paid an item that READ AS
    // COMMON half the time — a 250 floor put half its rolls under the 3,500
    // where the UNCOMMON label starts, and a 5,000 box handing over the same
    // thing the 2,000 box does is the report this answers. The floor is now
    // the bottom of its own label. A floor of 3,500 on a 5,000 box would
    // guarantee 70% back and stop being a gamble (see the half-price rule in
    // lootBox.test.js), so the price moved with it; the skew keeps the same
    // ~90% return: 3,500 + 6,500/2.3 ≈ 6,330 of 7,000.
    price: 7000, min: 3500, max: 10000, skew: 1.3,
    desc: 'A step up. An item worth up to 10,000, and never one that reads Common.',
  },
  {
    id: 'loot_rare', name: 'Rare Loot Box', tone: 'rare', icon: '🎁',
    price: 20000, min: 10000, max: 50000, skew: 4,
    desc: 'Never gives anything worth under 10,000, and can reach 50,000.',
  },
  {
    id: 'loot_legendary', name: 'Legendary Loot Box', tone: 'legendary', icon: '🏆',
    price: 50000, min: 25000, max: 1000000, skew: 48,
    desc: 'Nothing under 25,000, and the only box a million-coin item comes out of. Rarely.',
  },
  {
    id: 'loot_mythic', name: 'Mythic Loot Box', tone: 'mythic', icon: '🔮',
    price: 250000, min: 125000, max: 1200000, skew: 9.75,
    desc: 'Twenty-five cosmetics no cheaper box can reach. Nothing under 125,000.',
  },
  {
    id: 'loot_eternal', name: 'Eternal Loot Box', tone: 'eternal', icon: '⚡',
    price: 1500000, min: 750000, max: 3000000, skew: 2.75,
    desc: 'The only place the God Ring and God Banner come from.',
  },
  /**
   * ── THE SOVEREIGN BOX ────────────────────────────────────────────────────
   *
   * The only box that reaches the deep end, and the only reason the deep end
   * is reachable from a box at all. Its pool is exactly the sixteen Sovereign
   * cosmetics: `min` is 5,000,000, which is above everything else in the game,
   * so the rest of the catalogue is priced out from underneath.
   *
   * WHY IT IS NOT THE OTHER BOXES WITH A BIGGER NUMBER. The lucky drop ignores
   * the value roll — that is its whole appeal and it is why a Common box can
   * turn up a Millionaire — so one raised ceiling would have let a 2,000-coin
   * box hand over a billion-coin ring. Same answer the God set and Dark Matter
   * already use: the rare thing comes from ONE box.
   *
   * ── max IS 70,000,000 AND ceiling IS 1,500,000,000, AND THAT GAP IS THE
   *    WHOLE DESIGN ─────────────────────────────────────────────────────────
   *
   * `max` is as far as the ORDINARY roll goes — the cheapest eight of the
   * sixteen. `ceiling` is as far as the LUCKY DROP goes, which is all of them.
   * So the box builds the lower half and very occasionally hands over the top
   * half: about one open in 280 pays something from 120,000,000 up, and
   * frame_infinity at 1,500,000,000 is about one in 40,000.
   *
   * Three shapes were measured over 40,000 seeded opens before this one:
   *
   *   max 1,500,000,000, skew 84   →  92% of opens paid the SAME 5,000,000
   *                                   banner. A power curve on a span 300x
   *                                   its own floor puts everything on the
   *                                   floor, whatever the exponent.
   *   max 120,000,000, skew 5.6    →  87% fresh, but a collector holding the
   *                                   cheap eight got a 120,000,000 item on
   *                                   99.6% of opens through reachUpItems —
   *                                   a reliable 6x, which makes the shop
   *                                   prices on those items meaningless.
   *   max 70,000,000, skew 2.5     →  this one. The value roll averages 94% of
   *                                   the price, in family with
   *                                   every other tier, and a collector who
   *                                   owns the cheap eight falls through to
   *                                   duplicate refunds at ~65% while still
   *                                   buying 1-in-200 tickets on the top half.
   *
   * The second one is the trap worth naming: reachUpItems is capped at
   * `tier.max`, so `max` is not only how far a roll reaches, it is the size of
   * the gift a completist gets on EVERY open once the cheap end is owned.
   *
   * `min` 5,000,000 is banner_obsidian, so an item stands exactly on the floor
   * — a floor with nothing at it puts most of the rolls in a dead zone, which
   * is a mistake this file has shipped before. It is a quarter of the price
   * rather than the half the cheap boxes run at, which keeps it a real gamble.
   *
   * IT CANNOT BE WON. There is no free-box path to it — isValidFreeBoxOpen
   * lists tiers explicitly and this one is not among them — and no challenge
   * or login rung grants one.
   *
   * NOTHING IT PAYS IS SELLABLE. Every item here is above SELL_BACK_MAX_PRICE,
   * so a Sovereign open can never be turned back into coins. That is what
   * makes a box this expensive safe to add while the rules still cannot afford
   * to price the item a box grants.
   */
  {
    id: 'loot_sovereign', name: 'Sovereign Loot Box', tone: 'sovereign', icon: '💎',
    price: 25000000, min: 5000000, max: 70000000, skew: 2.5,
    ceiling: 1500000000,
    desc: 'The deep end, and the only box that reaches it. Nothing under 5,000,000 — and on a rare day it hands over something worth 1,500,000,000.',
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
 *
 * DUPLICATES ARE A LAST RESORT, NOT A COIN FLIP.
 *
 * `owned` is everything the player already holds (inventory AND anything
 * escrowed in a listing — see openLootBox). Items on that list are filtered
 * out before the pick, so a duplicate can only happen when every single thing
 * this roll could reach is already theirs.
 *
 * It used to pick uniformly and hand back a refund whenever it landed on
 * something owned, which made duplicates the COMMON outcome for anybody with
 * a decent collection: own two thirds of a tier's pool and two opens in three
 * paid coins. That was the reported complaint, and it is a bad shape for a
 * mystery box — the reward for playing a lot was a worse box.
 *
 * It costs the house nothing. The pool is still bounded below by the tier's
 * floor and above by the roll, so the value of an open is unchanged; only
 * which item comes out of it moves. And it cannot manufacture a refund above
 * the roll, because the fallback path — the only one that can still produce a
 * duplicate — uses exactly the bands it always did.
 */
/**
 * Everything a box is allowed to hand out at all, before value is considered.
 *
 * No 1-of-1 tags, neither of the two sets that have their own drop paths —
 * and NOTHING THAT READS AS A LOWER RARITY THAN THE BOX. That last rule is
 * new, and it answers two reports at once, both measured over 4,000 opens
 * with nothing owned:
 *
 *   - the Uncommon box paid an item labelled COMMON 50% of the time, because
 *     its floor sat at 250 and the COMMON label runs to 3,500;
 *   - the Eternal box paid an item labelled MYTHIC 20% of the time, because
 *     five Mythic cosmetics are priced between its 750,000 floor and a
 *     million — and the Mythic box paid a LEGENDARY one 1% of the time for
 *     the same reason at its end of the ladder.
 *
 * A box that can pay less than its name promised is a box people stop
 * buying, and the label on the item is what they see. The rank comes from
 * the same ladder the shop prints the label from (RARITY_TIERS, through
 * itemRarity), so the two can never disagree. Reaching UP stays allowed: a
 * Rare box paying a Legendary item is the upside the overlapping ranges are
 * for.
 *
 * Every floor still has an item of the box's own rank standing exactly on
 * it (asserted in lootBoxRank.test.js), so no roll a tier can make lands in
 * an empty pool.
 */
const rankOf = (id) => RARITY_TIERS.findIndex(t => t.id === id);
// Cached per tone: the catalogue is static, and this is asked three times
// per open (pool, reach-up, lucky drop) by tests that open boxes twenty
// thousand times — ranking every item on every call took one of them past
// its timeout.
const eligibleByTone = new Map();
export function boxEligibleItems(tier) {
  const tone = tier?.tone;
  if (eligibleByTone.has(tone)) return eligibleByTone.get(tone);
  const floor = rankOf(tone);
  const list = SHOP_ITEMS.filter(i => i.type !== 'tag'
    && !DARK_MATTER_IDS.includes(i.id)
    && !GOD_IDS.includes(i.id)
    && i.price <= ceilingOf(tier)
    && rankOf(itemRarity(i)?.id) >= floor);
  eligibleByTone.set(tone, list);
  return list;
}

export function lootItemPool(tier, value, owned = []) {
  const eligible = boxEligibleItems(tier);
  const affordable = eligible.filter(i => i.price <= value
    // The tier's own floor. A box may never hand out something worth less
    // than it promised, whatever the band widening does.
    && i.price >= tier.min);
  if (affordable.length) {
    const isNew = (i) => !owned.includes(i.id);
    // A BOX PREFERS SOMETHING YOU DO NOT HAVE — see the note on the function.
    //
    // The band walk runs twice rather than once with a filter inside it,
    // and the order matters: a NEW item from the widest band beats a
    // DUPLICATE from the tightest. Doing it the other way round — asking
    // "anything new in this band?" before widening — would leave somebody who
    // owns the whole 75% band with a duplicate while an unowned item sat in
    // the 40% band untouched, which is precisely the complaint.
    for (const band of ITEM_VALUE_BANDS) {
      const pool = affordable.filter(i => i.price >= value * band && isNew(i));
      if (pool.length) return pool;
    }
    const fresh = affordable.filter(isNew);
    if (fresh.length) return fresh;

    // Everything this roll could reach is already owned. Now — and only now —
    // a duplicate is the honest answer, so fall back to the ordinary bands.
    for (const band of ITEM_VALUE_BANDS) {
      const pool = affordable.filter(i => i.price >= value * band);
      if (pool.length) return pool;
    }
    return affordable;
  }

  // NOTHING FITS, AND A BOX MUST STILL PAY SOMETHING.
  //
  // This was where coins came from. With coins gone the pool has to be
  // non-empty for every roll a tier can produce, so it widens rather than
  // gives up: first drop the tier's floor (an under-floor item beats nothing
  // at all), and if even that is empty — a roll below the cheapest thing in
  // the game — hand over the cheapest thing in the game.
  //
  // The ceiling is the one bound that never moves. An item dearer than the
  // roll could refund more than the roll as a duplicate, which is the whole
  // reason the ceiling exists.
  // Unreachable for any value a real roll produces: rollLootValue never goes
  // below tier.min, and every tier has an item priced exactly AT its floor
  // (asserted in lootBox.test.js). It exists so the function is total, and it
  // keeps the floor rather than undercutting it — a box handing out something
  // worth less than it advertised would break the promise on its own card,
  // which is worse than the empty pool it is standing in for.
  return [];
}

/**
 * When the roll's own range is exhausted, the next thing up that ISN'T owned.
 *
 * WHY A BOX HAS TO BE ABLE TO REACH UP AT ALL
 *
 * The value curves are steep by design — see the skews on LOOT_TIERS — and
 * steep means crowded at the floor. HALF of every Legendary roll lands on
 * exactly 25,000, and nine in ten land under 32,000. So the pool a typical
 * open picks from is not "everything under a million", it is the handful of
 * items priced at the floor. Own those few and essentially every Legendary
 * box is a duplicate forever, however much of the catalogue is still missing
 * above them. Preferring unowned items inside the pool cannot help when the
 * pool has one entry in it. That is the bug players were reporting, and it is
 * a property of the curve rather than of the pick.
 *
 * So when nothing in range is new, the box reaches for the CHEAPEST unowned
 * thing it can still legitimately give — ties included, so the pick stays a
 * pick — bounded by the tier's own advertised ceiling. Nothing here exceeds
 * what is printed on the card: a Legendary box says it can reach a million,
 * and this never goes past that.
 *
 * THE TRADE, STATED PLAINLY. This does pay a collector more than they rolled.
 * That is the cost of the promise, and it is bounded three ways: it only
 * happens once the whole rolled range is already owned, it takes the smallest
 * step that finds something new rather than jumping to the ceiling, and it
 * hands over an ITEM — never coins, so there is no refund to exploit and the
 * duplicate money-printer guard is untouched.
 */
export function reachUpItems(tier, value, owned = []) {
  const pool = boxEligibleItems(tier).filter(i => i.price > value
    && i.price <= tier.max
    && !owned.includes(i.id));
  if (!pool.length) return [];
  const cheapest = Math.min(...pool.map(i => i.price));
  return pool.filter(i => i.price === cheapest);
}

/**
 * Every distinct item a tier can ever hand out — its whole collection.
 *
 * This is a smaller number than people assume, and it is the hard limit on
 * "duplicates are rare": a Rare box's range holds 25 items, so somebody who
 * owns all 25 gets a duplicate every single time and no amount of cleverness
 * in the pick can change that. It is not a bug, it is the box being finished.
 * Exported so the shop can SAY so — see lootTierProgress — because the real
 * harm in that state is paying for a box that cannot surprise you.
 */
export function reachableLootItems(tier) {
  return boxEligibleItems(tier).filter(i => i.price >= tier.min
    && i.price <= tier.max);
}

/** How much of one tier's collection a player holds. `complete` is the state
 *  in which every open is necessarily a duplicate. */
export function lootTierProgress(tier, owned = []) {
  const all = reachableLootItems(tier);
  const held = all.filter(i => owned.includes(i.id)).length;
  return { held, total: all.length, complete: all.length > 0 && held >= all.length };
}

/**
 * What a duplicate pays back: the item's price, but never more than the box
 * cost.
 *
 * ── WHY THE CAP EXISTS, AND WHAT IT COST ────────────────────────────────────
 *
 * A duplicate is the ONLY outcome that pays coins, and it is also the only one
 * that names nothing in the write: the inventory does not change, so the
 * Firestore rule has no id to price. Pricing it would need the 199-entry
 * shopItemPrices() map, which has already pushed the loot path past
 * Firestore's 1000-expression ceiling once and broke every item grant in the
 * game. There is no check available on that write. There is only a bound.
 *
 * With the refund uncapped the honest bound was "no more than the dearest
 * reward any box can pay" — 3,000,000 — and that is not a bound on a REFUND at
 * all, it is a licence. A crafted write that advanced `lootOpens` by one, set
 * `lootLastOpenAt` to the server clock, granted nothing and added 3,000,000
 * coins satisfied it, once every three seconds, out of a browser console.
 *
 * Capping the refund at the price makes "a paid open never pays out more than
 * it cost" true of the GAME, which lets the rule say `dCoins <= 0` and be
 * right. The cost is real and worth stating: on a tier you have completed —
 * the only state that still produces a duplicate at all, since reachUpItems
 * hands over a missing item otherwise — a lucky duplicate used to be able to
 * come back worth more than the box. It no longer can. In exchange a loot box
 * is no longer a coin faucet of any size.
 *
 * A free box is unaffected in shape: it costs a counter rather than coins, so
 * the same capped figure is a straight payout, bounded by this and by the
 * counter that only a challenge claim can raise.
 */
export const duplicateRefund = (tier, item) => Math.min(item.price, tier.price);

/** The cheapest thing a box may ever hand out, for the last-resort path in
 *  rollLootBox. Ties included, so the pick stays a pick. */
export function cheapestLootItems() {
  const eligible = SHOP_ITEMS.filter(i => i.type !== 'tag'
    && !DARK_MATTER_IDS.includes(i.id)
    && !GOD_IDS.includes(i.id));
  const low = Math.min(...eligible.map(i => i.price));
  return eligible.filter(i => i.price === low);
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
  // Same rank rule as the ordinary pool: a lucky drop is a better item, never
  // one that reads below the box.
  const pool = boxEligibleItems(tier).filter(i => i.price >= tier.min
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
export function rollsGod(tier, inventory = [], rand = Math.random) {
  if (tier?.id !== GOD_TIER_ID) return false;
  if (GOD_IDS.some(id => inventory.includes(id))) return false;
  return rand() < GOD_CHANCE;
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
 *   'item'       — a new item, no coins
 *   'lucky'       — a new item from ANY price, ignoring the roll entirely.
 *                  Never one already owned, so it can never become a refund.
 *   'duplicate'  — an item they already had, refunded at the item's price
 *   'darkMatter' — the two-piece set, granted together. Never a duplicate:
 *                  it can't drop for anyone who already owns it.
 *
 * `rand` is injectable so tests can pin an outcome.
 */
export function rollLootBox(tier, inventory = [], rand = Math.random, { free = false } = {}) {
  // ── A FREE BOX CANNOT PAY A TWO-PIECE SET, AND THE RULES ARE WHY ──────────
  //
  // Both sets grant TWO items in one write and move no coins. Every rule that
  // would accept such a write demands a purchase:
  //
  //   · isValidFreeBoxOpen goes through isValidLootBoxShape, which allows the
  //     inventory to grow by AT MOST ONE.
  //   · isValidDarkMatterDrop and isValidGodDrop each pin the coin move to a
  //     box's exact price — 50,000 and 1,500,000 — so they only ever describe
  //     a PAID open.
  //
  // A Hard challenge pays loot_legendary, and loot_legendary is the tier Dark
  // Matter drops from. So one free box in five hundred rolled a jackpot that
  // no rule would accept: the player finished a challenge, won the best thing
  // in the game, and got "could not open it just now" instead. Nothing was
  // granted and the box was spent.
  //
  // TWO WAYS TO FIX THAT, AND THIS IS THE CHEAP ONE. The other is a new rules
  // branch bounding a free two-item grant — but users/{uid} sits at Firestore's
  // 1000-expression cap, where adding a clause has broken unrelated ones
  // before, and this buys the same correctness for one condition and no
  // deploy risk.
  //
  // The design consequence is deliberate and worth stating: the two-piece sets
  // are now something you BUY a box for. A challenge box can still pay any
  // single item in the catalogue, including the dearest ones, through the
  // ordinary roll and the lucky drop.
  //
  // `rollsGod` is guarded too even though loot_eternal is not a challenge
  // reward today. The cost is one condition, and the failure it prevents is
  // silent — a free Eternal box added later would hit exactly this, and the
  // person adding it has no reason to look here.
  //
  // The rarest thing first, so that on the vanishing chance both roll on the
  // same box the better one wins — see GOD_CHANCE.
  if (!free && rollsGod(tier, inventory, rand)) {
    return { kind: 'god', item: null, items: GOD_ITEMS, coins: 0, value: GOD_VALUE };
  }
  // Then Dark Matter, which also replaces everything — see DARK_MATTER_CHANCE.
  if (!free && rollsDarkMatter(tier, inventory, rand)) {
    return { kind: 'darkMatter', item: null, items: DARK_MATTER_ITEMS, coins: 0, value: DARK_MATTER_VALUE };
  }
  // Then the lucky drop, which also replaces the ordinary roll — see
  // LUCKY_DROP_CHANCE. Always a new item, so never a refund.
  const lucky = rollLuckyDrop(tier, inventory, rand);
  if (lucky) return { kind: 'lucky', item: lucky, coins: 0, value: lucky.price };

  const value = rollLootValue(tier, rand);
  // A box always pays an item now — there is no coins branch to fall through
  // to — so an empty pool has to resolve to something rather than to nothing.
  //
  // No shipped tier can reach here: every one is floored at an item that
  // actually exists (asserted in lootBox.test.js), and rollLootValue never
  // goes below that floor. It is the safety net for a tier added later with a
  // floor nothing stands on, which would otherwise hand back `undefined` and
  // take the money.
  const pool = lootItemPool(tier, value, inventory);
  const usable = pool.length ? pool : cheapestLootItems();
  const pick = (list) => list[Math.min(Math.floor(rand() * list.length), list.length - 1)];
  const item = pick(usable);
  if (inventory.includes(item.id)) {
    // Everything the roll could reach is already theirs. Reach up for the
    // next thing they're missing before settling for a refund — see
    // reachUpItems for why this is the difference between "duplicates are
    // rare" and "duplicates are what a Legendary box pays".
    const up = reachUpItems(tier, value, inventory);
    if (up.length) {
      const better = pick(up);
      // The reported value is the item's own price, so the invariant every
      // other path relies on — an item is never dearer than the value it came
      // from — still reads true of this one.
      return { kind: 'item', item: better, coins: 0, value: better.price };
    }
    return { kind: 'duplicate', item, coins: duplicateRefund(tier, item), value };
  }
  return { kind: 'item', item, coins: 0, value };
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

  // AN ITEM YOU HAVE LISTED IS AN ITEM YOU OWN.
  //
  // Listing removes it from `inventory`, so rolling against the inventory
  // alone made an escrowed item look brand new. The box "gave" it back, the
  // arrayUnion wrote an id that was already coming, and when the listing was
  // taken down the two collapsed into the one copy that was always there.
  // From the player's side: they opened a box, saw an item they didn't have,
  // cancelled their listing, and finished with one of it instead of two.
  //
  // Rolling against escrow as well fixes it at the source. The box now either
  // picks something else or pays the duplicate refund — which is the honest
  // outcome, because a duplicate is exactly what it was.
  const owned = await ownedIncludingListed(uid, inventory);
  // `free` is passed through because it changes what may be rolled, not just
  // what is charged — see the note at the top of rollLootBox.
  const result = rollLootBox(tier, owned, Math.random, { free });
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
  if (result.kind === 'god') update.inventory = arrayUnion(...GOD_IDS);
  if (free) update[`freeBoxes.${tier.id}`] = increment(-1);
  await updateDoc(userRef, update);
  // In COIN terms a box is a wager: the price is staked and only a duplicate
  // refund comes back. The item is not coins, which is exactly why this reads
  // as a heavy sink on the tracker and should — it is where the economy's
  // money actually goes.
  logCoins({
    uid,
    source: 'lootBox',
    amount: result.coins - (free ? 0 : tier.price),
    stake: free ? 0 : tier.price,
    detail: free
      ? `Free ${tier.name}`
      : result.kind === 'duplicate' ? `Duplicate — ${result.item.name} sold back`
      : result.item ? result.item.name : tier.name,
  });
  return result;
}
