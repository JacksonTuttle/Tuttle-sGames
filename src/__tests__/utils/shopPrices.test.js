/**
 * shopPrices.test.js — the shop catalogue and firestore.rules must agree.
 *
 * A purchase is validated server-side against shopItemPrices() in the rules:
 * an item missing there, or priced differently, is simply rejected. Nothing
 * in the client tells you why — the buy just fails.
 *
 * This is the same class of drift that silently broke Daily Racer when 51
 * tracks were added without their rule floors. Adding a shop item without
 * its price now fails here instead of in a player's face.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { SHOP_ITEMS, EQUIP_SLOTS, UNIQUE_TAG_IDS, TYPE_LABELS } from '../../utils/economy/shop';
import { DARK_MATTER_IDS, GOD_IDS } from '../../utils/economy/lootItems';

const rules = fs.readFileSync('firestore.rules', 'utf8');

/**
 * Everything a player can buy. Dark Matter is the one catalogue entry that
 * deliberately has no rule price: shopItemPrices() is what isValidShopPurchase
 * sells from, so a price there would put the rarest set in the game on the
 * counter. It's granted by isValidDarkMatterDrop, which checks no price at all.
 */
const NEVER_BUYABLE = [...DARK_MATTER_IDS, ...GOD_IDS];
const BUYABLE = SHOP_ITEMS.filter(i => !NEVER_BUYABLE.includes(i.id));

function rulesPrices() {
  // BOTH TABLES. The prices live in two maps rather than one because a
  // hundred pieces of animal kit added to a single map put every purchase in
  // the game over Firestore's expression budget — and a budget failure reads
  // as a denial, so the shop stopped selling anything at all. isValidShopPurchase
  // picks between them by id, so an item priced in either is priced.
  //
  // Reading only the first would have made this file report a hundred missing
  // prices that are not missing, which is the same as it reporting nothing.
  //
  // FOUND BY SHAPE, NOT BY A LIST OF NAMES. The catalogue is split by id prefix
  // now — carPrices(), framePrices(), and so on — because one 214-entry map
  // built per request pushed the sell-back clause past Firestore's
  // 1000-expression budget. A hardcoded list would need editing for every new
  // category, and forgetting would make this file report missing prices that
  // are not missing.
  const blocks = [...rules.matchAll(/function [A-Za-z]+Prices\(\)\s*\{(.*?)\n {4}\}/gs)];
  expect(blocks.length, 'no *Prices() functions found in firestore.rules')
    .toBeGreaterThan(1);
  const out = {};
  for (const b of blocks) {
    for (const m of b[1].matchAll(/'([^']+)'\s*:\s*(\d+)/g)) out[m[1]] = Number(m[2]);
  }
  return out;
}

describe('shop catalogue vs firestore.rules', () => {
  it('prices every buyable catalogue item in the rules', () => {
    const priced = rulesPrices();
    const missing = BUYABLE.filter(i => !(i.id in priced)).map(i => i.id);
    expect(missing, `items with no rule price — buying them would be denied: ${missing.join(', ')}`)
      .toEqual([]);
  });

  it('gives the two-piece sets no price at all, so they can never be bought', () => {
    const priced = rulesPrices();
    for (const id of NEVER_BUYABLE) {
      expect(id in priced, `${id} is on the counter for coins`).toBe(false);
    }
  });

  it('prices them at exactly the catalogue amount', () => {
    const priced = rulesPrices();
    const wrong = BUYABLE
      .filter(i => i.id in priced && priced[i.id] !== i.price)
      .map(i => `${i.id}: rules ${priced[i.id]}, catalogue ${i.price}`);
    expect(wrong, `price mismatch:\n${wrong.join('\n')}`).toEqual([]);
  });

  it('carries no rule prices for items that no longer exist', () => {
    const ids = new Set(SHOP_ITEMS.map(i => i.id));
    const stale = Object.keys(rulesPrices()).filter(id => !ids.has(id));
    expect(stale, `rule prices for unknown items: ${stale.join(', ')}`).toEqual([]);
  });

  it('validates every equip slot in the rules', () => {
    // A slot the rules don't check is a slot that can't be equipped —
    // isValidEquip only passes when every named slot is verified.
    const checked = [...rules.matchAll(/equipSlotOk\(after, inv, '([^']+)'\)/g)].map(m => m[1]);
    for (const slot of EQUIP_SLOTS) expect(checked).toContain(slot);
  });

  it('keeps the unique-tag list in sync with the rules', () => {
    const block = rules.match(/function tagIds\(\)\s*\{(.*?)\n {4}\}/s)[1];
    const inRules = [...block.matchAll(/'([^']+)'/g)].map(m => m[1]);
    expect(inRules.sort()).toEqual([...UNIQUE_TAG_IDS].sort());
  });
});

/**
 * Every 3D/coloured skin in the catalogue needs its look wired up somewhere
 * else entirely — CAR_SKINS, BALL_SKIN_*, TRAIL_*. Miss it and the item is
 * buyable, ownable, equippable and renders as the default: a plain gold car,
 * a white ball, a white trail. Nothing throws.
 *
 * The loot-only items had this guard from the start; the shop's own didn't,
 * which is the gap a new skin falls straight into.
 */
describe('skins draw as themselves, not as the default', () => {
  const scene = fs.readFileSync('src/pages/games/dailyRacer/DailyRacerScene.jsx', 'utf8');
  const ballTex = fs.readFileSync('src/pages/games/dailyGolf/scene/ballTexture.js', 'utf8');
  const trails = fs.readFileSync('src/pages/games/dailyGolf/scene/trailColors.js', 'utf8');
  const burst = fs.readFileSync('src/pages/games/dailyGolf/scene/burstLooks.js', 'utf8');

  it('GIVES EVERY HOLE EXPLOSION A BURST TO DRAW', () => {
    /**
     * THE GAP THIS WAS ADDED FOR, and it had already shipped. Three cosmetic
     * types were guarded here and holeExplosion was not — so eight of the
     * twenty-one bursts had no entry in BURST_STYLES at all.
     *
     * CupBurst reads `BURST_STYLES[style]` and returns early when it is
     * undefined. Nothing throws, nothing logs. The item bought, equipped,
     * showed in the wardrobe, and then the ball dropped into the cup and
     * NOTHING HAPPENED. Every one of the eight was Mythic or Eternal:
     * 155,000 coins at the cheapest and 1,450,000 at the dearest.
     *
     * They come from LOOT_ITEMS, which shop.js spreads into SHOP_ITEMS — which
     * is why grepping shop.js for "holeExplosion" finds thirteen and misses
     * them. Read the catalogue, not the file it is partly written in.
     */
    const missing = SHOP_ITEMS.filter(i => i.type === 'holeExplosion'
      && !new RegExp(`\\n\\s*${i.id}:\\s*\\{`).test(burst)).map(i => i.id);
    expect(missing, `these would drop into the cup and do nothing: ${missing.join(', ')}`)
      .toEqual([]);
  });

  it('MAKES EACH BURST A DIFFERENT SHAPE, not a recolour of the last one', () => {
    // The failure mode of fixing the test above carelessly: add eight entries
    // that differ only in `colors` and every one of them is the same puff in a
    // new palette. This repo has shipped exactly that once already — a maxed
    // army of twenty identical gold blobs — and a screenshot is what caught
    // it. A 3D particle burst mid-flight is not something jsdom or a static
    // shot can judge, so what is checked is the thing the shape is MADE of:
    // no two styles may share a launch profile.
    const block = /const BURST_STYLES = \{([\s\S]*?)\n\};/.exec(burst)[1];
    const seen = new Map();
    const clash = [];
    for (const m of block.matchAll(/^\s{2}([a-z_]+):.*?up:\s*([\d.]+),\s*spread:\s*([\d.]+),\s*g:\s*([\d.]+)/gm)) {
      const [, id, up, spread, g] = m;
      const key = `${up}/${spread}/${g}`;
      if (seen.has(key)) clash.push(`${id} is ${seen.get(key)} in another colour (${key})`);
      seen.set(key, id);
    }
    expect(seen.size, 'the burst table did not parse').toBeGreaterThan(15);
    expect(clash, `these are the same burst twice:\n${clash.join('\n')}`).toEqual([]);
  });

  it('gives every car skin its three colours', () => {
    const missing = SHOP_ITEMS.filter(i => i.type === 'carSkin'
      && !new RegExp(`\\n\\s*${i.id}:\\s*\\{ body:`).test(scene)).map(i => i.id);
    expect(missing, `these would race as the default gold car: ${missing.join(', ')}`).toEqual([]);
  });

  it('gives every golf ball a colour or a texture', () => {
    const missing = SHOP_ITEMS.filter(i => i.type === 'golfBall'
      && !new RegExp(`\\n\\s*${i.id}:\\s*'#`).test(ballTex)
      && !new RegExp(`${i.id}:\\s*get`).test(ballTex)).map(i => i.id);
    expect(missing, `these would roll plain white: ${missing.join(', ')}`).toEqual([]);
  });

  it('gives every trail its colour or ramp', () => {
    // trail_rainbow is deliberately absent — it cycles hue over time and is
    // special-cased in both the scene and the shop preview.
    const missing = SHOP_ITEMS.filter(i => i.type === 'golfTrail'
      && i.id !== 'trail_rainbow'
      && !new RegExp(`\\b${i.id}:\\s*('#|\\[)`).test(trails)).map(i => i.id);
    expect(missing, `these would draw white: ${missing.join(', ')}`).toEqual([]);
  });
});

describe('profile banners', () => {
  const banners = SHOP_ITEMS.filter(i => i.type === 'profileBanner');

  it('are a real equip slot with a shop category', () => {
    expect(EQUIP_SLOTS).toContain('profileBanner');
    expect(TYPE_LABELS.profileBanner).toBeTruthy();
  });

  it('each have a style rule, so none renders as a blank row', () => {
    // index.css AND components/cosmetics.css. The sixty frame and banner
    // rules moved out of the entry stylesheet - they were 12.9kB of what
    // every phone downloads to look at the home screen, which wears none of
    // them - so a check that reads only index.css reports the whole
    // catalogue as undrawn. The question is whether a RULE EXISTS, not which
    // file it is in.
    const css = fs.readFileSync('src/index.css', 'utf8')
      + fs.readFileSync('src/components/cosmetics.css', 'utf8');
    const unstyled = banners.filter(b => !css.includes(`.pb-${b.id}`)).map(b => b.id);
    expect(unstyled, `banners with no CSS: ${unstyled.join(', ')}`).toEqual([]);
  });

  it('are not painted onto the friend profile card', () => {
    // A banner is a leaderboard-row cosmetic: full width, with a right-fade
    // mask that assumes a score column to fade towards. The profile header
    // has neither, so it rendered as a gradient rectangle stopping halfway
    // across the name. Frames are fine there — they ring the avatar.
    const modal = fs.readFileSync('src/components/FriendProfileModal.jsx', 'utf8');
    expect(modal).not.toMatch(/className=\{`friend-profile-header.*pb-banner/);
    expect(modal).toContain('className="friend-profile-header"');
  });

  it('only render where a row is wide enough to carry one', () => {
    // Every pb-banner use must be a leaderboard row or the shop's preview of
    // one. A new screen adding it elsewhere hits the same problem.
    const allowed = [
      // The shop's preview tiles live here now, so the challenges card can
      // use the same ones for its own loot-box reveals. ShopPage itself no
      // longer draws a banner anywhere.
      'src/components/ItemPreview.jsx',
      'src/pages/games/dailyRacer/components/RacerLeaderboard.jsx',
      'src/pages/games/wordHunt/components/WordHuntLeaderboard.jsx',
      'src/pages/games/dailyGolf/components/Leaderboard.jsx',
    ];
    const walk = (dir, out = []) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(full, out);
        else if (/\.jsx?$/.test(e.name) && !full.includes('__tests__')) out.push(full);
      }
      return out;
    };
    const users = walk('src').filter(f => fs.readFileSync(f, 'utf8').includes('pb-banner'));
    expect(users.sort()).toEqual(allowed.sort());
  });

  it('stack with frames rather than replacing them', () => {
    // Two different slots — equipping a banner must never cost you a frame.
    expect(EQUIP_SLOTS).toContain('profileFrame');
    expect(EQUIP_SLOTS.indexOf('profileBanner')).not.toBe(EQUIP_SLOTS.indexOf('profileFrame'));
  });
});

describe('profile frames', () => {
  const frames = SHOP_ITEMS.filter(i => i.type === 'profileFrame');

  it('are a real equip slot with a shop category', () => {
    expect(EQUIP_SLOTS).toContain('profileFrame');
    expect(TYPE_LABELS.profileFrame).toBeTruthy();
  });

  it('out-price every cosmetic outside the paired sets', () => {
    // Frames are the premium tier. The only things allowed to match the
    // dearest frame are the banners it is paired with — Millionaire, which
    // is bought, and Dark Matter and Eternal, which are won. See below.
    const paired = (i) => i.id.endsWith('_millionaire')
      || i.id.endsWith('_darkmatter') || i.id.endsWith('_eternal');
    const dearestFrame = Math.max(...frames.map(f => f.price));
    const others = SHOP_ITEMS.filter(i => i.type !== 'profileFrame' && !paired(i));
    expect(dearestFrame).toBeGreaterThan(Math.max(...others.map(i => i.price)));
  });

  it('each have a style rule, so none renders as an invisible ring', () => {
    // index.css AND components/cosmetics.css. The sixty frame and banner
    // rules moved out of the entry stylesheet - they were 12.9kB of what
    // every phone downloads to look at the home screen, which wears none of
    // them - so a check that reads only index.css reports the whole
    // catalogue as undrawn. The question is whether a RULE EXISTS, not which
    // file it is in.
    const css = fs.readFileSync('src/index.css', 'utf8')
      + fs.readFileSync('src/components/cosmetics.css', 'utf8');
    const unstyled = frames.filter(f => !css.includes(`.pa-${f.id}`)).map(f => f.id);
    expect(unstyled, `frames with no CSS: ${unstyled.join(', ')}`).toEqual([]);
  });

  it('are drawn on every avatar the friend profile card renders, collapsed or not', () => {
    // The friends LIST passed the frame and the profile card didn't, so
    // opening someone's profile was the one place their frame vanished —
    // the opposite of what you'd expect from the most-looked-at screen for
    // a cosmetic. Both avatars there have the wearer's profile in hand.
    const modal = fs.readFileSync('src/components/FriendProfileModal.jsx', 'utf8');
    const avatars = modal.match(/<PlayerAvatar/g) || [];
    expect(avatars.length).toBeGreaterThan(0);
    const framed = modal.match(/<PlayerAvatar\s+frame=/g) || [];
    expect(framed.length, 'a PlayerAvatar here is missing its frame prop')
      .toBe(avatars.length);
  });

  it('are not unique tags — they can be re-bought by anyone', () => {
    for (const f of frames) expect(UNIQUE_TAG_IDS).not.toContain(f.id);
  });

  it('crowns the Millionaire set as the top of the ORIGINAL catalogue', () => {
    // It was once the top of everything you could buy. The Mythic and Eternal
    // boxes changed that: their items are ordinary cosmetics in every way
    // except where they come from, so they rotate onto the shelves like the
    // rest and several are dearer. What the Millionaire pair still crowns is
    // the catalogue it belongs to — the cosmetics that predate loot boxes.
    const original = SHOP_ITEMS.filter(i => !i.rarity);
    const top = Math.max(...original.map(i => i.price));
    expect(top).toBe(1000000);
    const atTop = original.filter(i => i.price === top).map(i => i.id).sort();
    expect(atTop).toEqual(['banner_millionaire', 'frame_millionaire']);
  });

  it('keeps the God set unbuyable, which is what puts it above everything', () => {
    /**
     * ── THIS USED TO ASSERT THE GOD SET WAS THE DEAREST THING IN THE GAME ──
     *
     * It was, while nothing anywhere cost more than 3,000,000. The Sovereign
     * deep end runs to 1,500,000,000, so the dearest id is `frame_infinity`
     * now, and re-pricing the God pair to beat it would be a lie about how it
     * is obtained: it comes out of a 1,500,000 box, and the reveal prints the
     * number this file is pinning.
     *
     * PRICE WAS NEVER WHAT PUT IT ON TOP, and the clause below always was.
     * Everything else in the catalogue, however dear, can be bought on the
     * right morning. These four cannot be bought on any morning at any price,
     * which is the only sense in which something is above the rest of a shop.
     *
     * godSet.test.js holds the other half: the deep end outprices the pair
     * without joining its rung.
     */
    // Exactly two sets are walled off from the shop for good.
    const unbuyable = SHOP_ITEMS.filter(i => i.lootOnly).map(i => i.id).sort();
    expect(unbuyable).toEqual(
      ['banner_darkmatter', 'banner_eternal', 'frame_darkmatter', 'frame_eternal']);
  });
});
