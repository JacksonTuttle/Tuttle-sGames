/**
 * lootItems.test.js — the 50 drop-only cosmetics.
 *
 * The failure mode these guard is quiet and horrible: an item drops, the
 * player is charged, it lands in their inventory — and it renders as nothing,
 * because its colour or its CSS was never wired up. Nothing in the code
 * throws. So every item is checked against the map that actually draws it.
 *
 * The other one is a missing price in firestore.rules. That doesn't stop the
 * roll, it stops the WRITE that grants the item, so the box takes the money
 * and hands back nothing at all.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import {
  LOOT_ITEMS, COMMON_LOOT_ITEMS, RARE_LOOT_ITEMS, LEGENDARY_LOOT_ITEMS,
  DARK_MATTER_ITEMS, DARK_MATTER_IDS, DARK_MATTER_VALUE,
  LOOT_RARITY_COUNTS, isLootOnly, isDarkMatter,
  GOD_ITEMS, GOD_IDS, GOD_VALUE,
} from '../../utils/economy/lootItems';
import { SHOP_ITEMS, TYPE_LABELS, EQUIP_SLOTS } from '../../utils/economy/shop';
import { LOOT_TIERS, lootItemPool } from '../../utils/economy/lootBox';

const scene = fs.readFileSync('src/pages/games/dailyRacer/DailyRacerScene.jsx', 'utf8');
const ballTex = fs.readFileSync('src/pages/games/dailyGolf/scene/ballTexture.js', 'utf8');
const trails = fs.readFileSync('src/pages/games/dailyGolf/scene/trailColors.js', 'utf8');
// index.css AND cosmetics.css. The sixty frame and banner rules moved out of
// the entry stylesheet — they were 12.9kB of what every phone downloads for
// the home screen, which wears none of them — so a check that reads only
// index.css now reports every cosmetic in the game as undrawn. Reading both
// keeps this honest about where the rule lives rather than about which file
// it is in.
const css = fs.readFileSync('src/index.css', 'utf8')
  + fs.readFileSync('src/components/cosmetics.css', 'utf8');
const rules = fs.readFileSync('firestore.rules', 'utf8');

const byRarity = (r) => LOOT_ITEMS.filter(i => i.rarity === r);

describe('the set', () => {
  it('is 38 common, 15 rare, 15 legendary, 35 mythic, 25 eternal, plus both sets', () => {
    // Was 30/15/5/25/25 and 104 in total. The 28 added are not a content drop
    // for its own sake — they are priced into the window each box actually
    // pays from, and lootConcentration.test.js is the measurement that says
    // why. Legendary went 5 → 15 and Mythic 25 → 35 because those two tiers
    // had two items and one item respectively in their own paying window.
    expect(LOOT_ITEMS).toHaveLength(132);
    expect(COMMON_LOOT_ITEMS).toHaveLength(LOOT_RARITY_COUNTS.common);
    expect(RARE_LOOT_ITEMS).toHaveLength(LOOT_RARITY_COUNTS.rare);
    expect(LEGENDARY_LOOT_ITEMS).toHaveLength(LOOT_RARITY_COUNTS.legendary);
    expect(DARK_MATTER_ITEMS).toHaveLength(LOOT_RARITY_COUNTS.darkmatter);
    expect(GOD_ITEMS).toHaveLength(LOOT_RARITY_COUNTS.god);
  });

  it('gives every item a unique id nothing else in the shop uses', () => {
    const ids = SHOP_ITEMS.map(i => i.id);
    expect(new Set(ids).size, 'duplicate item id in the catalogue').toBe(ids.length);
  });

  it('bars only Dark Matter from the shop, now that the shelves rotate', () => {
    // `lootOnly` used to mean all 52. It means NEVER BUYABLE, and since the
    // shop became a daily rotation the other 50 take their turn on it — the
    // box is no longer the only way in for them. Dark Matter keeps the flag,
    // because a morning where you can just buy the rarest set is a morning
    // where it isn't rare.
    const marked = SHOP_ITEMS.filter(isLootOnly).map(i => i.id);
    expect(marked).toEqual([...DARK_MATTER_IDS, ...GOD_IDS]);
    for (const item of [...DARK_MATTER_ITEMS, ...GOD_ITEMS]) expect(isLootOnly(item)).toBe(true);
    for (const item of [...COMMON_LOOT_ITEMS, ...RARE_LOOT_ITEMS, ...LEGENDARY_LOOT_ITEMS]) {
      expect(isLootOnly(item), `${item.id} is walled off from the shop`).toBe(false);
    }
  });

  it('is in the catalogue, so equipping and the inventory need no special case', () => {
    const ids = new Set(SHOP_ITEMS.map(i => i.id));
    for (const item of LOOT_ITEMS) expect(ids.has(item.id), `${item.id} missing`).toBe(true);
  });

  it('only uses types the shop can already display and equip', () => {
    for (const item of LOOT_ITEMS) {
      expect(TYPE_LABELS[item.type], `${item.id}: unknown type ${item.type}`).toBeTruthy();
      expect(EQUIP_SLOTS, `${item.id} cannot be equipped`).toContain(item.type);
    }
  });

  it('marks the Dark Matter pieces as their own rarity, above legendary', () => {
    // A distinct tier, not a dear legendary — the admin list groups on it and
    // the drop path keys off it.
    for (const item of DARK_MATTER_ITEMS) expect(isDarkMatter(item)).toBe(true);
    for (const item of LEGENDARY_LOOT_ITEMS) expect(isDarkMatter(item)).toBe(false);
    expect(DARK_MATTER_IDS).toEqual(DARK_MATTER_ITEMS.map(i => i.id));
    expect(DARK_MATTER_VALUE).toBe(3000000);
  });

  it('never adds a 1-of-1 tag, which a box cannot grant', () => {
    for (const item of LOOT_ITEMS) expect(item.type).not.toBe('tag');
  });

  it('gets dearer as it gets rarer', () => {
    const dearestCommon = Math.max(...byRarity('common').map(i => i.price));
    const cheapestRare = Math.min(...byRarity('rare').map(i => i.price));
    const dearestRare = Math.max(...byRarity('rare').map(i => i.price));
    const cheapestLegendary = Math.min(...byRarity('legendary').map(i => i.price));
    expect(dearestCommon).toBeLessThan(cheapestRare);
    expect(dearestRare).toBeLessThan(cheapestLegendary);
  });

  it('gives every item a name, a description and an icon', () => {
    for (const item of LOOT_ITEMS) {
      expect(item.name, item.id).toBeTruthy();
      expect(item.desc, item.id).toBeTruthy();
      expect(item.icon, item.id).toBeTruthy();
      expect(item.price, item.id).toBeGreaterThan(0);
    }
  });
});

describe('every item actually renders', () => {
  // The quiet failure: it drops, it's owned, and it looks like nothing.
  const look = {
    carSkin: (id) => new RegExp(`\\n\\s*${id}:\\s*\\{ body:`).test(scene),
    golfBall: (id) => new RegExp(`\\n\\s*${id}:\\s*'#`).test(ballTex)
      || new RegExp(`${id}:\\s*get`).test(ballTex),
    golfTrail: (id) => new RegExp(`\\b${id}:\\s*('#|\\[)`).test(trails),
    // Boundary-matched on purpose: a plain substring check passes on
    // `.pa-frame_stormX`, so a typo'd selector would look wired up.
    profileFrame: (id) => new RegExp(`\\.pa-${id}(?![\\w-])`).test(css),
    profileBanner: (id) => new RegExp(`\\.pb-${id}(?![\\w-])`).test(css),
  };

  for (const rarity of ['common', 'rare', 'legendary']) {
    it(`wires up the look of every ${rarity} item`, () => {
      const broken = byRarity(rarity)
        .filter(i => !look[i.type] || !look[i.type](i.id))
        .map(i => `${i.id} (${i.type})`);
      expect(broken, `these would drop invisible: ${broken.join(', ')}`).toEqual([]);
    });
  }

  it('gives every frame a ring that actually paints', () => {
    // Presence of the selector is NOT enough, and this is the bug these
    // three shipped with: a `.pa-x::before { background }` rule draws
    // nothing on its own, because the ::before needs `content` and
    // positioning that only the spinning-frame scaffolding sets up. So a
    // frame must either carry its gradient on the element itself, the way
    // the static rings do, or have a ::before that is genuinely set up.
    // Comments first — a /* … */ block before a rule otherwise lands in the
    // selector capture and the rule looks like it selects something else.
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .map(m => ({ sel: m[1].trim(), body: m[2] }));
    const selects = (r, want) => r.sel.split(',').map(x => x.trim())
      .some(x => x === want || x.startsWith(`${want} `) || x.startsWith(`${want}:hover`));

    const broken = [];
    for (const item of LOOT_ITEMS.filter(i => i.type === 'profileFrame')) {
      const el = `.pa-${item.id}`;
      const before = `${el}::before`;
      const onElement = rules.some(r => selects(r, el) && /background:\s*(?!none)/.test(r.body));
      const beforePaints = rules.some(r => selects(r, before) && /background:\s*(?!none)/.test(r.body));
      const beforeSetUp = rules.some(r => selects(r, before) && /content:/.test(r.body));
      if (!onElement && !(beforePaints && beforeSetUp)) broken.push(item.id);
    }
    expect(broken, `these frames render as nothing: ${broken.join(', ')}`).toEqual([]);
  });

  it('makes every legendary move, which is what marks one out', () => {
    // The only self-animating cosmetics in the app — recognisable across a
    // leaderboard without reading anything.
    for (const item of LEGENDARY_LOOT_ITEMS) {
      if (item.type !== 'profileFrame' && item.type !== 'profileBanner') continue;
      const prefix = item.type === 'profileFrame' ? 'pa-' : 'pb-';
      const block = css.slice(css.indexOf(`.${prefix}${item.id}`));
      expect(block.slice(0, 700), `${item.id} does not animate`).toContain('animation:');
    }
  });

  it('turns the animations off for reduced motion', () => {
    expect(css).toContain('.pa-frame_ouroboros::before,');
    expect(css).toMatch(/prefers-reduced-motion[\s\S]*pb-banner_voidfire/);
  });
});

describe('firestore.rules', () => {
  const rulePrices = () => {
    // Every *Prices() map in the rules, not just one: the catalogue is split
    // by id prefix now, and reading a single block would report an item as
    // unpriced when it is priced in the block next door.
    const block = [...rules.matchAll(/function [A-Za-z]+Prices\(\)\s*\{(.*?)\n {4}\}/gs)]
      .map(m => m[1]).join('\n');
    const priced = {};
    for (const m of block.matchAll(/'([^']+)'\s*:\s*(\d+)/g)) priced[m[1]] = Number(m[2]);
    return priced;
  };

  it('prices all 50, or the grant is denied and the box pays nothing', () => {
    const priced = rulePrices();
    const unpriced = [...DARK_MATTER_IDS, ...GOD_IDS];
    const dropped = LOOT_ITEMS.filter(i => !unpriced.includes(i.id));
    const missing = dropped.filter(i => !(i.id in priced)).map(i => i.id);
    expect(missing, `no rule price: ${missing.join(', ')}`).toEqual([]);
    const wrong = dropped
      .filter(i => priced[i.id] !== i.price)
      .map(i => `${i.id}: rules ${priced[i.id]}, catalogue ${i.price}`);
    expect(wrong, wrong.join('\n')).toEqual([]);
  });

  it('prices the two-piece sets nowhere, so no purchase rule can reach them', () => {
    // Each has its own grant clause. A price here would have let
    // isValidShopPurchase sell the rarest things in the game for coins.
    const priced = rulePrices();
    for (const id of [...DARK_MATTER_IDS, ...GOD_IDS]) {
      expect(id in priced, `${id} is priced`).toBe(false);
    }
    expect(rules).toContain('isValidDarkMatterDrop');
    expect(rules).toContain('isValidGodDrop');
  });
});

describe('they can actually drop', () => {
  // Priced outside where its tier's rolls land, an item is in the game and
  // unreachable — which is worse than not shipping it.
  const tier = Object.fromEntries(LOOT_TIERS.map(t => [t.id, t]));

  const reachable = (t, item) => {
    // Walk the tier's range and ask whether any value would offer this item.
    const step = Math.max(1, Math.floor((t.max - t.min) / 4000));
    for (let v = t.min; v <= t.max; v += step) {
      if (lootItemPool(t, v).some(i => i.id === item.id)) return true;
    }
    return lootItemPool(t, t.max).some(i => i.id === item.id);
  };

  it('offers every common item from the Common box', () => {
    const stuck = byRarity('common').filter(i => !reachable(tier.loot_common, i)).map(i => i.id);
    expect(stuck, `unreachable from a Common box: ${stuck.join(', ')}`).toEqual([]);
  });

  it('offers every rare item from the Rare box', () => {
    const stuck = byRarity('rare').filter(i => !reachable(tier.loot_rare, i)).map(i => i.id);
    expect(stuck, `unreachable from a Rare box: ${stuck.join(', ')}`).toEqual([]);
  });

  it('offers every legendary item from the Legendary box', () => {
    const stuck = byRarity('legendary').filter(i => !reachable(tier.loot_legendary, i)).map(i => i.id);
    expect(stuck, `unreachable from a Legendary box: ${stuck.join(', ')}`).toEqual([]);
  });

  it('never offers Dark Matter through the ordinary pool', () => {
    // It has its own coin flip and grants BOTH pieces. Reachable here it
    // would drop one half alone, and a duplicate would refund 1,500,000
    // out of a 50,000 box.
    for (const t of LOOT_TIERS) {
      for (const item of DARK_MATTER_ITEMS) {
        expect(reachable(t, item), `${item.id} reachable from ${t.id}`).toBe(false);
      }
    }
  });
});

describe('the shop', () => {
  const shop = fs.readFileSync('src/pages/ShopPage.jsx', 'utf8');

  it('builds its shelves from the rotation, not from the whole catalogue', () => {
    // The rotation is only a promise if the page reads it. Rendering
    // SHOP_ITEMS directly would put all 52 on sale every day and nothing
    // would look wrong.
    expect(shop).toContain('dailyShopFor(type, shopDate, claimedTags)');
    // Matched on WHAT is imported rather than on the exact specifier: the
    // point is that the page reads the rotation module, and pinning the path
    // as a literal means this fails for a reason that has nothing to do with
    // the shop the day utils were sorted into folders.
    expect(shop).toMatch(
      /import \{[^}]*dailyShopFor[^}]*\} from '[^']*dailyShop';/);
  });

  it('refuses a purchase of anything not on the current shelf', () => {
    // The rules cannot check a shuffle, so this is the only thing standing
    // between the rotation and a console call.
    expect(shop).toContain('if (!isOnSale(item, shopDate, claimedTags))');
  });

  it('shows the whole catalogue to an admin, and only to an admin', () => {
    expect(shop).toContain('{tab === \'shop\' && admin && (');
    expect(shop).toContain('Admin — Every Cosmetic');
    expect(shop).toContain('const admin = isAdmin(auth.currentUser);');
  });

  it('gives the admin list a real preview of each one', () => {
    const block = shop.slice(shop.indexOf('Admin — Every Cosmetic'));
    expect(block.slice(0, 2000)).toContain('<ItemPreview item={item} />');
  });
});
