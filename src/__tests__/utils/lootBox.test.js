/**
 * lootBox.test.js — mystery boxes.
 *
 * The dangerous property of a loot box is that it's the only thing in the
 * app that can hand out more than it costs. Two ways that turns into a money
 * printer, and both are pinned here:
 *
 *   the roll  — uniform over Legendary's 20,001–1,000,000 would average
 *               510,000 on a 50,000 box. The skew is what stops that, and a
 *               skew edited "to make it more exciting" would undo it silently.
 *   the dupe  — a duplicate refunds the ITEM'S price. If an item could ever
 *               be worth more than the value that was rolled, the refund
 *               would outrun the roll and the box would pay through the back
 *               door.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(), getDoc: vi.fn(), updateDoc: vi.fn(), increment: vi.fn(),
  arrayUnion: vi.fn(), serverTimestamp: vi.fn(),
}));

const {
  LOOT_TIERS, ITEM_CHANCE, ITEM_VALUE_BANDS, MAX_LOOT_PRICE, MAX_LOOT_REWARD,
  DARK_MATTER_CHANCE, DARK_MATTER_IDS, DARK_MATTER_VALUE,
  LUCKY_DROP_CHANCE, LOOT_MAX_PRICE, LUCKY_OVERREACH_POWER,
  rollLootValue, lootItemPool, rollLootBox, rollsDarkMatter, rollLuckyDrop,
  luckyWeight, tierById,
} = await import('../../utils/economy/lootBox');
const { SHOP_ITEMS } = await import('../../utils/economy/shop');
const { GOD_IDS, GOD_VALUE, GOD_ITEMS } = await import('../../utils/economy/lootItems');

/** Deterministic uniform stream, so a "random" test can't flake. */
function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const byId = Object.fromEntries(LOOT_TIERS.map(t => [t.id, t]));

describe('the tiers', () => {
  it('are the seven the shop advertises, at the prices it advertises', () => {
    expect(LOOT_TIERS.map(t => [t.id, t.price])).toEqual([
      // Uncommon was 5,000 with a 250 floor and paid a COMMON-labelled item
      // half the time. Its floor is now the bottom of its own label, 3,500,
      // and the half-price rule below is why the price moved with it.
      ['loot_common', 2000], ['loot_uncommon', 7000],
      ['loot_rare', 20000], ['loot_legendary', 50000],
      ['loot_mythic', 250000], ['loot_eternal', 1500000],
      // The Sovereign box, sixteen times the Eternal one. Its price is ALSO a
      // literal in firestore.rules — isValidLootBoxOpen names the six box
      // prices rather than pricing the item, so a tier whose price is not in
      // that list is a box that cannot be opened at all, and the failure is a
      // PERMISSION_DENIED on a paid tap. The emulator case
      // 'opening a Sovereign box' is the one that would catch it.
      ['loot_sovereign', 25000000],
    ]);
  });

  it('cover exactly the ranges the shop advertises', () => {
    expect([byId.loot_common.min, byId.loot_common.max]).toEqual([250, 8000]);
    expect([byId.loot_uncommon.min, byId.loot_uncommon.max]).toEqual([3500, 10000]);
    expect([byId.loot_rare.min, byId.loot_rare.max]).toEqual([10000, 50000]);
    expect([byId.loot_legendary.min, byId.loot_legendary.max]).toEqual([25000, 1000000]);
    expect([byId.loot_mythic.min, byId.loot_mythic.max]).toEqual([125000, 1200000]);
    expect([byId.loot_eternal.min, byId.loot_eternal.max]).toEqual([750000, 3000000]);
  });

  it('floor the cheap boxes at the cheapest thing that exists', () => {
    // Below 250 a roll can't buy anything, so it has to pay coins — and a
    // box whose curve piles up under 250 stops being a box of things.
    const cheapest = Math.min(...SHOP_ITEMS.filter(i => i.type !== 'tag').map(i => i.price));
    expect(byId.loot_common.min).toBeGreaterThanOrEqual(cheapest);
    expect(byId.loot_uncommon.min).toBeGreaterThanOrEqual(cheapest);
  });

  it('makes beating 3,000 hard on Common and normal on Uncommon', () => {
    // The whole point of the cheap tier: same shelf, much meaner curve.
    const rand = seeded(53);
    const share = (tier) => {
      let over = 0;
      const runs = 40000;
      for (let i = 0; i < runs; i++) if (rollLootValue(tier, rand) > 3000) over++;
      return over / runs;
    };
    const common = share(byId.loot_common);
    const uncommon = share(byId.loot_uncommon);
    expect(common, `Common beats 3,000 ${(100 * common).toFixed(1)}% of the time`)
      .toBeLessThan(0.3);
    expect(uncommon).toBeGreaterThan(0.5);
    expect(uncommon).toBeGreaterThan(common * 2);
  });

  it('guarantee more and reach further as they get dearer', () => {
    // The ranges overlap — a lucky Rare beats an unlucky Legendary — so what
    // has to hold is the ordering of the floors and the ceilings, not that
    // the tiers form a chain.
    const mins = LOOT_TIERS.map(t => t.min);
    const maxes = LOOT_TIERS.map(t => t.max);
    const prices = LOOT_TIERS.map(t => t.price);
    for (let i = 1; i < LOOT_TIERS.length; i++) {
      expect(prices[i]).toBeGreaterThan(prices[i - 1]);
      expect(mins[i]).toBeGreaterThanOrEqual(mins[i - 1]);
      expect(maxes[i]).toBeGreaterThan(maxes[i - 1]);
    }
  });

  it('have their own colour, so a Legendary never looks like a Common', () => {
    const tones = LOOT_TIERS.map(t => t.tone);
    expect(tones).toEqual(['common', 'uncommon', 'rare', 'legendary', 'mythic',
      'eternal', 'sovereign']);
    expect(new Set(tones).size).toBe(7);
  });

  it('style every tone, or a box renders as an unpainted rectangle', () => {
    const css = fs.readFileSync('src/pages/ShopPage.css', 'utf8');
    for (const tone of LOOT_TIERS.map(t => t.tone)) {
      for (const cls of [`.lb-card-${tone}`, `.lb-prev.lb-${tone}`, `.lb-tier-chip.lb-${tone}`,
        `.lb-box.lb-${tone}`, `.lb-reward.lb-${tone}`]) {
        expect(css, `${cls} is missing`).toContain(cls);
      }
    }
  });

  it('are looked up by id, and shrug off an unknown one', () => {
    expect(tierById('loot_rare')).toBe(byId.loot_rare);
    expect(tierById('nope')).toBeNull();
  });
});

describe('rollLootValue', () => {
  it('never leaves its tier range, at either extreme of the roll', () => {
    for (const tier of LOOT_TIERS) {
      expect(rollLootValue(tier, () => 0)).toBe(tier.min);
      expect(rollLootValue(tier, () => 0.999999999)).toBeLessThanOrEqual(tier.max);
      expect(rollLootValue(tier, () => 1)).toBe(tier.max);
    }
  });

  it('stays inside the range across a long run', () => {
    const rand = seeded(7);
    for (const tier of LOOT_TIERS) {
      for (let i = 0; i < 3000; i++) {
        const v = rollLootValue(tier, rand);
        expect(v).toBeGreaterThanOrEqual(tier.min);
        expect(v).toBeLessThanOrEqual(tier.max);
      }
    }
  });

  it('pays back less than it costs, on every tier', () => {
    // The whole economy rests on this. A box that returns more than its
    // price is an infinite coin faucet with a tap-to-open animation.
    const rand = seeded(11);
    for (const tier of LOOT_TIERS) {
      let total = 0;
      const runs = 40000;
      for (let i = 0; i < runs; i++) total += rollLootValue(tier, rand);
      const ev = total / runs;
      expect(ev, `${tier.id} averages ${Math.round(ev)} on a ${tier.price} box`)
        .toBeLessThan(tier.price);
      // …but not so little that the box is pointless.
      expect(ev).toBeGreaterThan(tier.price * 0.7);
      // A tier whose floor already exceeds its price could never lose, no
      // matter what the skew did.
      expect(tier.min, `${tier.id} guarantees a profit`).toBeLessThan(tier.price);
    }
  });

  it('makes the Legendary top end genuinely rare', () => {
    // "Up to a million" has to mean rarely, not routinely.
    const rand = seeded(3);
    const tier = byId.loot_legendary;
    const runs = 40000;
    let over500k = 0;
    for (let i = 0; i < runs; i++) if (rollLootValue(tier, rand) > 500000) over500k++;
    expect(over500k / runs).toBeLessThan(0.03);
    expect(over500k, 'the jackpot must still be reachable').toBeGreaterThan(0);
  });

  it('pays an item on the large majority of opens, on the cheap tiers too', () => {
    // A steep curve over a floor of zero left Common paying coins about half
    // the time, which is the opposite of what the box is for.
    const rand = seeded(59);
    for (const tier of [byId.loot_common, byId.loot_uncommon]) {
      let items = 0;
      const runs = 20000;
      for (let i = 0; i < runs; i++) if (rollLootBox(tier, [], rand).kind === 'item') items++;
      expect(items / runs, `${tier.id} paid an item only ${(100 * items / runs).toFixed(1)}% of the time`)
        .toBeGreaterThan(0.8);
    }
  });

  it('never pays a Rare box under its floor', () => {
    const rand = seeded(23);
    for (let i = 0; i < 5000; i++) {
      expect(rollLootValue(byId.loot_rare, rand)).toBeGreaterThanOrEqual(10000);
    }
  });

  it('leaves every box a real gamble, floor at most half its price', () => {
    // A floor close to the price is a box that can barely lose — Rare was
    // exactly that at 12,000, guaranteeing 83% back with nowhere to move.
    for (const tier of LOOT_TIERS) {
      expect(tier.min, `${tier.id} guarantees ${tier.min} of ${tier.price}`)
        .toBeLessThanOrEqual(tier.price / 2);
    }
  });
});

describe('lootItemPool', () => {
  it('never offers an item dearer than the value rolled', () => {
    // This is the duplicate guard: a dupe refunds the item's price, so an
    // item above the roll would pay more than the roll ever could.
    for (const tier of LOOT_TIERS) {
      for (const value of [tier.min, 3000, 12000, 50000, 250000, tier.max]) {
        for (const item of lootItemPool(tier, value)) {
          expect(item.price, `${item.id} at value ${value}`).toBeLessThanOrEqual(value);
        }
      }
    }
  });

  it('offers the tightest band that has anything in it', () => {
    // A 100,000 roll has plenty priced at 75,000+, so it must not reach past
    // that for something cheap.
    const tier = byId.loot_legendary;
    const pool = lootItemPool(tier, 100000);
    expect(pool.length).toBeGreaterThan(0);
    for (const item of pool) {
      expect(item.price, item.id).toBeGreaterThanOrEqual(100000 * ITEM_VALUE_BANDS[0]);
    }
  });

  it('widens rather than giving up when the tight band is empty', () => {
    // This is what stopped coins being the usual result: a single narrow
    // band was often empty, and an empty pool means coins however high
    // ITEM_CHANCE goes.
    const tier = byId.loot_common;
    const empties = [];
    for (let v = 300; v <= tier.max; v += 50) {
      if (!lootItemPool(tier, v).length) empties.push(v);
    }
    expect(empties, `no item offered at values: ${empties.slice(0, 8).join(', ')}`).toEqual([]);
  });

  it('never offers an item worth less than the box promised', () => {
    // The card says "never pays under 10,000". Widening the bands broke that
    // for ITEMS while leaving it true for coins, so a Rare rolling 10,667
    // handed out an 8,000 banner through the 75% band. Every band is clamped
    // up to the tier floor now.
    for (const tier of LOOT_TIERS) {
      for (let v = tier.min; v <= tier.max; v += Math.max(1, Math.floor((tier.max - tier.min) / 400))) {
        for (const item of lootItemPool(tier, v)) {
          expect(item.price, `${tier.id} offered ${item.id} (${item.price}) below its ${tier.min} floor`)
            .toBeGreaterThanOrEqual(tier.min);
        }
      }
    }
  });

  it('still never reaches past the roll, in any band', () => {
    // The band floors may move; the ceiling may not. It is the whole
    // duplicate guard.
    for (const tier of LOOT_TIERS) {
      for (let v = tier.min; v <= tier.max; v += Math.max(1, Math.floor((tier.max - tier.min) / 300))) {
        for (const item of lootItemPool(tier, v)) {
          expect(item.price, `${item.id} at ${v}`).toBeLessThanOrEqual(v);
        }
      }
    }
  });

  it('never offers a 1-of-1 tag', () => {
    // Owning one means holding a claim doc in shopTags; a box can't create
    // that, and handing the id out would put two players in one tag.
    for (const tier of LOOT_TIERS) {
      for (const value of [1000, 15000, 60000, 1000000]) {
        for (const item of lootItemPool(tier, value)) {
          expect(item.type, `${item.id} is a tag`).not.toBe('tag');
        }
      }
    }
  });

  it('finds something real in every tier, or the tier only ever pays coins', () => {
    for (const tier of LOOT_TIERS) {
      const anywhere = [];
      for (let v = tier.min; v <= tier.max; v += Math.max(1, Math.floor((tier.max - tier.min) / 200))) {
        anywhere.push(...lootItemPool(tier, v));
      }
      expect(anywhere.length, `${tier.id} can never pay an item`).toBeGreaterThan(0);
    }
  });
});

describe('rollLootBox', () => {
  it('NEVER pays coins, even when nothing fits the roll', () => {
    // Coins used to be the consolation when the value roll landed where no
    // item could fill. They were never a prize — paying 20,000 for a mystery
    // box and getting 18,000 back is a fee, not a mystery — so they are gone.
    // No shipped tier can roll that low anyway (every floor has an item
    // standing on it), so the last resort is exercised through a synthetic
    // tier rather than left untested.
    const tooPoor = { ...byId.loot_common, min: 0, max: 100, skew: 1 };
    const r = rollLootBox(tooPoor, [], () => 0.5);
    expect(r.kind).not.toBe('coins');
    expect(r.item, 'a box handed back nothing at all').toBeTruthy();
    expect(r.item.price).toBe(Math.min(...SHOP_ITEMS.filter(i => i.type !== 'tag').map(i => i.price)));
  });

  it('says so on the card, and nowhere claims otherwise', () => {
    // The mechanics changed and the copy did not, which is the same thing as
    // not having changed it: the shelf still read "Coins or an item", and
    // every tier still advertised a range of COINS. Somebody reading the shop
    // had no way to know.
    const shop = fs.readFileSync('src/pages/ShopPage.jsx', 'utf8');
    expect(shop, 'the shelf still offers coins').not.toContain('Coins or an item');
    expect(shop).toContain('Always an item, never coins');
    for (const tier of LOOT_TIERS) {
      expect(tier.desc, `${tier.id} advertises coins`).not.toMatch(/\bcoins\b/i);
    }
    // And the reveal has no coin outcome left to render.
    const opener = fs.readFileSync('src/components/LootBoxOpener.jsx', 'utf8');
    expect(opener).not.toContain("kind === 'coins'");
    expect(opener).not.toContain('You got coins');
    expect(opener).not.toContain('Empty box');
  });

  it('pays no coins on ANY tier, however the roll lands', () => {
    for (const tier of LOOT_TIERS) {
      for (let i = 0; i < 400; i++) {
        const r = rollLootBox(tier, [], seeded(i));
        expect(r.kind, `${tier.id} paid coins`).not.toBe('coins');
      }
    }
  });

  it('hands over a new item without coins', () => {
    const rand = seeded(5);
    let found = null;
    for (let i = 0; i < 500 && !found; i++) {
      const r = rollLootBox(byId.loot_rare, [], rand);
      if (r.kind === 'item') found = r;
    }
    expect(found, 'no item in 500 rare boxes').toBeTruthy();
    expect(found.coins).toBe(0);
    expect(found.item.price).toBeLessThanOrEqual(found.value);
  });

  it('sells a duplicate back at the ITEM price when that is under the box price', () => {
    // The exact case asked for: 50,000 box, a 25,000 item you already own,
    // 25,000 back — not 50,000.
    const owned = SHOP_ITEMS.map(i => i.id);
    const rand = seeded(9);
    let dupe = null;
    for (let i = 0; i < 2000 && !dupe; i++) {
      const r = rollLootBox(byId.loot_legendary, owned, rand);
      if (r.kind === 'duplicate' && r.item.price < byId.loot_legendary.price) dupe = r;
    }
    expect(dupe, 'no under-price duplicate in 2000 boxes with a full inventory').toBeTruthy();
    expect(dupe.coins).toBe(dupe.item.price);
    expect(dupe.coins).not.toBe(byId.loot_legendary.price);
  });

  it('NEVER PAYS A PAID OPEN BACK MORE THAN THE BOX COST', () => {
    // THE SECURITY INVARIANT, and the one the Firestore rule is standing on.
    //
    // A duplicate is the only outcome that moves coins and the only one that
    // names nothing in the write — the inventory does not change, so there is
    // no id for a rule to price, and pricing it would need the 199-entry
    // shopItemPrices() map that has already taken this path past Firestore's
    // 1000-expression ceiling once. The rule therefore cannot check the
    // payout; it can only say `dCoins <= 0`, and that is only TRUE because of
    // the cap asserted here. Break duplicateRefund and the rule starts
    // refusing honest opens; widen it and the rule starts permitting a faucet.
    //
    // Run against a full inventory, which is the only state a duplicate can
    // happen in at all, and over every tier — the Eternal box is the one that
    // mattered, since its ceiling (3,000,000) is twice its price.
    const owned = SHOP_ITEMS.map(i => i.id);
    const rand = seeded(13);
    let sawOverpricedItem = false;
    for (const tier of LOOT_TIERS) {
      for (let i = 0; i < 5000; i++) {
        const r = rollLootBox(tier, owned, rand);
        expect(r.coins, `${tier.id} paid ${r.coins} on a ${tier.price} box`)
          .toBeLessThanOrEqual(tier.price);
        expect(r.coins, `${tier.id} paid ${r.coins} on a roll of ${r.value}`)
          .toBeLessThanOrEqual(r.value);
        if (r.kind === 'duplicate' && r.item.price > tier.price) sawOverpricedItem = true;
      }
    }
    // WITHOUT THIS THE TEST ABOVE IS DECORATION. If no duplicate in the whole
    // run ever landed on an item dearer than its box, the cap was never
    // exercised and `coins <= tier.price` was true of the uncapped code too.
    expect(sawOverpricedItem,
      'no run ever rolled a duplicate worth more than its box — the cap was never tested')
      .toBe(true);
  });

  it('still loses money over a long run against a full inventory', () => {
    // Owning everything turns every item into a cash refund — the worst
    // case for the house, and it still has to be a losing bet.
    const owned = SHOP_ITEMS.map(i => i.id);
    const rand = seeded(17);
    for (const tier of LOOT_TIERS) {
      let total = 0;
      const runs = 20000;
      for (let i = 0; i < runs; i++) total += rollLootBox(tier, owned, rand).coins;
      expect(total / runs, `${tier.id} is profitable to farm`).toBeLessThan(tier.price);
    }
    // Twenty thousand rolls per tier against the whole catalogue, and the
    // default five seconds is not enough for it since reachUpItems started
    // walking upward through the bands. The run count is the statistical
    // power of the check, so the timeout moves rather than the sample.
  }, 60000);
});

describe('firestore.rules agreement', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  // Bounded to the function's OWN body. It used to run to the next comment
  // banner, which swept in neighbouring functions — so an assertion about
  // what this function does not contain could be satisfied by a different one.
  const body = (name) => {
    const from = rules.indexOf(`function ${name}(`);
    expect(from, `${name} is not in firestore.rules at all`).toBeGreaterThan(-1);
    return rules.slice(from, rules.indexOf('\n    }', from));
  };
  const fn = body('isValidLootBoxOpen');
  const shape = body('isValidLootBoxShape');
  const free = body('isValidFreeBoxOpen');

  it('ACCEPTS EXACTLY THE CATALOGUE\'S PRICES, read out of the rule', () => {
    /**
     * "I was told people can't buy uncommon boxes." The Uncommon box was
     * repriced from 5,000 to 7,000 when its floor moved (see LOOT_TIERS), and
     * this clause still listed 5,000 — so every Uncommon open that granted an
     * item was refused, with "(permission-denied) — check connection" as the
     * only word of it, while the other five boxes kept working. The prices in
     * the rule are literals because rules cannot import; this reads them back
     * and compares the SET, so a box repriced in one file and not the other
     * fails here rather than at the shop counter.
     */
    const inRule = [...fn.matchAll(/paid == (\d+)/g)].map(m => Number(m[1])).sort((a, b) => a - b);
    const inGame = LOOT_TIERS.map(t => t.price).sort((a, b) => a - b);
    expect(inRule, 'the rule\'s price list and the catalogue disagree').toEqual(inGame);
  });

  it('LETS A PAID OPEN MOVE COINS ONE WAY ONLY — DOWN', () => {
    // THE HOLE THIS IS HERE FOR. The ceiling used to be MAX_LOOT_REWARD —
    // 3,000,000, the dearest thing a box can PAY — sitting next to a floor of
    // MAX_LOOT_PRICE with nothing requiring the two to be related and nothing
    // requiring an item to be granted at all. A bare updateDoc bumping
    // lootOpens by one, stamping lootLastOpenAt and adding 3,000,000 coins
    // satisfied every clause, once every three seconds, granting nothing.
    //
    // A duplicate now refunds at most the box price (see duplicateRefund), so
    // "an open never pays out more than it cost" is true of the game and the
    // rule can say so. Asserted as `<= 0` and NOT as "some number", because
    // any positive ceiling here is a faucet whose size is an implementation
    // detail.
    expect(fn).toContain(`dCoins >= -${MAX_LOOT_PRICE}`);
    expect(fn).toContain('dCoins <= 0');
    expect(fn, 'a paid open may not pay out at all')
      .not.toMatch(/dCoins <= [1-9]/);
  });

  it('LETS A FREE OPEN MOVE COINS ONE WAY ONLY — UP, AND ONLY TO A BOX PRICE', () => {
    // The mirror image, and the reason the two are separate functions: the
    // free clause used to layer `coins >= before` ON TOP of the paid clause's
    // range, so a forged free open got the widest of both — up to 3,000,000
    // for a counter it may not even have spent honestly.
    expect(free).toContain('dCoins >= 0');
    /**
     * ── ONE CEILING PER TIER, AND EVERY ONE OF THEM IS THAT TIER'S PRICE ────
     *
     * There used to be one number here, because the only free boxes came from
     * challenges and the dearest of those is Legendary. The login ladders add
     * free Mythic and Eternal boxes, so the clause now picks a ceiling by which
     * box was spent — and getting THAT wrong is how a feature next door throws
     * away a bound that had nothing to do with it.
     *
     * The price, not `max`. A free open moves coins only on a duplicate, and
     * duplicateRefund is min(item.price, tier.price), so the tier's price is
     * genuinely the most one can pay. The first draft of the rule used `max`
     * and widened the Mythic ceiling from 250,000 to 1,200,000 for a payout
     * that cannot happen; this assertion is what failed.
     *
     * All of it read from the catalogue rather than typed, so re-pricing a box
     * fails here instead of silently widening the rule.
     */
    const ceiling = id => byId[id].price;
    // The clause is `dCoins <= (eternalSpent == 1 ? E : (mythicSpent == 1 ? M :
    // L))`, so the three numbers are asserted individually rather than as one
    // `dCoins <= N` string — there is no longer a single N.
    expect(free).toContain('dCoins <=');
    const challengeBoxes = Math.max(...['loot_uncommon', 'loot_rare', 'loot_legendary'].map(ceiling));
    expect(free, 'the ceiling for a challenge box is no longer the Legendary price')
      .toContain(`: ${challengeBoxes})`);
    expect(free, 'the Mythic ceiling is not the Mythic price')
      .toContain(`mythicSpent == 1 ? ${ceiling('loot_mythic')}`);
    expect(free, 'the Eternal ceiling is not the Eternal price')
      .toContain(`eternalSpent == 1 ? ${ceiling('loot_eternal')}`);
    // And no ceiling anywhere in the clause is bigger than the dearest box.
    // Without this the assertions above pass on a rule that ALSO carries a
    // stray 3,000,000 — which is exactly what the first draft did.
    const dearest = Math.max(...Object.values(byId).map(t => t.price));
    for (const n of free.match(/\d{4,}/g) || []) {
      expect(Number(n), `the free-open clause carries a ceiling of ${n}`)
        .toBeLessThanOrEqual(dearest);
    }
    expect(free).toContain('spent == 1');
  });

  it('counts each open, so one write is one box', () => {
    expect(shape).toContain("after.get('lootOpens', 0) == before.get('lootOpens', 0) + 1");
  });

  it('rate-limits off server time, not a client clock', () => {
    expect(shape).toContain('request.time ==');
    expect(shape).toContain("duration.value(3, 's')");
  });

  it('APPLIES THE SHARED SHAPE TO BOTH KINDS OF OPEN', () => {
    // Splitting the coin bounds out is only safe if the free path still gets
    // the counter, the cooldown and the one-new-item rule. Dropping the call
    // from either would leave that path with a coin bound and nothing else.
    expect(fn).toContain('isValidLootBoxShape(before, after)');
    expect(free).toContain('isValidLootBoxShape(before, after)');
  });

  it('lets at most one unowned item in, nothing out, and never a God half', () => {
    expect(shape).toContain('newInv.hasAll(oldInv)');
    expect(shape).toContain('!(newInv[newInv.size() - 1] in oldInv)');
    // It used to also require the id to be in shopItemPrices(). That map is
    // 199 entries rebuilt on every touch, and adding the Mythic and Eternal
    // cosmetics to it took this path past Firestore's 1000-expression
    // ceiling — every item grant started being refused. It bought little
    // anyway: it proved an id was real, not that this roll could have
    // produced it. The one thing worth keeping from it is cheap on its own.
    expect(shape).not.toContain('in shopItemPrices()');
    expect(shape).toContain('!(newInv[newInv.size() - 1] in godIds())');
  });

  it('protects the counter and the cooldown stamp', () => {
    const block = rules.match(/function protectedUserFields\(\)\s*\{(.*?)\n {4}\}/s)[1];
    expect(block).toContain("'lootOpens'");
    expect(block).toContain("'lootLastOpenAt'");
  });

  it('is reachable — the clause exists in the update dispatch', () => {
    expect(rules).toContain(
      "affected.hasOnly(['coins', 'lootOpens', 'lootLastOpenAt', 'inventory'])");
  });
});

describe('opening, as written', () => {
  const src = fs.readFileSync('src/utils/economy/lootBox.js', 'utf8');
  const opener = fs.readFileSync('src/components/LootBoxOpener.jsx', 'utf8');

  it('pays before the animation, so a closed screen costs nothing', () => {
    const fn = src.slice(src.indexOf('export async function openLootBox'));
    expect(fn.indexOf('await updateDoc')).toBeLessThan(fn.length);
    expect(fn).toContain('return result;');
    // The opener only displays — it must not decide or write anything.
    expect(opener).not.toContain('rollLootBox');
    expect(opener).not.toContain('updateDoc');
  });

  it('adds the item only when it is genuinely new', () => {
    // Both item paths grant; a duplicate must not, since it was paid in coins.
    const fn = src.slice(src.indexOf('export async function openLootBox'));
    expect(fn).toContain("if (result.kind === 'item' || result.kind === 'lucky')");
    expect(fn).toContain('update.inventory = arrayUnion(result.item.id)');
    const grant = fn.slice(fn.indexOf('const update ='), fn.indexOf('await updateDoc'));
    expect(grant).not.toContain("'duplicate'");
  });

  it('refuses guests, who hold no balance', () => {
    expect(src).toContain('if (isGuest()) throw new Error');
  });

  it('takes five taps, and shows how many are left', () => {
    expect(opener).toContain('TAPS_TO_OPEN = 5');
    expect(opener).toContain('lb-pip');
    expect(opener).toContain('more tap');
  });

  it('cracks the box a bit more each tap', () => {
    expect(opener).toContain('CRACKS.slice(0, taps)');
  });

  it('shows the item itself, not just its name', () => {
    // An emoji tells you nothing about what you won — this is the shop's
    // real preview, so a car spins and a frame rings an avatar.
    const shop = fs.readFileSync('src/pages/ShopPage.jsx', 'utf8');
    expect(shop).toContain('<ItemPreview item={opening.result.item} priority />');
    expect(opener).toContain('{result.item && preview ? (');
    expect(opener).toContain('lb-reward-preview');
  });

  it('takes the preview from the caller, since importing it would be a cycle', () => {
    // ShopPage imports the opener; the opener importing ItemPreview back out
    // of ShopPage would close the loop.
    expect(opener).not.toContain("from '../pages/ShopPage'");
  });

  it('falls back to the icon when there is no preview to show', () => {
    // Coin rewards have no item, and a preview that failed to render must
    // not leave the reveal blank.
    expect(opener).toContain('rewardIcon(result)');
  });

  it('says what kind of item it is and what it is worth', () => {
    expect(opener).toContain('TYPE_LABEL_ONE');
    expect(opener).toContain('worth <Coin />');
  });

  it('sizes the preview up from the shop thumbnail', () => {
    const css = fs.readFileSync('src/pages/ShopPage.css', 'utf8');
    expect(css).toContain('.lb-reward-preview .shop-prev');
  });

  it('jumps the 3D preview queue, or the reveal shows an emoji', () => {
    // The reveal renders over a shop page whose own previews are already
    // holding every slot in the shared WebGL budget. Queued, the car and the
    // ball never got one and sat on their fallback icon — which is exactly
    // what happened.
    // The WebGL previews live in components/ItemPreview3D.jsx — split out of
    // ItemPreview so that importing a preview does not import Three.js, which
    // put ~600 kB of it in the bundle every player downloads to sign in.
    const prev = fs.readFileSync('src/components/ItemPreview3D.jsx', 'utf8');
    expect(prev).toMatch(/function InView\(\{[^}]*priority = false[^}]*\}\)/);
    expect(prev).toContain('useState(priority)');
    expect(prev).toContain('if (priority || !inView) return undefined;');
    for (const p of ['CarPreview3D', 'BallPreview3D']) {
      expect(prev, `${p} does not take priority`).toMatch(new RegExp(`function ${p}\\(\\{ skin, fallback, priority \\}\\)`));
    }
    // AND THE LAZY WRAPPER HAS TO CARRY IT ACROSS. Splitting the 3D previews
    // out put a Suspense boundary between the shop and the component that
    // reads `priority`; a wrapper that dropped the prop would restore the
    // original bug — an emoji where the reveal should spin — with every
    // assertion above still passing.
    const shell = fs.readFileSync('src/components/ItemPreview.jsx', 'utf8');
    expect(shell, 'the lazy wrapper does not forward priority to the 3D preview')
      .toMatch(/function Lazy3D\(\{[^}]*\.\.\.props[^}]*\}\)/);
    expect(shell).toMatch(/<Preview3D[^>]*\{\.\.\.props\}/);
    // And both places that reveal a box must actually pass it.
    for (const f of ['src/pages/ShopPage.jsx', 'src/components/DailyChallenges.jsx']) {
      expect(fs.readFileSync(f, 'utf8'), `${f} reveals without priority`)
        .toContain('priority />');
    }
  });
});

/**
 * Dark Matter — the two-piece jackpot.
 *
 * Three things make it safe, and all three are load-bearing:
 *   · it can't drop twice, so the duplicate refund (1,500,000 a piece, out
 *     of a 50,000 box) can never fire;
 *   · it can't come out of the ordinary value pool, which would drop half a
 *     set and open that same refund;
 *   · it pays no coins, so the tiers' return is untouched by it.
 */
describe('Dark Matter', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  const legendary = byId.loot_legendary;
  const always = () => 0;          // every roll succeeds
  const never = () => 0.999999;    // no roll succeeds

  it('is a two-piece set worth three million', () => {
    expect(DARK_MATTER_IDS).toEqual(['frame_darkmatter', 'banner_darkmatter']);
    expect(DARK_MATTER_VALUE).toBe(3000000);
  });

  it('is kept out of every pool by id, not merely by being dear', () => {
    // It used to be three times the most any box could roll, which made the
    // price its own second lock. The Eternal box now reaches 3,000,000 and a
    // single Dark Matter piece is 1,500,000, so price alone no longer keeps it
    // out — the explicit exclusion is now the ONLY thing that does, and that
    // makes this the test that matters.
    for (const tier of LOOT_TIERS) {
      for (const v of [tier.min, Math.round((tier.min + tier.max) / 2), tier.max]) {
        for (const item of lootItemPool(tier, v)) {
          expect(DARK_MATTER_IDS, `${tier.id} at ${v} offered ${item.id}`).not.toContain(item.id);
        }
      }
    }
    /**
     * ── A LINE THAT WAS HERE AND IS GONE ──────────────────────────────────
     *
     * `expect(DARK_MATTER_VALUE).toBeGreaterThan(MAX_LOOT_REWARD / 2)` — the
     * last trace of the days when Dark Matter's PRICE was its own second lock,
     * at three times the most any box could roll.
     *
     * The comment above already recorded that the Eternal box had ended that
     * and the id exclusion was the only lock left. The Sovereign box ends it
     * again and more loudly: MAX_LOOT_REWARD is 70,000,000 now, so the line
     * asserted 3,000,000 > 35,000,000 and simply failed. Keeping a repaired
     * version of it — some smaller fraction — would be picking a number to
     * make a dead idea pass.
     *
     * WHAT REPLACES IT is the harder question the new box actually raises.
     */
    // THE GOD SET SITS EXACTLY IN THE SOVEREIGN BOX'S RANGE. Both pieces are
    // 5,000,000, which is precisely that box's floor — so for the first time
    // the ordinary roll of a shipped tier could afford the rarest thing in the
    // game, and the id exclusion in boxEligibleItems is all that stands in the
    // way. The loop above covers it, but only as one id among many; this says
    // the near miss out loud so that moving the floor is a decision somebody
    // makes rather than one they stumble into.
    const sovereign = LOOT_TIERS.find(t => t.id === 'loot_sovereign');
    for (const id of [...GOD_IDS, ...DARK_MATTER_IDS]) {
      const item = SHOP_ITEMS.find(i => i.id === id);
      if (item.price < sovereign.min) continue;
      expect(lootItemPool(sovereign, sovereign.max).map(i => i.id),
        `${id} is priced inside the Sovereign box's range and is in its pool`)
        .not.toContain(id);
    }
    expect(SHOP_ITEMS.find(i => i.id === GOD_IDS[0]).price,
      'the God set has moved out of the Sovereign box\'s range, so the check '
      + 'above now skips silently — point it at wherever it went')
      .toBeGreaterThanOrEqual(sovereign.min);
  });

  it('is hard to get — well under one box in a hundred', () => {
    expect(DARK_MATTER_CHANCE).toBeLessThan(0.01);
    expect(DARK_MATTER_CHANCE).toBeGreaterThan(0);
    // At the Legendary price, the expected spend for the set.
    expect(legendary.price / DARK_MATTER_CHANCE).toBeGreaterThan(10000000);
  });

  it('only drops from the Legendary box', () => {
    expect(rollsDarkMatter(legendary, [], always)).toBe(true);
    expect(rollsDarkMatter(byId.loot_common, [], always)).toBe(false);
    expect(rollsDarkMatter(byId.loot_rare, [], always)).toBe(false);
  });

  it('never drops for someone holding either piece', () => {
    // The whole safety of it. Owning one half must close the door.
    for (const id of DARK_MATTER_IDS) {
      expect(rollsDarkMatter(legendary, [id], always), `${id} did not block it`).toBe(false);
    }
    expect(rollsDarkMatter(legendary, DARK_MATTER_IDS, always)).toBe(false);
  });

  it('hands over both halves at once, never one', () => {
    // Eternal is checked first and would win on an always-true stream, so it
    // is ruled out by already holding a piece — which is also the real rule.
    const r = rollLootBox(legendary, [GOD_IDS[0]], always);
    expect(r.kind).toBe('darkMatter');
    expect(r.items.map(i => i.id)).toEqual(DARK_MATTER_IDS);
    expect(r.value).toBe(DARK_MATTER_VALUE);
  });

  it('pays no coins, so it cannot be farmed for money', () => {
    const r = rollLootBox(legendary, [GOD_IDS[0]], always);
    expect(r.coins).toBe(0);
  });

  it('leaves the ordinary rewards alone when it misses', () => {
    const r = rollLootBox(legendary, [], never);
    expect(r.kind).not.toBe('darkMatter');
  });

  it('is written in one batch, so half a set can never land', () => {
    const src = fs.readFileSync('src/utils/economy/lootBox.js', 'utf8');
    expect(src).toContain("if (result.kind === 'darkMatter') update.inventory = arrayUnion(...DARK_MATTER_IDS)");
  });

  it('has a rule that pins the price and refuses a second copy', () => {
    const fn = rules.slice(rules.indexOf('function isValidDarkMatterDrop'),
      rules.indexOf('// Word Hunt "Play for Fun" payout'));
    // Pinned to the Legendary price: this clause grants two items, so it
    // must only ever be usable by someone paying for the privilege.
    expect(fn).toContain("after.get('coins', 100) == before.get('coins', 100) - 50000");
    expect(fn).toContain('newInv.size() == oldInv.size() + 2');
    expect(fn).toContain('newInv.hasAll(darkMatterIds())');
    expect(fn).toContain('!oldInv.hasAny(darkMatterIds())');
    expect(fn).toContain('newInv.hasAll(oldInv)');
    expect(fn).toContain("duration.value(3, 's')");
  });

  it('shares the loot clause rather than opening a new field shape', () => {
    expect(rules).toContain('isValidLootBoxOpen(before, after)');
    expect(rules).toContain('|| isValidDarkMatterDrop(before, after)');
    expect(rules).toContain('|| isValidGodDrop(before, after)');
  });

  it('shows both pieces on the reveal', () => {
    const opener = fs.readFileSync('src/components/LootBoxOpener.jsx', 'utf8');
    expect(opener).toContain("result.kind === 'darkMatter'");
    expect(opener).toContain('result.items.map');
    const shop = fs.readFileSync('src/pages/ShopPage.jsx', 'utf8');
    expect(shop).toContain('previews={opening.result.items');
  });
});

describe('admins hold every exclusive', () => {
  const shop = fs.readFileSync('src/pages/ShopPage.jsx', 'utf8');

  it('grants the whole set on sight, without opening boxes', () => {
    expect(shop).toContain('isAdmin(auth.currentUser)');
    // Anything the admin has LISTED is skipped — it is escrowed, not
    // missing, and handing it back made the listing unsellable.
    expect(shop).toContain('LOOT_ITEMS.map(i => i.id)');
    expect(shop).toContain('!owned.includes(id) && !listed.includes(id)');
    expect(shop).toContain('arrayUnion(...missing)');
  });

  it('writes nothing once they already hold them all', () => {
    // Otherwise every visit to the shop is a pointless write.
    expect(shop).toContain('if (!missing.length) return;');
  });

  it('is admin-only — nobody else gets a free catalogue', () => {
    const block = shop.slice(shop.indexOf('const grantedRef'), shop.indexOf('}, [uid, me]);'));
    expect(block).toContain('!isAdmin(auth.currentUser)) return;');
  });
});

/**
 * A mystery box should mostly be a mystery ITEM.
 *
 * Coins used to be the outcome roughly half the time, which made the whole
 * thing feel like a slot machine rather than a box of things. Two causes:
 * ITEM_CHANCE was barely better than a coin flip, and the single narrow
 * value band was often empty — and an empty pool pays coins no matter what
 * ITEM_CHANCE says.
 */
describe('items are the usual outcome', () => {
  it('pays an item far more often than coins', () => {
    expect(ITEM_CHANCE).toBeGreaterThanOrEqual(0.85);
  });

  it('has something priced AT each floor, not just above it', () => {
    // The trap, learned the hard way. The pool for a roll is everything
    // priced between the tier's floor and the roll itself, so if the cheapest
    // item above the floor sits any distance above it, every roll landing in
    // that gap finds nothing to give and pays coins instead. The skews crowd
    // rolls toward the floor, so the gap is exactly where the rolls are:
    // moving the cheapest Legendary from 25,000 to 30,000 — a 5,000 gap on a
    // range a million wide — took that box from 96% items to 10%.
    //
    // Repricing an item is the ordinary way to open this gap, and nothing
    // about the reprice looks wrong. This says the invariant out loud so the
    // failure names the cause instead of showing up as a percentage.
    // How much of the gap matters depends entirely on the skew, not on how
    // wide the range looks. A roll is `min + span · r^skew` for uniform r, so
    // the share of rolls landing under `min + gap` is (gap/span)^(1/skew) —
    // and at skew 48 a gap of half a percent of the span swallows 90% of
    // them. Measuring the share rather than the gap is the only version of
    // this test that means anything.
    for (const tier of LOOT_TIERS) {
      const cheapest = Math.min(...SHOP_ITEMS
        .filter(i => i.type !== 'tag' && i.price >= tier.min)
        .map(i => i.price));
      const deadShare = ((cheapest - tier.min) / (tier.max - tier.min)) ** (1 / tier.skew);
      expect(deadShare, `${tier.id}: ${(100 * deadShare).toFixed(1)}% of rolls land `
        + `between the ${tier.min} floor and the cheapest item at ${cheapest}, and pay coins`)
        .toBeLessThan(0.05);
    }
  });

  it('lands an item on the large majority of opens, on every tier', () => {
    const rand = seeded(31);
    for (const tier of LOOT_TIERS) {
      let items = 0;
      const runs = 20000;
      for (let i = 0; i < runs; i++) {
        if (rollLootBox(tier, [], rand).kind === 'item') items++;
      }
      expect(items / runs, `${tier.id} paid an item only ${(100 * items / runs).toFixed(1)}% of the time`)
        .toBeGreaterThan(0.8);
    }
  });

  it('still loses money for someone who owns everything', () => {
    // Once every item is a refund, the box is pure coins again — and that
    // has to stay a losing bet or owning the catalogue becomes an income.
    const owned = SHOP_ITEMS.map(i => i.id);
    const rand = seeded(37);
    for (const tier of LOOT_TIERS) {
      let total = 0;
      const runs = 20000;
      for (let i = 0; i < runs; i++) total += rollLootBox(tier, owned, rand).coins;
      expect(total / runs, `${tier.id} is profitable to farm with a full inventory`)
        .toBeLessThan(tier.price);
    }
  }, 60000);

  it('tries bands from tightest to widest, ceiling last', () => {
    expect(ITEM_VALUE_BANDS[0]).toBeGreaterThan(ITEM_VALUE_BANDS[ITEM_VALUE_BANDS.length - 1]);
    for (let i = 1; i < ITEM_VALUE_BANDS.length; i++) {
      expect(ITEM_VALUE_BANDS[i]).toBeLessThan(ITEM_VALUE_BANDS[i - 1]);
    }
    for (const b of ITEM_VALUE_BANDS) expect(b).toBeLessThanOrEqual(1);
  });
});

/**
 * The floor is a promise, not a detail.
 *
 * Each box advertises a minimum — "never pays under 10,000" — and a player
 * reads that as being about the REWARD, not about an internal number that
 * then gets spent on something cheaper. Coins always honoured it; items
 * briefly didn't, and an 8,000 banner came out of a Rare box.
 */
describe('every reward honours its box floor', () => {
  it('holds for coins, items and refunds alike, on every tier', () => {
    const rand = seeded(41);
    // A full inventory turns every item into a refund, so this covers the
    // duplicate path in the same sweep.
    for (const inventory of [[], SHOP_ITEMS.map(i => i.id)]) {
      for (const tier of LOOT_TIERS) {
        for (let i = 0; i < 4000; i++) {
          const r = rollLootBox(tier, inventory, rand);
          // Both paired sets have their own path and pay no coins at all.
          if (r.kind === 'darkMatter' || r.kind === 'god') continue;
          const worth = r.item ? r.item.price : r.coins;
          expect(worth, `${tier.id} paid ${worth} against a floor of ${tier.min}`)
            .toBeGreaterThanOrEqual(tier.min);
        }
      }
    }
    // Same reason as the other two long runs in this file: the default five
    // seconds is not enough for a full-catalogue walk once the suite is under
    // load. The sample is the point, so the timeout moves instead.
  }, 60000);

  it('says the floor on the card, so the promise is actually made', () => {
    // If the copy stops claiming it, the guard above is guarding nothing.
    const rare = LOOT_TIERS.find(t => t.id === 'loot_rare');
    const legendary = LOOT_TIERS.find(t => t.id === 'loot_legendary');
    expect(rare.desc).toContain(rare.min.toLocaleString());
    expect(legendary.desc).toContain(legendary.min.toLocaleString());
  });
});

/**
 * The lucky drop — any box, anything, rarely.
 *
 * It deliberately breaks the rule that an item can't cost more than the
 * roll, because a 2,000 Common turning up a 150,000 ring is the entire
 * appeal. That rule exists to stop a DUPLICATE refunding more than the roll
 * could pay, so this path is made safe from the other end: it only ever
 * picks something not already owned, and pays nothing. Remove either half
 * and it becomes the best coin faucet in the game.
 */
describe('lucky drops', () => {
  const always = () => 0;
  const never = () => 0.999999;
  const legendary = byId.loot_legendary;

  it('is rare — well under one box in a hundred', () => {
    expect(LUCKY_DROP_CHANCE).toBeLessThan(0.01);
    expect(LUCKY_DROP_CHANCE).toBeGreaterThan(0);
  });

  it('can reach far past what the box rolled', () => {
    // The point of it. A Common box tops out at 8,000 on the value roll.
    const common = byId.loot_common;
    const rand = seeded(61);
    let dearest = 0;
    for (let i = 0; i < 20000; i++) {
      const item = rollLuckyDrop(common, [], rand);
      if (item) dearest = Math.max(dearest, item.price);
    }
    expect(dearest, 'no lucky drop ever beat the Common ceiling').toBeGreaterThan(common.max);
  });

  it('never picks something already owned, which is what makes it safe', () => {
    // A duplicate here would refund an item's full price out of any box.
    const rand = seeded(67);
    for (const tier of LOOT_TIERS) {
      for (let i = 0; i < 5000; i++) {
        const item = rollLuckyDrop(tier, SHOP_ITEMS.map(x => x.id), rand);
        expect(item, `${tier.id} offered a lucky drop from a full inventory`).toBeNull();
      }
    }
  });

  it('respects the tier floor, so it is never a downgrade', () => {
    // A Legendary "luckily" handing over an 800-coin Rustbucket would break
    // the never-pays-under promise on its own card.
    const rand = seeded(71);
    for (const tier of LOOT_TIERS) {
      for (let i = 0; i < 8000; i++) {
        const item = rollLuckyDrop(tier, [], rand);
        if (item) expect(item.price, `${tier.id} lucky-dropped ${item.id}`).toBeGreaterThanOrEqual(tier.min);
      }
    }
  });

  it('never hands out a tag or a Dark Matter piece', () => {
    const rand = seeded(73);
    for (let i = 0; i < 20000; i++) {
      const item = rollLuckyDrop(legendary, [], rand);
      if (!item) continue;
      expect(item.type).not.toBe('tag');
      expect(DARK_MATTER_IDS).not.toContain(item.id);
    }
  });

  it('pays no coins at all', () => {
    const r = rollLootBox(legendary, [], always);
    // `always` also trips Dark Matter, which is checked first — so exclude it.
    if (r.kind === 'lucky') expect(r.coins).toBe(0);
    const owned = DARK_MATTER_IDS;   // blocks Dark Matter, leaves lucky live
    const lucky = rollLootBox(byId.loot_common, owned, always);
    expect(lucky.kind).toBe('lucky');
    expect(lucky.coins).toBe(0);
    expect(lucky.value).toBe(lucky.item.price);
  });

  it('falls through to the ordinary roll when it misses', () => {
    const r = rollLootBox(byId.loot_common, [], never);
    expect(r.kind).not.toBe('lucky');
  });

  it('is granted to the inventory like any other item', () => {
    const src = fs.readFileSync('src/utils/economy/lootBox.js', 'utf8');
    expect(src).toContain("if (result.kind === 'item' || result.kind === 'lucky')");
  });

  it('is called out on the reveal, not passed off as a normal drop', () => {
    const opener = fs.readFileSync('src/components/LootBoxOpener.jsx', 'utf8');
    expect(opener).toContain("r.kind === 'lucky'");
    expect(opener).toContain('LUCKY DROP');
    expect(opener).toContain('lb-reward-lucky');
    const css = fs.readFileSync('src/pages/ShopPage.css', 'utf8');
    expect(css).toContain('.lb-reward.lb-reward-lucky');
  });

  it('leaves the ordinary item rate essentially untouched', () => {
    // It replaces a normal roll, so it must be rare enough not to be the
    // reason people open boxes.
    const rand = seeded(79);
    let lucky = 0;
    const runs = 40000;
    for (let i = 0; i < runs; i++) {
      if (rollLootBox(byId.loot_rare, [], rand).kind === 'lucky') lucky++;
    }
    expect(lucky / runs).toBeLessThan(0.02);
    expect(lucky, 'a lucky drop must actually be possible').toBeGreaterThan(0);
  });
});

/**
 * How far a lucky drop reaches.
 *
 * "Any box can drop anything" should not mean a 1,000,000 frame is as likely
 * as an 800 one, which is what picking uniformly gave. Weight falls off past
 * each box's own ceiling, so a lucky drop is usually a modest overreach and
 * the enormous ones are the story you tell.
 */
describe('lucky drop weighting', () => {
  const common = byId.loot_common;
  const legendary = byId.loot_legendary;
  const dear = SHOP_ITEMS.find(i => i.id === 'frame_millionaire');

  it('leaves anything inside the box ceiling at full weight', () => {
    for (const tier of LOOT_TIERS) {
      for (const item of SHOP_ITEMS.filter(i => i.price <= tier.max && i.price >= tier.min)) {
        expect(luckyWeight(tier, item), `${tier.id}/${item.id}`).toBe(1);
      }
    }
  });

  it('never weights anything above full, so nothing beats an in-range item', () => {
    for (const tier of LOOT_TIERS) {
      for (const item of SHOP_ITEMS) expect(luckyWeight(tier, item)).toBeLessThanOrEqual(1);
    }
  });

  it('makes each step past the ceiling strictly rarer', () => {
    const above = SHOP_ITEMS
      .filter(i => i.price > common.max && i.type !== 'tag')
      .sort((a, b) => a.price - b.price);
    expect(above.length).toBeGreaterThan(3);
    for (let i = 1; i < above.length; i++) {
      if (above[i].price === above[i - 1].price) continue;
      expect(luckyWeight(common, above[i]), `${above[i].id} vs ${above[i - 1].id}`)
        .toBeLessThan(luckyWeight(common, above[i - 1]));
    }
  });

  it('gives a dearer box a far better shot at the dear things', () => {
    // The emergent point of weighting by the ceiling: a Legendary's ceiling
    // is a million, so nothing is penalised out of it at all.
    expect(luckyWeight(legendary, dear)).toBe(1);
    expect(luckyWeight(common, dear)).toBeLessThan(0.02);
    expect(luckyWeight(legendary, dear) / luckyWeight(common, dear)).toBeGreaterThan(100);
  });

  it('leaves a Common box able to reach a million, but barely', () => {
    // "Insanely rare" has to still mean possible.
    expect(luckyWeight(common, dear)).toBeGreaterThan(0);
  });

  it('mostly hands out modest overreaches, not jackpots', () => {
    const rand = seeded(83);
    const drops = [];
    for (let i = 0; i < 400000; i++) {
      const item = rollLuckyDrop(common, [], rand);
      if (item) drops.push(item.price);
    }
    expect(drops.length).toBeGreaterThan(500);
    const huge = drops.filter(p => p >= 100000).length / drops.length;
    expect(huge, `${(100 * huge).toFixed(2)}% of Common lucky drops were 100,000+`)
      .toBeLessThan(0.02);
  });

  it('only ever returns something from the eligible pool', () => {
    // A weighted pick that walks off the end of its list would be a silent
    // way to hand out a tag or an owned item.
    const rand = seeded(89);
    const owned = new Set(SHOP_ITEMS.filter(i => i.price < 5000).map(i => i.id));
    for (let i = 0; i < 20000; i++) {
      const item = rollLuckyDrop(legendary, [...owned], rand);
      if (!item) continue;
      expect(item.type).not.toBe('tag');
      expect(owned.has(item.id)).toBe(false);
      expect(item.price).toBeGreaterThanOrEqual(legendary.min);
      // AND A CEILING, which this had no opinion about until the deep end
      // arrived. The lucky drop ignores the value roll by design, so before
      // LOOT_MAX_PRICE the only thing between it and the top of the catalogue
      // was `luckyWeight` making a dear item unlikely — and unlikely is not a
      // bound when the top of the catalogue is 1,500,000,000.
      expect(item.price, `${item.id} is over the loot ceiling`)
        .toBeLessThanOrEqual(LOOT_MAX_PRICE);
      expect(DARK_MATTER_IDS).not.toContain(item.id);
    }
  });

  it('reads as a simple rule, so the odds can be reasoned about', () => {
    // Power 1 is "twice as dear, half as likely". Anything else needs a
    // deliberate decision, not a drifted constant.
    expect(LUCKY_OVERREACH_POWER).toBe(1);
  });
});
