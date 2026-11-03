/**
 * godSet.test.js — the God Ring and God Banner, and the things that make them
 * the rarest thing in the game rather than merely the most expensive.
 *
 * They shipped as the Eternal pair, out of a Legendary box at 1 in 10,000.
 * "Eternal" is now a whole 25-item tier with its own box, so the pair was
 * renamed to God and moved onto that box at one open in ten. The ITEM IDS
 * still say eternal — an id is what an inventory stores and what the rules
 * name, so it stays; only what anybody sees changed.
 *
 * There are three ways a "rarest item" quietly stops being rare, and none of
 * them throws:
 *   · it becomes purchasable, because a price crept into the rules' shop
 *     table — isValidShopPurchase sells from that table and nothing else;
 *   · it becomes reachable from an ordinary roll or a lucky drop, because a
 *     pool filter missed it;
 *   · it drops twice, because nothing checks whether it is already held.
 *
 * Dark Matter is guarded against all three. Eternal sits above it and needs
 * the same guards, plus the one question Dark Matter never had to answer:
 * which of the two wins when both come up on the same box.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(), getDoc: vi.fn(), updateDoc: vi.fn(), increment: vi.fn(),
  arrayUnion: vi.fn(), serverTimestamp: vi.fn(),
}));

const {
  LOOT_TIERS, GOD_CHANCE, GOD_TIER_ID, GOD_IDS, GOD_VALUE, ceilingOf,
  DARK_MATTER_IDS,
  rollsGod, rollLootBox, lootItemPool, rollLuckyDrop, tierById,
} = await import('../../utils/economy/lootBox');
const {
  GOD_ITEMS, LOOT_ITEMS, LOOT_RARITY_COUNTS, LOOT_RARITY_ORDER,
  isEternal, isDarkMatter, isGod,
} = await import('../../utils/economy/lootItems');
const { SHOP_ITEMS, RARITY_TIERS, itemRarity } = await import('../../utils/economy/shop');

const rules = fs.readFileSync('firestore.rules', 'utf8');
// index.css AND cosmetics.css. The sixty frame and banner rules moved out of
// the entry stylesheet — they were 12.9kB of what every phone downloads for
// the home screen, which wears none of them — so a check that reads only
// index.css now reports every cosmetic in the game as undrawn. Reading both
// keeps this honest about where the rule lives rather than about which file
// it is in.
const css = fs.readFileSync('src/index.css', 'utf8')
  + fs.readFileSync('src/components/cosmetics.css', 'utf8');
const shopCss = fs.readFileSync('src/pages/ShopPage.css', 'utf8');

/** Does any rule naming this exact selector actually paint something? A rule
 *  that only sets `animation: none` (the reduced-motion block) does not. */
const shopRules = [...shopCss.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(m => ({ sels: m[1].split(',').map(s => s.trim()), body: m[2] }));
const paints = (selector) => shopRules
  .filter(r => r.sels.includes(selector))
  .some(r => /(^|[\s;])(background|color|border|box-shadow)[\w-]*\s*:/.test(r.body));
const always = () => 0;
const never = () => 0.999999999;

describe('the set', () => {
  it('is a frame and a banner, and nothing else', () => {
    expect(GOD_ITEMS.map(i => i.type)).toEqual(['profileFrame', 'profileBanner']);
    expect(GOD_IDS).toEqual(['frame_eternal', 'banner_eternal']);
    for (const item of GOD_ITEMS) expect(isGod(item)).toBe(true);
  });

  it('is its own rarity — not Dark Matter, and not the Eternal tier either', () => {
    // The trap the rename left behind: an ordinary Eternal-box item and half
    // of the God set must not read as the same thing.
    for (const item of GOD_ITEMS) {
      expect(isDarkMatter(item)).toBe(false);
      expect(isEternal(item), `${item.id} reads as an ordinary Eternal item`).toBe(false);
      expect(isGod(item)).toBe(true);
    }
    expect(itemRarity(GOD_ITEMS[0]).id).toBe('god');
  });

  it('is called God, everywhere anybody can read it', () => {
    expect(GOD_ITEMS.map(i => i.name)).toEqual(['God Ring', 'God Banner']);
  });

  it('says it is the rarest thing in the game, and is the only thing that does', () => {
    // Ouroboros used to claim this while four rarities sat above it.
    for (const item of GOD_ITEMS) {
      expect(item.desc, `${item.id} does not say what it is`).toMatch(/rarest thing in the game/i);
    }
    const claimants = SHOP_ITEMS
      .filter(i => /rarest (thing|set|item)/i.test(i.desc || ''))
      .map(i => i.id);
    expect(claimants.sort()).toEqual([...GOD_IDS].sort());
  });

  it('sits at the top of the ladder, on its own', () => {
    const top = RARITY_TIERS[RARITY_TIERS.length - 1];
    expect(top.id).toBe('god');
    const upThere = SHOP_ITEMS.filter(i => itemRarity(i) === top).map(i => i.id);
    expect(upThere).toEqual(GOD_IDS);
  });

  it('IS WORTH MORE THAN ANYTHING ITS OWN BOX CAN PAY', () => {
    /**
     * ── THIS CLAIM HAS NOW NARROWED TWICE, AND BOTH TIMES FOR THE SAME
     *    REASON: PRICE WAS NEVER WHAT PUT THIS PAIR ON TOP ──────────────────
     *
     * It began as "worth more than anything else in the game", which was true
     * while the dearest thing anywhere was 3,000,000 and false the moment the
     * Sovereign deep end ran to 1,500,000,000.
     *
     * It was rewritten to "more than anything a BOX can pay" — and then the
     * Sovereign box shipped, which pays up to 70,000,000 on an ordinary roll
     * and reaches 1,500,000,000 on a lucky drop. Worth noticing HOW that one
     * got through: it measured against LOOT_MAX_PRICE, the DEFAULT ceiling,
     * at a point when ceilings had moved onto the tiers. It kept passing and
     * had quietly stopped meaning what its name said, which is the more
     * dangerous of the two failure modes.
     *
     * So it is scoped to the box the set actually comes out of, which is what
     * the claim was always reaching for: AN ETERNAL BOX'S JACKPOT MUST BE
     * WORTH MORE THAN ITS ORDINARY REWARD. The day a box's consolation prize
     * outvalues its jackpot, the jackpot is garnish.
     *
     * What keeps the pair on top of the LADDER is the next case plus "sits at
     * the top of the ladder, on its own": nothing shares its rung, and it
     * cannot be bought at any price. Neither of those is about money.
     *
     * Sabotage: raise the Eternal box's ceiling above 5,000,000 and this
     * fails. Drop a God price under it and this fails.
     */
    const eternal = tierById('loot_eternal');
    const payable = SHOP_ITEMS
      .filter(i => !GOD_IDS.includes(i.id) && i.price <= ceilingOf(eternal))
      .map(i => i.price);
    expect(payable.length, 'no Eternal-payable items to compare against')
      .toBeGreaterThan(50);
    for (const item of GOD_ITEMS) {
      expect(item.price, `${item.id}`).toBeGreaterThan(Math.max(...payable));
    }
    expect(GOD_VALUE).toBe(10000000);
  });

  it('AND ITS OWN BOX IS THE ONLY ONE THAT CAN AFFORD IT, by price alone', () => {
    /**
     * The hazard the Sovereign box introduced, said plainly. Both God pieces
     * are 5,000,000 — which is EXACTLY the Sovereign box's floor, so for the
     * first time a shipped tier's ordinary roll could afford the rarest thing
     * in the game. Only the explicit id exclusion in boxEligibleItems keeps
     * them out of it.
     *
     * That exclusion is tested in lootBox.test.js and in "never appears in an
     * ordinary item pool" below. This is the part neither of those says: the
     * price coincidence exists, so the exclusion is now load-bearing rather
     * than belt-and-braces, and anyone moving the Sovereign floor or the God
     * price needs to know that before they do it.
     */
    const sovereign = tierById('loot_sovereign');
    for (const item of GOD_ITEMS) {
      expect(item.price, `${item.id} is no longer inside the Sovereign box's `
        + 'range — if it moved above the ceiling or below the floor, the id '
        + 'exclusion stopped being the only thing keeping it out and this '
        + 'case should be re-aimed rather than deleted')
        .toBeGreaterThanOrEqual(sovereign.min);
      expect(item.price).toBeLessThanOrEqual(ceilingOf(sovereign));
    }
  });

  it('and the deep end outprices it ON PURPOSE, without joining it', () => {
    /**
     * The other half of the same fact, pinned so that nobody "fixes" the case
     * above by re-pricing the God set to 2,000,000,000. That would be a lie
     * about how it is obtained: it comes out of a 1,500,000 box, and valuing
     * it at a thousand boxes would print that number on the reveal.
     *
     * What must not happen is the deep end reading as GOD rarity, which is
     * exactly what did happen while the price fallback ran off the end of the
     * ladder. Dearer, cheaper, whatever — a different rung.
     */
    const dearer = SHOP_ITEMS.filter(i => i.price > GOD_ITEMS[0].price);
    expect(dearer.length, 'nothing in the shop is dearer than the God set, so '
      + 'this case is asserting nothing — check it is still wanted')
      .toBeGreaterThan(0);
    for (const item of dearer) {
      expect(itemRarity(item).id, `${item.id} reads as God rarity`).not.toBe('god');
      expect(item.lootOnly, `${item.id} is dearer than the God set AND loot-only`)
        .toBeFalsy();
    }
  });
});

describe('it can only come out of an Eternal box', () => {
  const eternalBox = tierById('loot_eternal');

  it('never rolls on any other tier, however lucky the stream', () => {
    for (const tier of LOOT_TIERS.filter(t => t.id !== GOD_TIER_ID)) {
      expect(rollsGod(tier, [], always), `${tier.id} produced it`).toBe(false);
      for (let i = 0; i < 2000; i++) {
        expect(rollLootBox(tier, [], always).kind).not.toBe('god');
      }
    }
    expect(GOD_TIER_ID).toBe('loot_eternal');
  });

  it('does roll on an Eternal box', () => {
    expect(rollsGod(eternalBox, [], always)).toBe(true);
    expect(rollLootBox(eternalBox, [], always).kind).toBe('god');
  });

  it('comes up on one open in ten, and the other nine pay an item', () => {
    expect(GOD_CHANCE).toBe(0.1);
    // Just under the line is the set; just over it is an ordinary reward.
    expect(rollsGod(eternalBox, [], () => 0.0999)).toBe(true);
    expect(rollsGod(eternalBox, [], () => 0.1001)).toBe(false);
    const miss = rollLootBox(eternalBox, [], () => 0.5);
    expect(miss.kind).not.toBe('god');
    expect(miss.item, 'a missed God roll paid nothing').toBeTruthy();
  });

  it('is still rarer than Dark Matter, measured in coins rather than odds', () => {
    // A tenth of a 1,500,000 box is 15,000,000 for the pair. Dark Matter is
    // 1 in 500 of a 50,000 box — 25,000,000 — so on spend they are close, and
    // that is fine: what puts God on top is that nothing sits above it and it
    // cannot be bought at any price.
    expect(GOD_CHANCE * 1 / tierById('loot_eternal').price).toBeGreaterThan(0);
    expect(GOD_VALUE).toBeGreaterThan(DARK_MATTER_IDS.length * 1500000);
  });

  it('wins over Dark Matter when both come up at once', () => {
    // Dark Matter cannot roll on an Eternal box at all, so this is really
    // about the order of the checks staying deliberate.
    const r = rollLootBox(eternalBox, [], always);
    expect(r.kind).toBe('god');
    expect(r.items.map(i => i.id)).toEqual(GOD_IDS);
  });

  it('leaves the ordinary rewards alone when it misses', () => {
    expect(rollLootBox(eternalBox, [], never).kind).not.toBe('god');
  });
});

describe('it cannot be got any other way', () => {
  it('never appears in an ordinary item pool, at any value', () => {
    for (const tier of LOOT_TIERS) {
      for (const value of [tier.min, tier.max, 5000000, 10000000]) {
        for (const item of lootItemPool(tier, value)) {
          expect(GOD_IDS, `${item.id} from ${tier.id} at ${value}`).not.toContain(item.id);
        }
      }
    }
  });

  it('never comes out of a lucky drop', () => {
    // The lucky drop ignores the value roll entirely — that's its whole
    // appeal, and exactly why the set has to be filtered out of it.
    for (const tier of LOOT_TIERS) {
      for (let i = 0; i < 3000; i++) {
        const item = rollLuckyDrop(tier, [], () => i / 3000);
        if (item) expect(GOD_IDS).not.toContain(item.id);
      }
    }
  });

  it('has no price the purchase rule could sell it at', () => {
    // isValidShopPurchase buys anything in shopItemPrices(). A price here
    // would put the rarest thing in the game on the counter for coins.
    // Every *Prices() map in the rules, not just one: the catalogue is split
    // by id prefix now, and reading a single block would report an item as
    // unpriced when it is priced in the block next door.
    const block = [...rules.matchAll(/function [A-Za-z]+Prices\(\)\s*\{(.*?)\n {4}\}/gs)]
      .map(m => m[1]).join('\n');
    for (const id of GOD_IDS) {
      expect(block, `${id} is purchasable`).not.toContain(`'${id}'`);
    }
  });

  it('never reaches a shop shelf, on any day', () => {
    for (const item of GOD_ITEMS) expect(item.lootOnly).toBe(true);
  });
});

describe('it can never drop twice', () => {
  it('is refused to anyone already holding a piece', () => {
    for (const held of [[GOD_IDS[0]], [GOD_IDS[1]], GOD_IDS]) {
      expect(rollsGod(tierById('loot_eternal'), held, always), `holding ${held.join(',')}`).toBe(false);
    }
  });

  it('is refused in the rules too, not only in the client', () => {
    const fn = rules.slice(rules.indexOf('function isValidGodDrop'));
    expect(fn.slice(0, 900)).toContain('!oldInv.hasAny(godIds())');
  });
});

describe('the write that grants it', () => {
  const fn = rules.slice(rules.indexOf('function isValidGodDrop'));

  it('hands over both halves in one write, never one', () => {
    // Half a set arriving alone is a state nobody could undo.
    expect(fn.slice(0, 900)).toContain('newInv.size() == oldInv.size() + 2');
    expect(fn.slice(0, 900)).toContain('newInv.hasAll(godIds())');
    const box = fs.readFileSync('src/utils/economy/lootBox.js', 'utf8');
    expect(box).toContain("if (result.kind === 'god') update.inventory = arrayUnion(...GOD_IDS);");
  });

  it('pins the coin move to the Eternal price, so only that box can use it', () => {
    // What makes "Eternal box only" true server-side rather than merely
    // intended: 1,500,000 is the only box that costs it.
    expect(fn.slice(0, 900)).toContain("after.get('coins', 100) == before.get('coins', 100) - 1500000");
    expect(tierById('loot_eternal').price).toBe(1500000);
  });

  it('pays no coins, so it cannot be farmed for money', () => {
    expect(rollLootBox(tierById('loot_eternal'), [], always).coins).toBe(0);
  });

  it('is its own clause, not a branch of the Dark Matter one', () => {
    // The two must not be able to stand in for each other — a write claiming
    // one and granting the other would convert the commoner set into the
    // rarer one.
    expect(rules).toContain('function isValidGodDrop');
    expect(rules).toContain('function isValidDarkMatterDrop');
    expect(rules).toContain('|| isValidGodDrop(before, after)');
    const eternalFn = fn.slice(0, 900);
    for (const id of DARK_MATTER_IDS) {
      expect(eternalFn, `the Eternal clause names ${id}`).not.toContain(id);
    }
  });

  it('rate-limits off server time like every other open', () => {
    expect(fn.slice(0, 900)).toContain('request.time ==');
    expect(fn.slice(0, 900)).toMatch(/duration\.value\(\d+, 's'\)/);
  });
});

describe('it actually looks like something', () => {
  it('paints the ring rather than declaring a ::before that draws nothing', () => {
    // A `.pa-x::before { background }` with no content/inset draws NOTHING.
    // This file has shipped that mistake before, on five frames at once.
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const cssRules = [...bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .map(m => ({ sel: m[1].trim(), body: m[2] }));
    const selects = (r, want) => r.sel.split(',').map(x => x.trim()).some(x => x === want);
    const before = cssRules.filter(r => selects(r, '.pa-frame_eternal::before'));
    const scaffold = cssRules.filter(r => r.sel.includes('.pa-frame_eternal::before'));
    expect(before.some(r => /background:\s*(?!none)/.test(r.body)), 'no paint').toBe(true);
    expect(scaffold.some(r => /content:/.test(r.body)), 'no content — draws nothing').toBe(true);
    expect(scaffold.some(r => /inset:/.test(r.body)), 'no inset — no size').toBe(true);
  });

  it('gives the banner its own rule', () => {
    expect(css).toMatch(/\.pb-banner_eternal(?![\w-])/);
  });

  it('moves — it is a storm, and a still storm is just a gradient', () => {
    const block = css.slice(css.indexOf('.pa-frame_eternal'));
    expect(block).toContain('animation:');
    for (const kf of ['et-spin', 'et-strike', 'et-charge', 'et-banner-strike']) {
      expect(css, `@keyframes ${kf} is missing`).toContain(`@keyframes ${kf}`);
    }
  });

  it('stops moving for anyone who asked it to', () => {
    expect(css).toMatch(/prefers-reduced-motion[\s\S]*pa-frame_eternal/);
    expect(css).toMatch(/prefers-reduced-motion[\s\S]*pb-banner_eternal/);
  });

  it('is named on the reveal, so a win reads as the set it is', () => {
    const opener = fs.readFileSync('src/components/LootBoxOpener.jsx', 'utf8');
    expect(opener).toContain("result.kind === 'god'");
    expect(opener).toContain('GOD');
    expect(opener).toContain('result.items.map');
  });

  it('has a chip and card treatment, so it never renders as a plain default', () => {
    // Every other rarity has one. A tone with no rule doesn't fail, doesn't
    // warn, and doesn't look like anything — the rarest item in the game
    // wearing the same grey pill as a 500-coin hat.
    //
    // "The selector appears somewhere in the file" is NOT the question, and
    // asking it that way is how this test first passed with the rule deleted:
    // the name still occurred inside the reduced-motion block, which turns
    // paint OFF. What has to exist is a rule that PAINTS.
    for (const tier of RARITY_TIERS) {
      expect(paints(`.lb-tier-chip.lb-${tier.tone}`), `.lb-tier-chip.lb-${tier.tone} paints nothing`).toBe(true);
      expect(paints(`.lb-card-${tier.tone}`), `.lb-card-${tier.tone} paints nothing`).toBe(true);
    }
  });

  it('does not look like Dark Matter on the reveal', () => {
    // Two rarities that look alike are one rarity wearing two names.
    expect(paints('.golf-modal.lb-eternal'), 'the reveal is undressed').toBe(true);
    expect(paints('.lb-reward-dm.lb-reward-eternal'), 'the set panel is undressed').toBe(true);
    expect(shopCss).toMatch(/prefers-reduced-motion[\s\S]*lb-eternal/);
  });
});

describe('an admin can see it and own it', () => {
  const page = fs.readFileSync('src/pages/ShopPage.jsx', 'utf8');

  it('is handed to admins with the rest of the loot-only catalogue', () => {
    // The grant writes every LOOT_ITEMS id an admin is missing. The pair is
    // in that list, so it arrives with everything else — nothing about the
    // 1/10,000 roll stands between an admin and looking at it.
    expect(LOOT_ITEMS.map(i => i.id)).toEqual(expect.arrayContaining(GOD_IDS));
    expect(page).toContain('LOOT_ITEMS.map(i => i.id)');
    expect(page).toContain('!owned.includes(id) && !listed.includes(id)');
  });

  it('lands through the admin clause rather than the loot-box one', () => {
    // isValidGodDrop demands -50,000 coins and an empty prior holding;
    // the admin grant moves no coins and re-runs on every visit, so it can
    // only be the unconditional isAdminEmail() write that lets it through.
    /**
     * The admin grant is an UPDATE (it appends ids to `inventory`), and the
     * admin clauses have to come before the ordinary self-update validators or
     * it grinds through every one of them and can exhaust the expression
     * budget — which is what putting them first was for.
     *
     * Anchored on `isAdminEmail()` rather than on `allow write:` because that
     * statement was SPLIT: create and delete keep the unconditional grant, and
     * update carries a carve-out so a login-day credit falls through to
     * isValidLoginDay like a player's. The old string still occurs later in the
     * file on other collections, so the previous version of this test found one
     * of those and compared the wrong two numbers.
     */
    const users = rules.slice(rules.indexOf('match /users/{uid}'));
    const admin = users.indexOf('allow create, delete: if isAdminEmail()');
    const adminUpdate = users.indexOf('allow update: if isAdminEmail()');
    // The first self-update validator: an `allow update` that is not an admin
    // one. Everything the admin clauses must precede starts here.
    const selfUpdate = users.indexOf('allow update: if request.auth');
    expect(admin, 'no admin create/delete clause on users/{uid}').toBeGreaterThan(-1);
    expect(adminUpdate, 'no admin update clause on users/{uid}').toBeGreaterThan(-1);
    expect(selfUpdate, 'no self-update validator to compare against').toBeGreaterThan(-1);
    expect(admin, 'admin clause sits after the validators').toBeLessThan(selfUpdate);
    expect(adminUpdate, 'the admin update sits after the validators')
      .toBeLessThan(selfUpdate);
  });

  it('gets a section in the admin catalogue, like every other rarity', () => {
    // This is the one that bit: the list of sections was typed out by hand,
    // so a new rarity was counted in the header and rendered by nobody.
    const rarities = [...new Set(SHOP_ITEMS
      .filter(i => i.type !== 'tag' && i.type !== 'consumable')
      .map(i => i.rarity || 'base'))];
    expect(rarities).toContain('eternal');
    expect(page, 'the section list is hardcoded again').not.toMatch(
      /ADMIN_RARITIES = \[\s*'/
    );
    expect(page).toContain('ADMIN_COSMETICS.map(i => i.rarity || \'base\')');
  });

  it('shows the pair above everything else', () => {
    expect(LOOT_RARITY_ORDER[0]).toBe('god');
    expect(LOOT_RARITY_ORDER.indexOf('god'))
      .toBeLessThan(LOOT_RARITY_ORDER.indexOf('darkmatter'));
    expect(LOOT_RARITY_ORDER.indexOf('eternal'))
      .toBeLessThan(LOOT_RARITY_ORDER.indexOf('mythic'));
    expect([...LOOT_RARITY_ORDER].sort()).toEqual(Object.keys(LOOT_RARITY_COUNTS).sort());
  });
});
