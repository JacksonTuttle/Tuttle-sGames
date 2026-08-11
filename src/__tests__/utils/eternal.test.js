/**
 * eternal.test.js — the storm set, and the things that make it the rarest
 * thing in the game rather than merely the most expensive.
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
  LOOT_TIERS, ETERNAL_CHANCE, ETERNAL_TIER_ID, ETERNAL_IDS, ETERNAL_VALUE,
  DARK_MATTER_CHANCE, DARK_MATTER_IDS,
  rollsEternal, rollLootBox, lootItemPool, rollLuckyDrop, tierById,
} = await import('../../utils/lootBox');
const {
  ETERNAL_ITEMS, LOOT_ITEMS, LOOT_RARITY_COUNTS, isEternal, isDarkMatter,
} = await import('../../utils/lootItems');
const { SHOP_ITEMS, RARITY_TIERS, itemRarity } = await import('../../utils/shop');

const rules = fs.readFileSync('firestore.rules', 'utf8');
const css = fs.readFileSync('src/index.css', 'utf8');
const shopCss = fs.readFileSync('src/pages/ShopPage.css', 'utf8');

/** Does any rule naming this exact selector actually paint something? A rule
 *  that only sets `animation: none` (the reduced-motion block) does not. */
const shopRules = [...shopCss.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(m => ({ sels: m[1].split(',').map(s => s.trim()), body: m[2] }));
const paints = (selector) => shopRules
  .filter(r => r.sels.includes(selector))
  .some(r => /(^|[\s;])(background|color|border|box-shadow)[\w-]*\s*:/.test(r.body));
const legendary = tierById('loot_legendary');
const always = () => 0;
const never = () => 0.999999999;

describe('the set', () => {
  it('is a frame and a banner, and nothing else', () => {
    expect(ETERNAL_ITEMS.map(i => i.type)).toEqual(['profileFrame', 'profileBanner']);
    expect(ETERNAL_IDS).toEqual(['frame_eternal', 'banner_eternal']);
    for (const item of ETERNAL_ITEMS) expect(isEternal(item)).toBe(true);
  });

  it('is its own rarity, not a dear Dark Matter', () => {
    for (const item of ETERNAL_ITEMS) expect(isDarkMatter(item)).toBe(false);
    expect(itemRarity(ETERNAL_ITEMS[0]).id).toBe('eternal');
  });

  it('sits at the top of the ladder, on its own', () => {
    const top = RARITY_TIERS[RARITY_TIERS.length - 1];
    expect(top.id).toBe('eternal');
    const upThere = SHOP_ITEMS.filter(i => itemRarity(i) === top).map(i => i.id);
    expect(upThere).toEqual(ETERNAL_IDS);
  });

  it('is worth more than anything else in the game', () => {
    const others = SHOP_ITEMS
      .filter(i => !ETERNAL_IDS.includes(i.id))
      .map(i => i.price);
    for (const item of ETERNAL_ITEMS) {
      expect(item.price, `${item.id}`).toBeGreaterThan(Math.max(...others));
    }
    expect(ETERNAL_VALUE).toBe(10000000);
  });
});

describe('it can only come out of a Legendary box', () => {
  it('never rolls on any other tier, however lucky the stream', () => {
    for (const tier of LOOT_TIERS.filter(t => t.id !== ETERNAL_TIER_ID)) {
      expect(rollsEternal(tier, [], always), `${tier.id} produced it`).toBe(false);
      for (let i = 0; i < 2000; i++) {
        expect(rollLootBox(tier, [], always).kind).not.toBe('eternal');
      }
    }
    expect(ETERNAL_TIER_ID).toBe('loot_legendary');
  });

  it('does roll on a Legendary', () => {
    expect(rollsEternal(legendary, [], always)).toBe(true);
    expect(rollLootBox(legendary, [], always).kind).toBe('eternal');
  });

  it('is far rarer than Dark Matter, which was already the rarest', () => {
    // A rung that is merely twice as hard as the one below is not a rung
    // anybody feels.
    expect(ETERNAL_CHANCE).toBeLessThan(DARK_MATTER_CHANCE / 10);
    expect(ETERNAL_CHANCE).toBe(1 / 10000);
  });

  it('wins over Dark Matter when both come up at once', () => {
    // Checked first, deliberately. Losing the rarer of the two to the
    // commoner one would be the single worst outcome this code can produce.
    const r = rollLootBox(legendary, [], always);
    expect(r.kind).toBe('eternal');
    expect(r.items.map(i => i.id)).toEqual(ETERNAL_IDS);
  });

  it('leaves the ordinary rewards alone when it misses', () => {
    expect(rollLootBox(legendary, [], never).kind).not.toBe('eternal');
  });
});

describe('it cannot be got any other way', () => {
  it('never appears in an ordinary item pool, at any value', () => {
    for (const tier of LOOT_TIERS) {
      for (const value of [tier.min, tier.max, 5000000, 10000000]) {
        for (const item of lootItemPool(tier, value)) {
          expect(ETERNAL_IDS, `${item.id} from ${tier.id} at ${value}`).not.toContain(item.id);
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
        if (item) expect(ETERNAL_IDS).not.toContain(item.id);
      }
    }
  });

  it('has no price the purchase rule could sell it at', () => {
    // isValidShopPurchase buys anything in shopItemPrices(). A price here
    // would put the rarest thing in the game on the counter for coins.
    const block = rules.match(/function shopItemPrices\(\)\s*\{(.*?)\n {4}\}/s)[1];
    for (const id of ETERNAL_IDS) {
      expect(block, `${id} is purchasable`).not.toContain(`'${id}'`);
    }
  });

  it('never reaches a shop shelf, on any day', () => {
    for (const item of ETERNAL_ITEMS) expect(item.lootOnly).toBe(true);
  });
});

describe('it can never drop twice', () => {
  it('is refused to anyone already holding a piece', () => {
    for (const held of [[ETERNAL_IDS[0]], [ETERNAL_IDS[1]], ETERNAL_IDS]) {
      expect(rollsEternal(legendary, held, always), `holding ${held.join(',')}`).toBe(false);
    }
  });

  it('is refused in the rules too, not only in the client', () => {
    const fn = rules.slice(rules.indexOf('function isValidEternalDrop'));
    expect(fn.slice(0, 900)).toContain('!oldInv.hasAny(eternalIds())');
  });
});

describe('the write that grants it', () => {
  const fn = rules.slice(rules.indexOf('function isValidEternalDrop'));

  it('hands over both halves in one write, never one', () => {
    // Half a set arriving alone is a state nobody could undo.
    expect(fn.slice(0, 900)).toContain('newInv.size() == oldInv.size() + 2');
    expect(fn.slice(0, 900)).toContain('newInv.hasAll(eternalIds())');
    const box = fs.readFileSync('src/utils/lootBox.js', 'utf8');
    expect(box).toContain("if (result.kind === 'eternal') update.inventory = arrayUnion(...ETERNAL_IDS);");
  });

  it('pins the coin move to the Legendary price, so only that box can use it', () => {
    // This is what makes "Legendary only" true server-side rather than merely
    // intended: 50,000 is the only box that costs it.
    expect(fn.slice(0, 900)).toContain("after.get('coins', 100) == before.get('coins', 100) - 50000");
    expect(tierById('loot_legendary').price).toBe(50000);
  });

  it('pays no coins, so it cannot be farmed for money', () => {
    expect(rollLootBox(legendary, [], always).coins).toBe(0);
  });

  it('is its own clause, not a branch of the Dark Matter one', () => {
    // The two must not be able to stand in for each other — a write claiming
    // one and granting the other would convert the commoner set into the
    // rarer one.
    expect(rules).toContain('function isValidEternalDrop');
    expect(rules).toContain('function isValidDarkMatterDrop');
    expect(rules).toContain('|| isValidEternalDrop(before, after)');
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
    expect(opener).toContain("result.kind === 'eternal'");
    expect(opener).toContain('ETERNAL');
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
    expect(LOOT_ITEMS.map(i => i.id)).toEqual(expect.arrayContaining(ETERNAL_IDS));
    expect(page).toContain('LOOT_ITEMS.map(i => i.id).filter(id => !owned.includes(id))');
  });

  it('lands through the admin clause rather than the loot-box one', () => {
    // isValidEternalDrop demands -50,000 coins and an empty prior holding;
    // the admin grant moves no coins and re-runs on every visit, so it can
    // only be the unconditional isAdminEmail() write that lets it through.
    const users = rules.slice(rules.indexOf('match /users/{uid}'));
    const admin = users.indexOf('allow write: if isAdminEmail()');
    const selfUpdate = users.indexOf('allow update: if');
    expect(admin, 'no admin clause on users/{uid}').toBeGreaterThan(-1);
    expect(admin, 'admin clause sits after the validators').toBeLessThan(selfUpdate);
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

  it('shows the pair above Dark Matter, not below it', () => {
    // Derived rarest-first from the catalogue's own ordering.
    const order = [...Object.keys(LOOT_RARITY_COUNTS)].reverse();
    expect(order[0]).toBe('eternal');
    expect(order.indexOf('eternal')).toBeLessThan(order.indexOf('darkmatter'));
  });
});
