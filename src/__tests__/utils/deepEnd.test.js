/**
 * deepEnd.test.js — the sixteen cosmetics above five million coins, and the
 * two bounds they could not ship without.
 *
 * ── WHAT WAS ASKED FOR ──────────────────────────────────────────────────────
 *
 * "Add way more banners, profile rings, etc. that could cost lots and lots."
 *
 * ── WHY A SHOP NEEDED A DEEP END ────────────────────────────────────────────
 *
 * The dearest thing in the catalogue was 3,000,000. That was a real sum when a
 * maxed turtle quest paid 1,125,000; it is a rounding error next to a prestige
 * ladder that runs to 10,000 and an easter egg that pays twenty-five billion.
 * A shop that cannot absorb what the games produce stops being a sink.
 *
 * ── AND WHY A BIGGER NUMBER IS NOT JUST A BIGGER NUMBER ─────────────────────
 *
 * Two paths were safe only because the catalogue topped out at about one box
 * price, and both stop being safe at a thousand times that:
 *
 *   1. A LOOT BOX DOES NOT PRICE WHAT IT HANDS OVER. `isValidLootBoxOpen`
 *      checks that one new id was appended, that it is not half the God set,
 *      and that a box price was paid. It cannot check the price — that means
 *      reading a 199-entry map inside the users rules, which has taken that
 *      path past Firestore's 1000-expression ceiling before and broke every
 *      item grant in the game. So a forged open grants ANY id for 2,000 coins
 *      every three seconds, and a sell-back turns the item into coins. Half of
 *      a million is survivable. Half of 1,500,000,000 is a faucet 1,500 times
 *      the size, opened by a change that was only meant to sell cosmetics.
 *   2. THE LUCKY DROP IGNORES THE VALUE ROLL. That is its whole appeal and it
 *      is why a Common box can turn up a Millionaire. `luckyWeight` makes a
 *      dear item unlikely, not impossible — (8000/1500000000) is not zero.
 *
 * The answers are both CEILINGS rather than lists of excluded ids, because a
 * list is a thing somebody must remember to add to and the next deep-end item
 * would be exploitable the day it shipped. Those ceilings are what this file
 * is mostly about.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(), getDoc: vi.fn(), updateDoc: vi.fn(), increment: vi.fn(),
  arrayUnion: vi.fn(), arrayRemove: vi.fn(), serverTimestamp: vi.fn(),
  writeBatch: vi.fn(), collection: vi.fn(), onSnapshot: vi.fn(), setDoc: vi.fn(),
  deleteDoc: vi.fn(), runTransaction: vi.fn(), query: vi.fn(), where: vi.fn(),
  getDocs: vi.fn(), orderBy: vi.fn(), limit: vi.fn(),
}));

const {
  SHOP_ITEMS, RARITY_TIERS, PRICE_BANDS, itemRarity,
  SELL_BACK_MAX_PRICE, canSellBack, sellBackPrice,
} = await import('../../utils/economy/shop');
const {
  LOOT_TIERS, LOOT_MAX_PRICE, ceilingOf, boxEligibleItems, lootItemPool,
  rollLuckyDrop, rollLootBox,
} = await import('../../utils/economy/lootBox');

/**
 * The same small seeded PRNG lootBox.test.js uses.
 *
 * Every lucky-drop case here needs it rather than a constant: rollLuckyDrop
 * opens with a 1-in-200 gate and then reuses the next draw as the
 * weighted-pick ticket, so a fixed value either never gets past the gate or
 * gets past it and then always picks the first entry of the pool. That is how
 * the first version of these cases came to be unfailable.
 */
const seeded = (seed) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const { MARKET_MAX_PRICE } = await import('../../utils/economy/marketplace');

const rules = fs.readFileSync('firestore.rules', 'utf8');
const css = fs.readFileSync('src/components/cosmetics.css', 'utf8');
const shopCss = fs.readFileSync('src/pages/ShopPage.css', 'utf8');

/**
 * The deep end, found BY PRICE and not by its rarity tag.
 *
 * Two reasons, and the second one came out of a sabotage. A list of sixteen
 * ids typed out here would keep passing after somebody added a seventeenth and
 * forgot to add it twice. And filtering on `rarity === 'sovereign'` — which is
 * what this did first — makes every case below silently conditional on the
 * tag: deleting `rarity: 'sovereign'` from an item removed it from this list
 * rather than failing the case that checks its rarity, so the rung assertion
 * was testing a set defined by the thing it was asserting.
 *
 * "Dearer than any box can pay" is the real definition anyway: it is the line
 * the two bounds are drawn at, it needs no maintenance, and it is true of the
 * next item added up there without anybody doing anything.
 *
 * ── WHICH MAKES THE COUNT BELOW THE KEYSTONE OF THE FILE ──────────────────
 *
 * Say it plainly, because the cases read as if each stands alone and they do
 * not: if `DEEP` comes back empty, ten of the per-item cases pass VACUOUSLY —
 * a `for` loop over nothing asserts nothing. Reverting the whole feature
 * leaves eleven of them green. `expect(DEEP.length).toBe(16)` is what stops
 * that, and the same goes for raising LOOT_MAX_PRICE, which would quietly
 * shrink this list and take the newly-box-payable items out of the very case
 * that checks they are not box-payable. The count and the explicit
 * `LOOT_MAX_PRICE` pin two cases down are load-bearing, not bookkeeping.
 */
const DEEP = SHOP_ITEMS.filter(i => i.price > LOOT_MAX_PRICE && !i.lootOnly);

describe('the deep end exists and is actually deep', () => {
  it('IS SIXTEEN COSMETICS FROM FIVE MILLION TO ONE AND A HALF BILLION', () => {
    expect(DEEP.length).toBe(16);
    const prices = DEEP.map(i => i.price).sort((a, b) => a - b);
    expect(prices[0]).toBe(5000000);
    expect(prices[prices.length - 1]).toBe(1500000000);
    // Eight of each, so neither slot is the only one worth saving for.
    expect(DEEP.filter(i => i.type === 'profileBanner').length).toBe(8);
    expect(DEEP.filter(i => i.type === 'profileFrame').length).toBe(8);
  });

  it('is cosmetic and nothing else — no edge, no multiplier', () => {
    // A thing you can only get by having a billion coins must not also make
    // the next billion easier, or the shop becomes the game.
    for (const item of DEEP) {
      expect(['profileBanner', 'profileFrame'], `${item.id} is a ${item.type}`)
        .toContain(item.type);
    }
  });

  it('prices every one EVENLY, because the resell rule halves them', () => {
    // Belongs to the whole catalogue (shopPricesEven covers that) but these
    // are the numbers somebody typed by hand today.
    for (const item of DEEP) {
      expect(item.price % 2, `${item.id} at ${item.price} is odd`).toBe(0);
    }
  });

  it('and climbs — sixteen items at the same price is one item', () => {
    const prices = new Set(DEEP.map(i => i.price));
    expect(prices.size, 'the deep end repeats prices').toBe(16);
  });
});

describe('the first bound: ONE box pays them, and only one', () => {
  /**
   * ── THIS DESCRIBE USED TO READ "no box ever pays one" ─────────────────────
   *
   * It was a flat exclusion when the deep end shipped, because the only bound
   * available was a single global ceiling and raising it for one box raised it
   * for all of them — the lucky drop ignores the value roll, so a 2,000-coin
   * Common box would have been able to hand over a billion-coin ring.
   *
   * "Make it so that people can get these from boxes." So the ceiling moved
   * ONTO THE TIER (`ceilingOf`), and the Sovereign box names its own. Every
   * other tier keeps LOOT_MAX_PRICE, which is exactly the dearest item they
   * could already pay, so nothing about the six older boxes changed.
   *
   * The thing being guarded is the same and the cases below say it the other
   * way round: the deep end comes from the Sovereign box and from nowhere
   * else, the way the God set comes from the Eternal box and Dark Matter from
   * the Legendary one.
   */
  const SOVEREIGN = LOOT_TIERS.find(t => t.id === 'loot_sovereign');
  const OTHERS = LOOT_TIERS.filter(t => t !== SOVEREIGN);

  it('EXCLUDES THEM FROM EVERY OTHER BOX, AT EVERY TIER', () => {
    /**
     * Sabotage: give any other tier a `ceiling` of 1500000000, or delete
     * `i.price <= ceilingOf(tier)` from boxEligibleItems, and this names every
     * tier that could then hand over a billion-coin ring.
     */
    expect(OTHERS.length, 'there is no box to exclude them from').toBe(6);
    for (const tier of OTHERS) {
      const eligible = boxEligibleItems(tier).map(i => i.id);
      for (const item of DEEP) {
        expect(eligible, `${item.id} is eligible from ${tier.id}`)
          .not.toContain(item.id);
      }
    }
  });

  it('AND THE SOVEREIGN BOX PAYS NOTHING ELSE', () => {
    /**
     * The other direction, and it is not decoration: the box's floor is
     * 5,000,000, which is above every non-deep-end item in the game, so
     * everything it hands over should be one of the sixteen. If something
     * cheap leaked in, a 25,000,000 box would be paying out 250-coin card
     * backs.
     *
     * DRIVEN RATHER THAN READ OFF boxEligibleItems, which is what this asked
     * first and was wrong: that function applies the tier's CEILING but not
     * its FLOOR — the floor lives in lootItemPool and rollLuckyDrop
     * separately — so it listed forty-one Eternal cosmetics the box can never
     * actually pay. Opening the box exercises all three paths that choose an
     * item (the ordinary roll, the lucky drop and reachUpItems) instead of
     * re-implementing the filter and then agreeing with itself.
     *
     * The God set is the near miss worth naming: both pieces are 5,000,000,
     * exactly this box's floor, and only the id exclusion in boxEligibleItems
     * keeps them out. lootBox.test.js holds that one.
     */
    const deepIds = new Set(DEEP.map(i => i.id));
    const cheapEight = DEEP.filter(i => i.price <= SOVEREIGN.max).map(i => i.id);
    for (const [label, inv] of [['a fresh player', []], ['a collector', cheapEight]]) {
      const rand = seeded(2026);
      const kinds = new Set();
      for (let i = 0; i < 20000; i++) {
        const r = rollLootBox(SOVEREIGN, inv, rand);
        kinds.add(r.kind);
        for (const item of r.items || (r.item ? [r.item] : [])) {
          expect(deepIds.has(item.id),
            `${label}: a Sovereign box paid ${item.id} at ${item.price}`)
            .toBe(true);
        }
      }
      expect(kinds.has('item') || kinds.has('duplicate'),
        `${label}: the box never paid anything, so this asked nothing`).toBe(true);
    }
  });

  it('and the lucky drop reaches ALL of them, which the ordinary roll cannot', () => {
    /**
     * `max` is 70,000,000 and `ceiling` is 1,500,000,000, and the gap between
     * them is the design: the ordinary roll builds the cheapest eight, and the
     * lucky drop — one open in two hundred — is the only way the top eight
     * ever arrive. Without that gap the top half would be unobtainable from a
     * box at all, which is the thing that was asked for.
     *
     * Seeded, not a constant `rand`: rollLuckyDrop opens with a 1-in-200 gate,
     * so a fixed value either fails it every time or passes it every time and
     * then gets reused as the weighted-pick ticket. That mistake made the
     * old version of this case unfailable — see the next one.
     */
    const rand = seeded(99);
    const drawn = new Set();
    for (let i = 0; i < 300000; i++) {
      const item = rollLuckyDrop(SOVEREIGN, [], rand);
      if (item) drawn.add(item.id);
    }
    expect(drawn.size, 'the Sovereign lucky drop barely drew anything')
      .toBeGreaterThan(10);
    const dearest = DEEP.reduce((a, b) => (a.price > b.price ? a : b));
    expect([...drawn], `${dearest.id} at ${dearest.price.toLocaleString()} is `
      + 'above the ordinary roll AND out of reach of the lucky drop, so it '
      + 'cannot come out of a box at all')
      .toContain(dearest.id);
    // And everything it draws is still inside the tier's own ceiling.
    for (const id of drawn) {
      const item = DEEP.find(i => i.id === id);
      expect(item, `${id} is not a deep-end item`).toBeTruthy();
      expect(item.price).toBeLessThanOrEqual(ceilingOf(SOVEREIGN));
    }
  });

  it('AND NO OTHER BOX\'S LUCKY DROP CAN, which is the path that could', () => {
    /**
     * The ordinary pool is bounded by the value roll, so it was never the
     * danger: 1,500,000,000 is above every other tier's `max`. The lucky drop
     * has no value roll at all, and `weightedPick` walks a cumulative total —
     * so an item with a tiny weight is reached by a `rand()` near the top of
     * the range, not never.
     *
     * ── THE FIRST VERSION OF THIS CASE NEVER RAN THE CODE ─────────────────
     *
     * It passed a CONSTANT `rand`, and `rollLuckyDrop` opens with
     * `if (rand() >= LUCKY_DROP_CHANCE) return null` — one in two hundred. Of
     * the fixed values it tried, only two got past that line at all.
     *
     * The 4,000-step walk was worse, and worse in an interesting way: twenty
     * iterations passed the gate (i = 0..19) and the SAME tiny value was then
     * reused as the weighted-pick ticket, so all twenty returned the FIRST
     * entry of the pool. Six distinct items across all six tiers, none of them
     * dear — the only end of the pool that matters was never visited. Deleting
     * the bound it names left it green while an Eternal box lucky-dropped the
     * deep end on 7% of its drops, up to 600,000,000 coins.
     */
    const deepIds = DEEP.map(i => i.id);
    for (const tier of OTHERS) {
      const rand = seeded(1234 + tier.price);
      const drawn = [];
      for (let i = 0; i < 40000; i++) {
        const item = rollLuckyDrop(tier, [], rand);
        if (item) drawn.push(item);
      }
      // THE GUARD THAT MAKES THE ASSERTION MEAN ANYTHING. 40,000 opens at
      // 1-in-200 is about 200 drops; if a future change to the gate drops that
      // to a handful, this says so rather than passing on an empty list.
      expect(drawn.length, `${tier.id} produced almost no lucky drops, so the `
        + 'check below is asking nothing').toBeGreaterThan(100);
      expect(new Set(drawn.map(i => i.id)).size,
        `${tier.id} returned the same item every time — the ticket is not `
        + 'independent of the gate, which is how this case used to be vacuous')
        .toBeGreaterThan(5);
      for (const item of drawn) {
        expect(deepIds, `${tier.id} lucky-dropped ${item.id} at ${item.price}`)
          .not.toContain(item.id);
        expect(item.price, `${tier.id} lucky-dropped ${item.id}, over its ceiling`)
          .toBeLessThanOrEqual(ceilingOf(tier));
      }
    }
  });

  it('nor an ordinary roll, at any value another tier can produce', () => {
    const deepIds = DEEP.map(i => i.id);
    for (const tier of OTHERS) {
      for (const value of [tier.min, tier.max, 5000000, 1500000000]) {
        for (const item of lootItemPool(tier, value)) {
          expect(deepIds, `${item.id} from ${tier.id} at ${value}`)
            .not.toContain(item.id);
        }
      }
    }
  });

  it('and the OTHER tiers\' ceiling is where the old top of the catalogue was', () => {
    /**
     * LOOT_MAX_PRICE is not a round number picked to be safe — it is exactly
     * the dearest item the six older boxes could already pay, so no shipped
     * roll changed when the deep end arrived or when the Sovereign box did.
     * A bound that quietly narrowed those boxes would make every tier worse
     * and nothing would say so.
     */
    expect(LOOT_MAX_PRICE).toBe(3000000);
    for (const tier of OTHERS) {
      expect(ceilingOf(tier), `${tier.id} no longer uses the default ceiling`)
        .toBe(LOOT_MAX_PRICE);
    }
    const payable = SHOP_ITEMS.filter(i => i.price <= LOOT_MAX_PRICE);
    expect(Math.max(...payable.map(i => i.price)),
      'the default ceiling now sits above the dearest item the old boxes can '
      + 'pay, so it has stopped being the top of that catalogue')
      .toBe(LOOT_MAX_PRICE);
    // The Eternal box's ordinary reward is unchanged: an item stands exactly
    // on its own ceiling.
    const eternal = LOOT_TIERS.find(t => t.id === 'loot_eternal');
    expect(boxEligibleItems(eternal).some(i => i.price === LOOT_MAX_PRICE),
      'the Eternal box lost the dearest item it used to be able to pay')
      .toBe(true);
  });

  it('and the Sovereign box CANNOT BE WON, only bought', () => {
    /**
     * isValidFreeBoxOpen lists the tiers a free box may be spent on, and a
     * tier missing from that list is a box nobody can open — `spent` counts
     * zero and the write is refused. loot_sovereign is deliberately absent:
     * a duplicate refunds up to 25,000,000, a hundred times the largest
     * ceiling in that clause, and a box that can pay a 1,500,000,000 cosmetic
     * should not arrive from a daily challenge.
     *
     * Both halves, because either one alone is a silent trap: if the client
     * ever grants one, the player gets a box they cannot open.
     */
    const fn = rules.slice(rules.indexOf('function isValidFreeBoxOpen'));
    const body = fn.slice(0, fn.indexOf('\n    }'));
    expect(body, 'a free Sovereign box is now openable — it needs its own '
      + 'ceiling in that clause, not just a mention').not.toContain('loot_sovereign');
    const granters = ['src/utils/daily/challengeProgress.js',
      'src/utils/economy/loginBoxStore.js'];
    for (const f of granters) {
      expect(fs.readFileSync(f, 'utf8'),
        `${f} grants a free Sovereign box that no rule will let anybody open`)
        .not.toContain('loot_sovereign');
    }
  });
});

describe('the second bound: they cannot be sold back', () => {
  it('REFUSES THE SALE IN THE RULE, which is the only place it counts', () => {
    /**
     * The client's refusal is a courtesy; this is the control. Read out of the
     * ruleset text rather than trusted from the constant, because the constant
     * agreeing with itself proves nothing.
     *
     * ── IT WAS THE COMMENT AGREEING WITH ITSELF ───────────────────────────
     *
     * This case shipped reading the function body WITHOUT STRIPPING COMMENTS,
     * and the comment immediately above the clause quoted it: "THE DEEP END IS
     * FINAL SALE: `prices[sold] <= 1000000` below". So the regex found the
     * quotation. Deleting the clause passed. RAISING it to a billion passed.
     * Lowering it to 500,000 passed. The only unit-level check on the only
     * control the feature has could not fail in any direction — the repo's
     * "satisfied by the row below it" pattern, applied to a comment.
     *
     * Two halves to the fix: the comment in the rules no longer repeats the
     * number, and this strips comments before it looks. Either alone would
     * work and both are cheap; the pointer comment is the one a future edit is
     * likely to undo, so the stripping is the one that has to be here.
     *
     * Sabotage: delete the clause from isValidShopResell and this fails. Raise
     * or lower the literal and it fails. All three now verified.
     */
    const fn = rules.slice(rules.indexOf('function isValidShopResell'));
    const body = fn.slice(0, fn.indexOf('\n    }'))
      // Comments out, so what is read is what the database evaluates.
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    expect(body, 'the clause is being read out of a comment again')
      .not.toMatch(/\/\//);
    const m = body.match(/prices\[sold\]\s*<=\s*(\d+)/);
    expect(m, 'isValidShopResell has no ceiling on what it will refund')
      .toBeTruthy();
    expect(Number(m[1]), 'the rule and SELL_BACK_MAX_PRICE disagree, so the '
      + 'button and the write promise different things')
      .toBe(SELL_BACK_MAX_PRICE);
  });

  it('AND THE CEILING IS EXACTLY THE DEAREST SELLABLE ITEM', () => {
    /**
     * This is what makes the bound honest rather than a feature removal: at
     * 1,000,000 it is the Millionaire pair's own price, so NOTHING a player
     * can sell today is affected. A lower number would silently take sell-back
     * away from items that have it, and nothing else in the repo would notice.
     */
    expect(SELL_BACK_MAX_PRICE).toBe(1000000);
    const sellable = SHOP_ITEMS.filter(i => canSellBack(i));
    expect(Math.max(...sellable.map(i => i.price)),
      'the ceiling no longer sits on a real item').toBe(SELL_BACK_MAX_PRICE);
    expect(sellable.length, 'almost nothing is sellable any more')
      .toBeGreaterThan(100);
  });

  it('says no for every deep-end item and yes for everything below', () => {
    for (const item of DEEP) {
      expect(canSellBack(item), `${item.id} can be sold back`).toBe(false);
    }
    // The boundary itself, from both sides, which is where an off-by-one in
    // `<=` would live.
    expect(canSellBack({ id: 'x', price: SELL_BACK_MAX_PRICE })).toBe(true);
    expect(canSellBack({ id: 'x', price: SELL_BACK_MAX_PRICE + 1 })).toBe(false);
  });

  it('AND THE MARKETPLACE IS CAPPED AT THE SAME NUMBER, not by luck', () => {
    /**
     * The other way an inventory id turns into coins: list it on the player
     * marketplace and have somebody buy it. `MARKET_MAX_PRICE` happens to be
     * 1,000,000 too, so a deep-end item cannot be laundered through there for
     * more than the final-sale ceiling allows — but "happens to be" is not a
     * guarantee, and nothing tied the two numbers together.
     *
     * Raising one without the other re-opens the hole from a different door:
     * list `frame_infinity`, have a second account you control buy it, and the
     * ceiling in isValidShopResell never comes into it.
     *
     * This does NOT claim the marketplace is a faucet today — it is not; a
     * sale moves coins between two accounts and mints nothing. It claims that
     * the two ceilings must move together, which is the part a future edit
     * would get wrong.
     */
    expect(MARKET_MAX_PRICE, 'the marketplace will now carry an item for more '
      + 'than the shop will refund, so the two bounds have come apart')
      .toBeLessThanOrEqual(SELL_BACK_MAX_PRICE);
  });

  it('and the refund it is bounding would have been three quarters of a billion', () => {
    // The size of the hole, written down. If this number ever shrinks because
    // somebody capped the prices instead, the bound can be revisited.
    const worst = DEEP.reduce((a, b) => (a.price > b.price ? a : b));
    expect(sellBackPrice(worst)).toBe(750000000);
  });

  it('OFFERS NO SELL BUTTON FOR ONE, rather than a button the rule refuses', () => {
    /**
     * A PERMISSION_DENIED on the most expensive thing somebody owns reads as
     * the app being broken, and the reason is not something a player could
     * guess. Checked in the page source because it is a conditional branch in
     * a 900-line component — rendering the whole shop to find out costs a
     * Firestore mock of every listener on the page, and the branch is one
     * expression.
     *
     * ── AND IT HAS TO CHECK WHICH WAY ROUND THE BRANCH IS ────────────────
     *
     * The first version asserted that the condition string and the class name
     * were both somewhere in the file. SWAPPING THE TWO BRANCHES passed it —
     * which is the one breakage a conditional has, and it ships a shop where
     * every ordinary cosmetic says "Final sale" and the 1,500,000,000 ring
     * offers a Sell button the rule refuses. There is no render test for
     * ShopPage anywhere in the repo, so nothing else was covering it.
     *
     * So the two branches are located and ORDERED: the button must be in the
     * consequent (the can-sell side) and the label in the alternative.
     */
    const page = fs.readFileSync('src/pages/ShopPage.jsx', 'utf8');
    const at = page.indexOf("item.type === 'tag' || canSellBack(item) ? (");
    expect(at, 'the Sell button is offered unconditionally again')
      .toBeGreaterThan(-1);
    // The ternary itself, not the whole file: ~700 characters covers both
    // branches and nothing after them.
    const ternary = page.slice(at, at + 700);
    const btn = ternary.indexOf('shop-sell-btn');
    const label = ternary.indexOf('shop-final-sale');
    const alt = ternary.indexOf(') : (');
    expect(btn, 'no Sell button in the ternary at all').toBeGreaterThan(-1);
    expect(label, 'no final-sale label in the ternary at all').toBeGreaterThan(-1);
    expect(alt, 'the ternary has no second branch').toBeGreaterThan(-1);
    expect(btn, 'THE BRANCHES ARE THE WRONG WAY ROUND — the deep end is being '
      + 'offered a Sell button and everything else is marked final sale')
      .toBeLessThan(alt);
    expect(label, 'the final-sale label is in the can-sell branch')
      .toBeGreaterThan(alt);
    expect(shopCss, 'the final-sale label has no style, so it renders bare')
      .toMatch(/\.shop-final-sale\s*\{/);
  });

  it('and the client refuses it too, with words rather than a denial', () => {
    const src = fs.readFileSync('src/utils/economy/shop.js', 'utf8');
    const fn = src.slice(src.indexOf('export async function sellItemBack'));
    expect(fn.slice(0, 800), 'sellItemBack would send a write the rule refuses')
      .toMatch(/if \(!canSellBack\(item\)\)/);
  });
});

describe('what rung they sit on', () => {
  it('IS SOVEREIGN — a rung of its own, and NOT God', () => {
    /**
     * The bug that caught all of this. The price fallback used to run off the
     * end of the ladder into `god`, so every one of these read as the rarest
     * thing in the game the moment it was priced above 4,000,000.
     *
     * Sabotage: drop `rarity: 'sovereign'` from one item and it falls back to
     * its price band — which is now capped at Mythic, so it reads MYTHIC and
     * this fails on the id rather than on anything vague.
     */
    for (const item of DEEP) {
      expect(itemRarity(item).id, `${item.id}`).toBe('sovereign');
    }
    const tier = RARITY_TIERS.find(t => t.id === 'sovereign');
    expect(tier.setOnly, 'Sovereign has a price band, so the fallback can land '
      + 'on it and an ordinary dear cosmetic would read as the deep end')
      .toBe(true);
    expect(PRICE_BANDS.map(t => t.id), 'Sovereign is reachable from price alone')
      .not.toContain('sovereign');
  });

  it('AND AN ITEM WITH NO RARITY AT ALL READS MYTHIC, NEVER GOD', () => {
    /**
     * ── THE CASE A SABOTAGE SAID WAS MISSING ──────────────────────────────
     *
     * Reverting `itemRarity` to walk the whole ladder instead of PRICE_BANDS
     * broke nothing, and it took a sabotage to find that out: every deep-end
     * item carries `rarity: 'sovereign'`, so the fallback never runs for one,
     * and nothing else in the catalogue is dear enough to notice. Worth being
     * exact about what the cap is made of — it is not the `PRICE_BANDS` filter
     * on its own, it is that the set-only rungs CARRY NO BAND, and Mythic's is
     * open at the top. The filter is what stops a band coming back by hand.
     *
     * And the cap is not there for today's catalogue. It is there for the
     * SEVENTEENTH item, added dear and untagged by somebody who read none of
     * this. In the configuration this replaced, that item read as GOD: `god`
     * held `under: Infinity` because something had to, and the comment
     * claiming Mythic was the top of what price could reach was untrue.
     *
     * Sabotage, and it has to be the whole old shape rather than one line of
     * it: give Mythic a finite band again and open `god`'s, and this fails
     * alongside rarity.test.js's band-order case. Re-add a band to a set-only
     * rung on its own and that case alone names it.
     */
    expect(itemRarity({ id: 'hypothetical', price: 9000000000 }).id,
      'an untagged item dearer than every band falls through to a set-only '
      + 'rung — the rarest thing in the game is now whatever is most expensive')
      .toBe('mythic');
    // Every set-only rung, from both directions: unreachable by price, and
    // reachable by a tag.
    for (const tier of RARITY_TIERS.filter(t => t.setOnly)) {
      const byPrice = [1, 125000, 1500000, 4000000, 1e9, 1e12]
        .map(price => itemRarity({ id: 'x', price }).id);
      expect(byPrice, `${tier.id} is reachable from price alone`)
        .not.toContain(tier.id);
      expect(itemRarity({ id: 'x', price: 1, rarity: tier.id }).id,
        `${tier.id} cannot be reached even by an item carrying it`).toBe(tier.id);
    }
  });

  it('ABOVE MYTHIC AND BELOW DARK MATTER, which is the rarity ladder', () => {
    /**
     * Not the price ladder, and the difference is the whole of this case.
     * Sovereign costs up to 1.5 billion; Dark Matter costs 1,500,000 and is
     * rarer, because it comes out of a box at 1 in 500 and cannot be bought at
     * any price. `rankOf` in lootBox.js reads this order to decide what a box
     * may pay, so putting the dearest thing in the shop above the thing you
     * cannot buy would let a Legendary box treat it as an upgrade.
     */
    const rank = (id) => RARITY_TIERS.findIndex(t => t.id === id);
    expect(rank('sovereign')).toBeGreaterThan(rank('mythic'));
    expect(rank('sovereign')).toBeLessThan(rank('darkmatter'));
    expect(rank('sovereign')).toBeLessThan(rank('god'));
  });

  it('and it paints, rather than rendering as a plain grey pill', () => {
    // godSet.test.js walks every rung asking the same question; this is the
    // one that is new, named here so a failure points at this change.
    const bare = shopCss.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const sel of ['.lb-tier-chip.lb-sovereign', '.lb-card-sovereign']) {
      const rule = [...bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter(m => m[1].split(',').map(s => s.trim()).includes(sel));
      expect(rule.length, `${sel} has no rule at all`).toBeGreaterThan(0);
      expect(rule.some(m => /(background|border|box-shadow)[\w-]*\s*:/.test(m[2])),
        `${sel} exists but paints nothing`).toBe(true);
    }
  });

  it('and every one of them has a frame or banner rule to draw it', () => {
    // A 1.5-billion-coin cosmetic that renders as nothing is the worst
    // possible purchase in the game.
    for (const item of DEEP) {
      const suffix = item.id.split('_')[1];
      const sel = item.type === 'profileFrame' ? `.pa-frame_${suffix}` : `.pb-banner_${suffix}`;
      expect(css, `${item.id} is on sale with no rule to draw it`)
        .toMatch(new RegExp(sel.replace('.', '\\.') + '(?![\\w-])'));
    }
  });

  it('AND THE RULE IS BRIGHT ENOUGH TO SEE, which the one above cannot ask', () => {
    /**
     * ── THE CASE THE SCREENSHOT WROTE ──────────────────────────────────────
     *
     * The case directly above passed for every one of these while THREE OF
     * THEM RENDERED AS NOTHING AT ALL. Obsidian was #3a3a42 into #0b0b0f on a
     * #0f172a app: a 6,000,000-coin ring that was indistinguishable from no
     * ring, and a 30,000,000 banner that was indistinguishable from an empty
     * row. The rule existed, the class was right, the selector matched, and
     * jsdom computes no styles — so "it has a rule to draw it" is the same
     * mistake as the colour-in-the-markup check that this repo has shipped
     * before. Only a picture found it.
     *
     * This is the part of the picture that can be asked in a test: the
     * brightest colour the rule declares, as relative luminance. The three
     * that failed by eye measured 0.020, 0.036 and 0.043; the dimmest one that
     * reads measures 0.449, which is an order of magnitude of daylight between
     * them. 0.25 sits in the gap.
     *
     * WHAT IT CANNOT SEE, said plainly: it reads declared colours, not pixels,
     * so a bright colour painted over by a later layer still passes. It is the
     * floor, not the verification — the verification is `node scripts/shot.mjs`
     * and looking, and it is why the comments on these rules name the shot.
     *
     * Deep end only. A 500-coin frame is allowed to be subtle; the claim here
     * is the one the prices make, which is that expensive looks expensive.
     */
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const cssRules = [...bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .map(m => ({ sels: m[1].split(',').map(s => s.trim()), body: m[2] }));

    /** sRGB relative luminance, the WCAG definition. */
    const lum = (r, g, b) => {
      const f = (v) => (v / 255 <= 0.03928
        ? v / 255 / 12.92
        : Math.pow((v / 255 + 0.055) / 1.055, 2.4));
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    /** Every colour a rule body declares. A nearly-transparent rgba is not a
     *  colour anybody sees, so it does not count towards the brightest. */
    const colours = (body) => {
      const out = [];
      for (const m of body.matchAll(/#([0-9a-fA-F]{6})\b/g)) {
        out.push(lum(parseInt(m[1].slice(0, 2), 16),
          parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)));
      }
      for (const m of body.matchAll(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/g)) {
        if (m[4] !== undefined && Number(m[4]) < 0.25) continue;
        out.push(lum(+m[1], +m[2], +m[3]));
      }
      return out;
    };

    const FLOOR = 0.25;
    for (const item of DEEP) {
      const suffix = item.id.split('_')[1];
      const base = item.type === 'profileFrame'
        ? `.pa-frame_${suffix}` : `.pb-banner_${suffix}`;
      // The element rule and its pseudo-elements together: banners paint on
      // ::before, frames on the element, and a few do both.
      const found = cssRules.filter(r => r.sels.some(s => s === base
        || s.startsWith(`${base}::`)));
      expect(found.length, `${item.id} has no rule at all`).toBeGreaterThan(0);
      const all = found.flatMap(r => colours(r.body));
      expect(all.length, `${item.id}'s rule declares no colour`).toBeGreaterThan(0);
      expect(Math.max(...all), `${item.id} (${item.price.toLocaleString()} coins) `
        + 'is drawn entirely in colours too dark to see against the app — it '
        + 'will render as no ring, or an empty row')
        .toBeGreaterThan(FLOOR);
    }
  });
});

describe('what the rules do let them do', () => {
  it('PRICES THEM FOR PURCHASE, or the shelf is decoration', () => {
    /**
     * The other direction from every bound above: isValidShopPurchase sells
     * from the rules price table and nothing else, so an item missing from it
     * cannot be bought at all — and the failure is a PERMISSION_DENIED on a
     * tap, not anything a test would otherwise see.
     */
    const tables = [...rules.matchAll(/function [A-Za-z]+Prices\(\)\s*\{(.*?)\n {4}\}/gs)]
      .map(m => m[1]).join('\n');
    for (const item of DEEP) {
      expect(tables, `${item.id} is not purchasable`).toContain(`'${item.id}'`);
      expect(tables, `${item.id} is priced differently in the rules than in the shop`)
        .toMatch(new RegExp(`'${item.id}':\\s*${item.price}\\b`));
    }
  });
});
