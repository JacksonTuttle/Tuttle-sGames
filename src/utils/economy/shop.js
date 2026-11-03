/**
 * shop.js — the coin shop: cosmetic catalog, purchases, inventory, equipping,
 * and one-of-a-kind tags.
 *
 * users/{uid} gains:
 *   inventory: string[]                      — owned item ids (protected; only
 *                                              moves via the exact-price rule)
 *   equipped:  { carSkin, golfBall, golfTrail, holeExplosion, tag }
 *
 * Unique tags also write shopTags/{tagId} = { ownerUid, claimedAt } — the doc
 * can only ever be created once, and the purchase batch is atomic, so two
 * buyers can't both win: the loser's whole purchase (coins included) fails.
 */
import { doc, getDoc, writeBatch, increment, arrayUnion, arrayRemove, onSnapshot, collection, updateDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { isGuest } from '../social/guest';
import { ownedIncludingListed } from './escrow';
import { LOOT_ITEMS } from './lootItems';
import { ANIMAL_GEAR, GEAR_SLOTS } from './animalGear';
import { logCoins } from './coinLog';

export const TAG_RESELL_PRICE = 10000;

/**
 * What an ordinary item sells back for, as a fraction of what it cost.
 *
 * "Make it so that you can sell items back to the shop for 50%."
 *
 * HALF, AND NEVER MORE, AND THAT IS THE POINT rather than a tuning choice.
 * Selling has to be a strict loss or buy-and-sell becomes a coin faucet that
 * runs as fast as somebody can tap: at 100% it mints nothing but launders a
 * balance around the cap, and at anything above it prints. The rule enforces
 * exactly half from the same price table a purchase is checked against, so
 * this constant is the client saying the same thing rather than deciding it.
 */
export const SELL_BACK_FRACTION = 0.5;

/**
 * What the shop pays for an item you already own.
 *
 * Every catalogue price is even, so half is always a whole number — there is a
 * test that says so, because the day somebody adds an odd price is the day the
 * rule starts refusing an honest sale and nothing on screen explains why.
 */
export const sellBackPrice = (item) => Math.floor((item?.price || 0) * SELL_BACK_FRACTION);

/**
 * ── THE DEAREST THING THAT CAN BE SOLD BACK, AND WHY THERE IS A CEILING ────
 *
 * A sell-back is a refund of half of money the buyer already paid in full, so
 * on its own it mints nothing. It stops being a refund the moment the item
 * arrived WITHOUT being paid for, and there is a path for that which the rules
 * knowingly leave open:
 *
 *   isValidLootBoxOpen does not price the item a box hands over. It cannot —
 *   naming the price would mean reading a 199-entry table inside the users
 *   document's rules, which has already taken that path past Firestore's
 *   1000-expression ceiling once and broke every item grant in the game. So it
 *   checks that ONE new id was appended, that it is not half the God set, and
 *   that a box price was paid. Any other item, for 2,000 coins, every 3
 *   seconds.
 *
 * That is survivable while the dearest sellable item is 1,000,000: a forged
 * open plus a sale nets 498,000. It is NOT survivable against the deep end. A
 * 2,000-coin Common box granting frame_infinity, sold back, is +749,998,000
 * coins every three seconds — a faucet 1,500 times the size of the one that
 * exists today, added by a change that was only meant to sell cosmetics.
 *
 * The bound is the ceiling rather than a list of excluded ids: a list is a
 * thing somebody must remember to add to, and the next deep-end item would be
 * exploitable the day it shipped. 1,000,000 is exactly the dearest sellable
 * item in the catalogue, so NOTHING a player can sell today is affected, and
 * everything above it is final-sale. The same number is a literal in
 * firestore.rules (`prices[sold] <= 1000000` in isValidShopResell) and
 * deepEnd.test.js reads it back out of the rule, because the rule is the
 * control and this constant is only the client agreeing with it.
 */
export const SELL_BACK_MAX_PRICE = 1000000;

/** Can this item be sold back at all? Tags go through resellTag (they have a
 *  1-of-1 claim doc to release), and the deep end is final-sale. */
export const canSellBack = (item) =>
  !!item && !isTagId(item.id) && (item.price || 0) <= SELL_BACK_MAX_PRICE;

// Every unique (1-of-1) tag id, kept as its own list because the resell
// path needs to know "is this id a tag?" — see resellTag + the matching
// tagIds() list in firestore.rules, which must stay in sync.
export const UNIQUE_TAG_IDS = [
  'tag_goober', 'tag_girlfriend', 'tag_champ', 'tag_2nd', 'tag_loser', 'tag_gambler',
  'tag_goat', 'tag_rookie', 'tag_menace', 'tag_legend', 'tag_sweaty', 'tag_lucky',
  'tag_bot', 'tag_tryhard', 'tag_clutch', 'tag_whale',
];

const tag = (id, name, desc) => ({
  id, type: 'tag', name, desc, price: 15000, icon: '🏷️', unique: true,
});

export const SHOP_ITEMS = [
  // Car skins (Daily Racer + Grand Prix)
  { id: 'car_usa',  type: 'carSkin', name: 'USA Car',  desc: 'Stars, stripes, and top speed.', price: 2000, icon: '🇺🇸🏎️' },
  { id: 'car_gold', type: 'carSkin', name: 'Gold Car', desc: 'Solid gold, zero subtlety.',      price: 2000, icon: '🥇🏎️' },
  { id: 'car_turtle', type: 'carSkin', name: 'Turtle Car', desc: 'Slow and steady wins the race.', price: 250, icon: '🐢🏎️' },
  { id: 'car_neon',      type: 'carSkin', name: 'Neon Racer',      desc: 'Electric green on jet black.',       price: 2000, icon: '💚🏎️' },
  { id: 'car_midnight',  type: 'carSkin', name: 'Midnight Runner', desc: 'Blacked out with a violet glow.',    price: 2000, icon: '🌃🏎️' },
  { id: 'car_inferno',   type: 'carSkin', name: 'Inferno',         desc: 'Molten orange over charcoal.',       price: 2500, icon: '🔥🏎️' },
  { id: 'car_glacier',   type: 'carSkin', name: 'Glacier',         desc: 'Arctic ice blue and frosted white.', price: 2500, icon: '🧊🏎️' },
  { id: 'car_bubblegum', type: 'carSkin', name: 'Bubblegum',       desc: 'Unapologetically pink.',             price: 1500, icon: '🩷🏎️' },
  { id: 'car_camo',      type: 'carSkin', name: 'Camo Ranger',     desc: 'Olive drab, hard to spot.',          price: 1500, icon: '🪖🏎️' },
  { id: 'car_royal',     type: 'carSkin', name: 'Royal Purple',    desc: 'Purple and gold, fit for a king.',   price: 3000, icon: '👑🏎️' },
  { id: 'car_sunset',    type: 'carSkin', name: 'Sunset Cruiser',  desc: 'Orange sky fading into pink.',       price: 2000, icon: '🌅🏎️' },
  { id: 'car_shark',     type: 'carSkin', name: 'Shark Bite',      desc: 'Steel grey with a mean streak.',     price: 3000, icon: '🦈🏎️' },
  { id: 'car_toxic',     type: 'carSkin', name: 'Toxic Slime',     desc: 'Radioactive lime. Probably safe.',   price: 2500, icon: '☢️🏎️' },
  { id: 'car_tank',      type: 'carSkin', name: 'Tank',            desc: 'Olive armour and a sand stripe. Built to take a hit.', price: 15000, icon: '🛡️🏎️' },
  // Golf balls
  { id: 'ball_usa',  type: 'golfBall', name: 'USA Ball',  desc: 'Red, white, and rolls true.', price: 2000, icon: '🇺🇸⛳' },
  { id: 'ball_gold', type: 'golfBall', name: 'Gold Ball', desc: 'A ball fit for a champion.',  price: 2000, icon: '🥇⛳' },
  { id: 'ball_turtle', type: 'golfBall', name: 'Turtle Ball', desc: 'A shell-patterned roller.', price: 250, icon: '🐢⛳' },
  { id: 'ball_eight',     type: 'golfBall', name: '8-Ball',        desc: 'Straight off the pool table.',      price: 2500, icon: '🎱' },
  { id: 'ball_beach',     type: 'golfBall', name: 'Beach Ball',    desc: 'Bright wedges of summer.',          price: 2000, icon: '🏖️' },
  { id: 'ball_inferno',   type: 'golfBall', name: 'Inferno Ball',  desc: 'Wrapped in licking flames.',        price: 2500, icon: '🔥' },
  { id: 'ball_camo',      type: 'golfBall', name: 'Camo Ball',     desc: 'Good luck finding it in the rough.', price: 1500, icon: '🪖' },
  { id: 'ball_neon',      type: 'golfBall', name: 'Neon Ball',     desc: 'Impossible to lose. Very loud.',    price: 1500, icon: '💚' },
  { id: 'ball_glacier',   type: 'golfBall', name: 'Glacier Ball',  desc: 'Cold, clean, and icy blue.',        price: 1500, icon: '🧊' },
  { id: 'ball_bubblegum', type: 'golfBall', name: 'Bubblegum Ball', desc: 'Pink and proud.',                  price: 1500, icon: '🩷' },
  { id: 'ball_royal',     type: 'golfBall', name: 'Royal Ball',    desc: 'Deep purple, regally smug.',        price: 3000, icon: '👑' },
  { id: 'ball_toxic',     type: 'golfBall', name: 'Toxic Ball',    desc: 'Glowing radioactive lime.',         price: 2500, icon: '☢️' },
  { id: 'ball_midnight',  type: 'golfBall', name: 'Midnight Ball', desc: 'Matte black. Pure stealth.',        price: 2000, icon: '🌑' },
  // Golf trails
  { id: 'trail_red',     type: 'golfTrail', name: 'Red Trail',     desc: 'A blazing red streak.',        price: 1000, icon: '🔴' },
  { id: 'trail_blue',    type: 'golfTrail', name: 'Blue Trail',    desc: 'A cool blue streak.',          price: 1000, icon: '🔵' },
  { id: 'trail_rainbow', type: 'golfTrail', name: 'Rainbow Trail', desc: 'Every color, every shot.',     price: 1000, icon: '🌈' },
  { id: 'trail_green',   type: 'golfTrail', name: 'Green Trail',   desc: 'A crisp emerald streak.',      price: 1000, icon: '🟢' },
  { id: 'trail_purple',  type: 'golfTrail', name: 'Purple Trail',  desc: 'A rich violet streak.',        price: 1000, icon: '🟣' },
  { id: 'trail_gold',    type: 'golfTrail', name: 'Gold Trail',    desc: 'Molten gold in the air.',      price: 2000, icon: '🟡' },
  { id: 'trail_pink',    type: 'golfTrail', name: 'Pink Trail',    desc: 'Hot pink, impossible to miss.', price: 1000, icon: '🩷' },
  { id: 'trail_cyan',    type: 'golfTrail', name: 'Cyan Trail',    desc: 'Electric blue-green.',         price: 1000, icon: '🩵' },
  { id: 'trail_fire',    type: 'golfTrail', name: 'Fire Trail',    desc: 'Fades red → orange → yellow.', price: 2500, icon: '🔥' },
  { id: 'trail_ice',     type: 'golfTrail', name: 'Ice Trail',     desc: 'Fades white → frozen cyan.',   price: 2500, icon: '❄️' },
  { id: 'trail_toxic',   type: 'golfTrail', name: 'Toxic Trail',   desc: 'Fades lime → acid yellow.',    price: 2500, icon: '☢️' },
  { id: 'trail_ghost',   type: 'golfTrail', name: 'Ghost Trail',   desc: 'A pale, eerie white wisp.',    price: 1500, icon: '👻' },

  // Profile frames — a ring around your avatar, visible anywhere your face
  // appears: leaderboards, lobbies, friends, chat. The most-seen cosmetic in
  // the app, hence the top of the price ladder.
  { id: 'frame_bronze',   type: 'profileFrame', name: 'Bronze Ring',    desc: 'A warm bronze ring around your avatar.',        price: 5000,  icon: '🟠' },
  { id: 'frame_silver',   type: 'profileFrame', name: 'Silver Ring',    desc: 'Brushed silver, quietly expensive.',            price: 12000, icon: '⚪' },
  { id: 'frame_gold',     type: 'profileFrame', name: 'Gold Ring',      desc: 'Polished gold. People will notice.',            price: 25000, icon: '🟡' },
  { id: 'frame_emerald',  type: 'profileFrame', name: 'Emerald Ring',   desc: 'Deep green with a glassy sheen.',               price: 25000, icon: '🟢' },
  { id: 'frame_inferno',  type: 'profileFrame', name: 'Inferno Ring',   desc: 'A ring of fire that never stops burning.',      price: 75000, icon: '🔥' },
  { id: 'frame_glacier',  type: 'profileFrame', name: 'Glacier Ring',   desc: 'Frozen blue with a slow icy shimmer.',          price: 75000, icon: '🧊' },
  { id: 'frame_galaxy',   type: 'profileFrame', name: 'Galaxy Ring',    desc: 'A slowly turning band of deep space.',          price: 120000, icon: '🌌' },
  { id: 'frame_rainbow',  type: 'profileFrame', name: 'Rainbow Ring',   desc: 'Every colour, cycling forever.',                price: 150000, icon: '🌈' },
  // The trophy. Nothing else in the shop comes close, and that is the point:
  // it is meant to be the thing you see on somebody's avatar and immediately
  // know what it cost them.
  { id: 'frame_millionaire', type: 'profileFrame', name: 'Millionaire', desc: 'Spun gold with a moving shine. One million coins. Everyone will know.', price: 1000000, icon: '💰' },


  // Profile banners — the backdrop of your row on every leaderboard, and the
  // header of your profile card. A frame rings your face; a banner colours
  // the whole row, so it reads from further away and stacks with the frame.
  { id: 'banner_forest',   type: 'profileBanner', name: 'Deep Forest',   desc: 'Dark pine fading into the felt.',            price: 3000,  icon: '🌲' },
  { id: 'banner_sunset',   type: 'profileBanner', name: 'Sunset Strip',  desc: 'Orange burning down into violet.',           price: 8000,  icon: '🌅' },
  { id: 'banner_ocean',    type: 'profileBanner', name: 'Deep Water',    desc: 'Cold blue with a slow current.',             price: 8000,  icon: '🌊' },
  { id: 'banner_ember',    type: 'profileBanner', name: 'Ember',         desc: 'Banked coals glowing under the name.',       price: 15000, icon: '🔥' },
  { id: 'banner_aurora',   type: 'profileBanner', name: 'Aurora',        desc: 'Green and violet drifting across the row.',  price: 45000, icon: '🌌' },
  { id: 'banner_carbon',   type: 'profileBanner', name: 'Carbon',        desc: 'Woven black with a hard sheen.',             price: 45000, icon: '🏁' },
  { id: 'banner_prismatic',type: 'profileBanner', name: 'Prismatic',     desc: 'A slow sweep through every colour.',         price: 180000, icon: '🌈' },
  { id: 'banner_millionaire', type: 'profileBanner', name: 'Millionaire', desc: 'Spun gold across your whole row. The set, completed.', price: 1000000, icon: '💰' },

  /*
   * THE DEEP END, and why a shop needed one.
   *
   * The dearest thing in here was 3,000,000 coins. That was a real sum when a
   * maxed turtle quest paid 1,125,000 and the egg paid nothing at all; it is a
   * rounding error next to a prestige ladder that now runs to 10,000 and an
   * easter egg that pays twenty-five billion once. A shop that cannot absorb
   * what the games produce stops being a sink, and a currency with no sink is
   * a number that only goes up.
   *
   * So these run from five million to one and a half billion. They are
   * COSMETIC and nothing else - no edge, no multiplier, nothing another player
   * is worse off for. The only thing a billion-coin ring does is say you had a
   * billion coins, which is exactly what it is for.
   *
   * Every price is EVEN, because selling back pays half and the rules refuse a
   * fractional refund. shopPricesEven.test.js holds that for the whole
   * catalogue. These never get that far - see the next two paragraphs - but
   * the rule is for the catalogue and not for one block of it.
   *
   * ── THE TWO BOUNDS THESE NEEDED, AND NEITHER IS A CHECK ────────────────
   *
   * A 1.5-billion cosmetic is not just a bigger number. Two paths that were
   * safe only because the catalogue topped out at 3,000,000 stop being safe
   * at a thousand times that, and both are bounded by PRICE so the next item
   * added here is covered without anybody remembering to cover it:
   *
   *   · FINAL SALE. These cannot be sold back - SELL_BACK_MAX_PRICE, and the
   *     matching literal in isValidShopResell. A loot box's rules clause does
   *     not price the item it hands over (it cannot afford to), so a forged
   *     open grants any id for 2,000 coins; selling a deep-end frame back
   *     would have turned that into +749,998,000 every three seconds.
   *   · NO BOX EVER PAYS ONE. LOOT_MAX_PRICE in lootBox.js. The lucky drop
   *     ignores the value roll on purpose - that is its whole appeal - so a
   *     2,000-coin Common box could otherwise hand over a billion-coin ring.
   *
   * They are SOVEREIGN rarity: a rung of its own above Mythic, below Dark
   * Matter. Dearer than anything in the game and deliberately not rarer than
   * the things that cannot be bought at all. See the note on RARITY_TIERS.
   */
  { id: 'banner_obsidian', type: 'profileBanner', name: 'Obsidian', desc: 'Black volcanic glass with a cold sheen.', price: 5000000, icon: '⬛', rarity: 'sovereign' },
  { id: 'banner_solaris', type: 'profileBanner', name: 'Solaris', desc: 'White-hot, and far too close.', price: 12000000, icon: '☀️', rarity: 'sovereign' },
  { id: 'banner_abyss', type: 'profileBanner', name: 'The Abyss', desc: 'Trench black, with something moving in it.', price: 30000000, icon: '🕳️', rarity: 'sovereign' },
  { id: 'banner_mirage', type: 'profileBanner', name: 'Mirage', desc: 'Heat bending the air above the sand.', price: 60000000, icon: '🏜️', rarity: 'sovereign' },
  { id: 'banner_quasar', type: 'profileBanner', name: 'Quasar', desc: 'A core burning brighter than its galaxy.', price: 120000000, icon: '💫', rarity: 'sovereign' },
  { id: 'banner_eclipse', type: 'profileBanner', name: 'Eclipse', desc: 'The sun gone behind the moon, corona and all.', price: 200000000, icon: '🌑', rarity: 'sovereign' },
  { id: 'banner_zenith', type: 'profileBanner', name: 'Zenith', desc: 'The top of the sky, and nothing above it.', price: 600000000, icon: '🔝', rarity: 'sovereign' },
  { id: 'banner_infinity', type: 'profileBanner', name: 'Infinity', desc: 'It does not end. That is the whole idea.', price: 1000000000, icon: '♾️', rarity: 'sovereign' },

  { id: 'frame_obsidian', type: 'profileFrame', name: 'Obsidian Ring', desc: 'Black glass, polished to a cold edge.', price: 6000000, icon: '⬛', rarity: 'sovereign' },
  { id: 'frame_solaris', type: 'profileFrame', name: 'Solaris Ring', desc: 'A ring of white fire.', price: 15000000, icon: '☀️', rarity: 'sovereign' },
  { id: 'frame_abyss', type: 'profileFrame', name: 'Abyss Ring', desc: 'Trench black with a slow pressure glow.', price: 35000000, icon: '🕳️', rarity: 'sovereign' },
  { id: 'frame_prism', type: 'profileFrame', name: 'Prism Ring', desc: 'Light split and sent round the edge.', price: 70000000, icon: '🔺', rarity: 'sovereign' },
  { id: 'frame_quasar', type: 'profileFrame', name: 'Quasar Ring', desc: 'A burning core on a turning band.', price: 140000000, icon: '💫', rarity: 'sovereign' },
  { id: 'frame_titan', type: 'profileFrame', name: 'Titan Ring', desc: 'Heavier than it has any right to be.', price: 450000000, icon: '🪐', rarity: 'sovereign' },
  { id: 'frame_zenith', type: 'profileFrame', name: 'Zenith Ring', desc: 'The top of the ladder, worn on the sleeve.', price: 800000000, icon: '🔝', rarity: 'sovereign' },
  { id: 'frame_infinity', type: 'profileFrame', name: 'Infinity Ring', desc: 'One and a half billion coins. It does not end.', price: 1500000000, icon: '♾️', rarity: 'sovereign' },

  // Card backs (Golf + Five Crowns)
  { id: 'cards_shark', type: 'cardBack', name: 'Shark Cards', desc: 'Face-down cards get a shark-themed back.', price: 5000, icon: '🦈' },
  { id: 'cards_turtle', type: 'cardBack', name: 'Turtle Cards', desc: 'Face-down cards get a turtle-shell back.', price: 250, icon: '🐢' },
  { id: 'cards_royal',   type: 'cardBack', name: 'Royal Cards',   desc: 'Purple velvet with a gold crown.',  price: 5000, icon: '👑' },
  { id: 'cards_flame',   type: 'cardBack', name: 'Flame Cards',   desc: 'Smouldering red and orange.',       price: 4000, icon: '🔥' },
  { id: 'cards_ocean',   type: 'cardBack', name: 'Ocean Cards',   desc: 'Deep blue with a rolling wave.',    price: 3000, icon: '🌊' },
  { id: 'cards_galaxy',  type: 'cardBack', name: 'Galaxy Cards',  desc: 'A swirl of deep space.',            price: 5000, icon: '🌌' },
  { id: 'cards_clover',  type: 'cardBack', name: 'Clover Cards',  desc: 'Lucky green with a four-leaf.',     price: 3000, icon: '🍀' },
  { id: 'cards_skull',   type: 'cardBack', name: 'Skull Cards',   desc: 'Bone white on charcoal.',           price: 4000, icon: '💀' },
  { id: 'cards_candy',   type: 'cardBack', name: 'Candy Cards',   desc: 'Sweet pink swirl.',                 price: 3000, icon: '🍬' },
  { id: 'cards_gold',    type: 'cardBack', name: 'Gold Cards',    desc: 'Pure high-roller gold leaf.',       price: 7500, icon: '🥇' },
  { id: 'cards_neon',    type: 'cardBack', name: 'Neon Cards',    desc: 'Black light and electric green.',   price: 4000, icon: '💚' },
  { id: 'cards_dice',    type: 'cardBack', name: 'Dice Cards',    desc: 'Casino felt with a lucky roll.',    price: 3000, icon: '🎲' },
  // Hole explosions (when the ball drops)
  { id: 'explode_fireworks', type: 'holeExplosion', name: 'Fireworks',     desc: 'A skyburst over the cup.',          price: 2000, icon: '🎆' },
  { id: 'explode_confetti',  type: 'holeExplosion', name: 'Confetti Pop',  desc: 'A shower of confetti.',             price: 2000, icon: '🎉' },
  { id: 'explode_geyser',    type: 'holeExplosion', name: 'Gold Geyser',   desc: 'The cup erupts in gold coins.',     price: 2000, icon: '💰' },
  { id: 'explode_volcano',   type: 'holeExplosion', name: 'Volcano',       desc: 'Lava blasts out of the hole.',      price: 3000, icon: '🌋' },
  { id: 'explode_blizzard',  type: 'holeExplosion', name: 'Blizzard',      desc: 'A flurry of ice and snow.',         price: 2500, icon: '❄️' },
  { id: 'explode_emerald',   type: 'holeExplosion', name: 'Emerald Burst', desc: 'A spray of green gemstones.',       price: 2500, icon: '💚' },
  { id: 'explode_bubbles',   type: 'holeExplosion', name: 'Bubble Pop',    desc: 'Soft bubbles drift up and away.',   price: 1500, icon: '🫧' },
  { id: 'explode_starfall',  type: 'holeExplosion', name: 'Starfall',      desc: 'A tall column of falling stars.',   price: 3000, icon: '⭐' },
  { id: 'explode_toxic',     type: 'holeExplosion', name: 'Toxic Spill',   desc: 'Radioactive ooze bubbles over.',    price: 2500, icon: '☢️' },
  { id: 'explode_petals',    type: 'holeExplosion', name: 'Petal Storm',   desc: 'Pink petals swirl into the air.',   price: 2000, icon: '🌸' },
  { id: 'explode_void',      type: 'holeExplosion', name: 'Void Rift',     desc: 'Deep purple energy tears open.',    price: 3500, icon: '🌌' },
  { id: 'explode_shockwave', type: 'holeExplosion', name: 'Shockwave',     desc: 'A wide, flat ring of white light.', price: 3000, icon: '💥' },
  { id: 'explode_jackpot',   type: 'holeExplosion', name: 'Jackpot Blast', desc: 'Diamonds and gold everywhere.',     price: 5000, icon: '💎' },
  // Word Hunt boards — the frame, the tiles, the letters, the selected tiles
  // and the drag line, all re-coloured. Word Hunt is played head-down on one
  // screen for ninety seconds at a stretch, so the board is the single most
  // LOOKED-AT surface in the app; it just never had anything to sell. The
  // colours themselves live in wordHunt/utils/boards.js — this is only the
  // price tag. Priced against card backs: same idea, one game rather than two.
  { id: 'board_dusk',     type: 'wordBoard', name: 'Dusk Board',      desc: 'Indigo frame, pale violet tiles.',        price: 1500, icon: '🌆' },
  { id: 'board_ocean',    type: 'wordBoard', name: 'Deep Water Board', desc: 'Cold blue with a cyan drag line.',       price: 1500, icon: '🌊' },
  { id: 'board_mint',     type: 'wordBoard', name: 'Mint Board',      desc: 'Clean teal on near-white tiles.',         price: 1500, icon: '🌿' },
  { id: 'board_rose',     type: 'wordBoard', name: 'Rose Quartz Board', desc: 'Soft pink, deep magenta picks.',        price: 2000, icon: '🌸' },
  { id: 'board_slate',    type: 'wordBoard', name: 'Slate Board',     desc: 'Cool grey stone. Quietly sharp.',         price: 2000, icon: '🪨' },
  { id: 'board_dune',     type: 'wordBoard', name: 'Dune Board',      desc: 'Warm sand with a burnt-orange pick.',     price: 2000, icon: '🏜️' },
  { id: 'board_cherry',   type: 'wordBoard', name: 'Cherry Board',    desc: 'Crisp red on white.',                     price: 2500, icon: '🍒' },
  { id: 'board_forest',   type: 'wordBoard', name: 'Deep Forest Board', desc: 'Dark pine with bright lime tiles.',     price: 2500, icon: '🌲' },
  { id: 'board_candy',    type: 'wordBoard', name: 'Candy Shop Board', desc: 'Pale magenta tiles, electric cyan pick.', price: 3000, icon: '🍬' },
  { id: 'board_sunset',   type: 'wordBoard', name: 'Sunset Board',    desc: 'Warm orange tiles, violet picks.',        price: 3000, icon: '🌅' },
  { id: 'board_ember',    type: 'wordBoard', name: 'Ember Board',     desc: 'Charcoal tiles glowing orange.',          price: 4000, icon: '🔥' },
  { id: 'board_midnight', type: 'wordBoard', name: 'Midnight Board',  desc: 'Near-black tiles under a violet glow.',   price: 4000, icon: '🌑' },
  { id: 'board_toxic',    type: 'wordBoard', name: 'Toxic Board',     desc: 'Acid lime letters on black.',             price: 5000, icon: '☢️' },
  { id: 'board_gold',     type: 'wordBoard', name: 'Gold Leaf Board', desc: 'Beaten gold tiles with a white pick.',    price: 12000, icon: '🥇' },
  { id: 'board_galaxy',   type: 'wordBoard', name: 'Galaxy Board',    desc: 'Deep space tiles, orchid drag line.',     price: 20000, icon: '🌌' },

  // Tags — one owner EVER, like Founder
  tag('tag_goober', 'Goober', 'One-of-a-kind tag. Only one player can ever own it.'),
  tag('tag_girlfriend', 'Girlfriend', 'One-of-a-kind tag. Only one player can ever own it.'),
  tag('tag_champ', 'Champ', 'One-of-a-kind tag. Only one player can ever own it.'),
  tag('tag_2nd', '2nd', 'One-of-a-kind tag. Only one player can ever own it.'),
  tag('tag_loser', 'Loser', 'One-of-a-kind tag. Only one player can ever own it.'),
  tag('tag_gambler', 'Gambler', 'One-of-a-kind tag. Only one player can ever own it.'),
  tag('tag_goat', 'GOAT', 'One-of-a-kind tag. Only one player can ever own it.'),
  tag('tag_rookie', 'Rookie', 'One-of-a-kind tag. Only one player can ever own it.'),
  tag('tag_menace', 'Menace', 'One-of-a-kind tag. Only one player can ever own it.'),
  tag('tag_legend', 'Legend', 'One-of-a-kind tag. Only one player can ever own it.'),
  tag('tag_sweaty', 'Sweaty', 'One-of-a-kind tag. Only one player can ever own it.'),
  tag('tag_lucky', 'Lucky', 'One-of-a-kind tag. Only one player can ever own it.'),
  tag('tag_bot', 'Bot', 'One-of-a-kind tag. Only one player can ever own it.'),
  tag('tag_tryhard', 'Tryhard', 'One-of-a-kind tag. Only one player can ever own it.'),
  tag('tag_clutch', 'Clutch', 'One-of-a-kind tag. Only one player can ever own it.'),
  tag('tag_whale', 'Whale', 'One-of-a-kind tag. Only one player can ever own it.'),
  // Retries — hold at most one (can't buy a 2nd while you own one, same as
  // everything else here), spent from that game's already-played screen to
  // replay today's round/run. One use per calendar day even if re-bought.
  { id: 'retry_daily_golf',  type: 'consumable', name: 'Golf Do-Over',   desc: "Replay today's Daily Golf round. One per day.",   price: 10000, icon: '🔁⛳' },
  { id: 'retry_daily_racer', type: 'consumable', name: 'Racer Do-Over',  desc: "Replay today's Daily Racer run. One per day.",   price: 10000, icon: '🔁🏁' },

  // Loot-box exclusives. They live in the same catalogue so equipping, the
  // inventory and every preview work with no special case — `lootOnly` is
  // what keeps them off the shelves. See utils/lootItems.js.
  ...LOOT_ITEMS,

  // The turtle's and the tiger's kit. Same shape as everything above, which is
  // the entire reason they are here rather than in a system of their own —
  // buying, dropping, refunding, trading and equipping all work untouched. The
  // only thing that is new about them is that they get DRAWN on an animal; see
  // utils/animalGear.js and components/gearArt.jsx.
  ...ANIMAL_GEAR,
];

export const TYPE_LABELS = {
  carSkin: 'Car Skins', golfBall: 'Golf Balls', golfTrail: 'Golf Trails',
  holeExplosion: 'Hole Explosions', cardBack: 'Card Backs', profileFrame: 'Profile Frames',
  profileBanner: 'Profile Banners', tag: 'Tags', consumable: 'Retries',
  wordBoard: 'Word Hunt Boards',
  turtleHat: 'Turtle Hats', turtleFace: 'Turtle Faces',
  turtleHeld: 'Turtle Weapons', turtleBody: 'Turtle Packs',
  tigerHat: 'Tiger Hats', tigerFace: 'Tiger Faces',
  tigerHeld: 'Tiger Weapons', tigerBody: 'Tiger Packs',
};

// Which user-doc date field a retry item's usage stamps — see spendRetryToken.
const RETRY_DATE_FIELD = { retry_daily_golf: 'lastGolfRetryDate', retry_daily_racer: 'lastRacerRetryDate' };

export const EQUIP_SLOTS = ['carSkin', 'golfBall', 'golfTrail', 'holeExplosion', 'cardBack', 'profileFrame', 'profileBanner', 'tag', 'wordBoard', ...GEAR_SLOTS];

/**
 * How rare an item is, read off its price.
 *
 * The catalogue already spanned 250 coins to 1,500,000 — a 6,000x range — but
 * nothing on screen said so, so a Mythic and a Common sat in the same list
 * looking like the same kind of thing with different numbers on them. Rarity
 * is only worth having if it's visible, so this puts a name on the ladder.
 *
 * Derived from price rather than stored per item, for two reasons: it can
 * never fall out of step with what something costs, and it covers the 81
 * cosmetics that predate the loot boxes and carry no `rarity` field at all.
 * The bands are drawn to agree exactly with the stored rarity of all 52
 * loot-box items — which is checked, not assumed.
 *
 * `tone` is a loot-box tone, so the chips reuse that palette; a Mythic reads
 * in Dark Matter's colours because it is that class of thing. ETERNAL sits
 * above it and has a tone of its own — there are exactly two of them and they
 * should not look like anything else in the list.
 */
/**
 * ── WHY THE TOP FOUR RUNGS CARRY NO BAND AT ALL ────────────────────────────
 *
 * This list used to be nine ascending price bands, and the four above Mythic
 * held SENTINEL numbers — `under: 1500001`, `1500002`, `4000000`, `Infinity` —
 * chosen only to sit out of the way of anything the price fallback could land
 * on. The comment above them said "Mythic is the top of what PRICE alone can
 * reach", and that sentence was NOT TRUE: `god` held `Infinity`, so any item
 * dearer than 4,000,000 fell straight through to GOD.
 *
 * Nothing was dearer than 4,000,000, so nothing ever did — until the deep end
 * arrived at five million to one and a half billion, and SIXTEEN BUYABLE
 * COSMETICS BECAME GOD RARITY. The God pair's own test caught it ("sits at the
 * top of the ladder, on its own"), which is the only reason it is not live:
 * the rarest thing in the game is the thing nothing else shares a rung with,
 * and a 5,000,000 banner anybody can buy had just joined it.
 *
 * So `setOnly` says it out loud instead of encoding it as a number nobody can
 * read. A set-only rung is reachable ONLY by an item carrying that rarity, and
 * the fallback walks PRICE_BANDS, which ends at Mythic with an open top. The
 * sentinels are gone; the sentence is now enforced rather than asserted.
 *
 * ORDER IS THE RARITY LADDER, not the price ladder, and the deep end is where
 * the two part company: Sovereign items cost up to 1.5 BILLION and Dark Matter
 * costs 1,500,000, yet Dark Matter is rarer — it comes out of a box at 1 in
 * 500 and cannot be bought at any price. `rankOf` in lootBox.js reads this
 * order, so putting Sovereign above Dark Matter would let the dearest thing in
 * the shop outrank the thing you cannot buy.
 */
export const RARITY_TIERS = [
  { id: 'common',     label: 'COMMON',      tone: 'common',     under: 3500 },
  { id: 'uncommon',   label: 'UNCOMMON',    tone: 'uncommon',   under: 10000 },
  { id: 'rare',       label: 'RARE',        tone: 'rare',       under: 25000 },
  { id: 'legendary',  label: 'LEGENDARY',   tone: 'legendary',  under: 125000 },
  { id: 'mythic',     label: 'MYTHIC',      tone: 'mythic',     under: Infinity },
  { id: 'sovereign',  label: 'SOVEREIGN',   tone: 'sovereign',  setOnly: true },
  { id: 'darkmatter', label: 'DARK MATTER', tone: 'darkmatter', setOnly: true },
  { id: 'eternal',    label: 'ETERNAL',     tone: 'eternal',    setOnly: true },
  { id: 'god',        label: 'GOD',         tone: 'god',        setOnly: true },
];

/** The rungs PRICE alone can reach. Ascending, open at the top, and the only
 *  thing `itemRarity` guesses from — see the note above. */
export const PRICE_BANDS = RARITY_TIERS.filter(t => !t.setOnly);

/** An item's rarity is now a PROPERTY, not a guess from its price. */
const RARITY_BY_ID = Object.fromEntries(RARITY_TIERS.map(t => [t.id, t]));

/**
 * What rarity an item reads as.
 *
 * Its OWN rarity wins when it has one. Price bands are the fallback, and only
 * for the cosmetics that predate the loot boxes and carry no rarity at all.
 *
 * It used to be price alone, and price alone is how Ouroboros ended up
 * describing itself as the rarest thing in the game: at 300,000 it was simply
 * the dearest thing the bands knew about. Four rarities now sit above it, and
 * none of them is distinguishable from the others by price — Dark Matter and
 * an ordinary Eternal item are both around 1,500,000, and they come out of
 * completely different boxes.
 */
export function itemRarity(item) {
  if (item?.rarity && RARITY_BY_ID[item.rarity]) return RARITY_BY_ID[item.rarity];
  const price = item?.price;
  if (!(price >= 0)) return null;
  return PRICE_BANDS.find(t => price < t.under);
}

export const itemById = (id) => SHOP_ITEMS.find(i => i.id === id) || null;

/** Buy an item: coins down by exactly the price, item appended to inventory —
 *  and for a unique tag, the global claim doc created in the same atomic
 *  batch. Throws on insufficient coins / already owned / tag taken. */
/**
 * Every tag this inventory holds — catalogue and custom alike.
 *
 * A custom tag's id is `customtag_<slug>`, which is why this is a function
 * rather than a list membership test: the ids are not known ahead of time.
 * That is also the one thing the security rule cannot do — it can check the
 * sixteen catalogue tags, but it has no way to pattern-match a list — so the
 * complete rule lives here and the rule enforces the part it can. Somebody
 * writing straight to Firestore could still end up holding a catalogue tag
 * alongside a custom one; they could not equip both, and it is worth being
 * plain about rather than implying a guarantee that isn't there.
 */
export function tagsHeld(inventory = []) {
  return inventory.filter(id => isTagId(id));
}

/** Catalogue tag or custom tag. */
export const isTagId = (id) =>
  UNIQUE_TAG_IDS.includes(id) || /^customtag_[a-z0-9]+$/.test(id || '');

export async function purchaseItem(uid, item) {
  // Guests browse the shop but hold no balance; the UI already blocks this,
  // and this is the backstop for any path that doesn't.
  if (isGuest()) throw new Error('Create an account to shop');
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  const data = snap.exists() ? snap.data() : {};
  const coins = typeof data.coins === 'number' ? data.coins : 100;
  const inventory = data.inventory || [];
  if (inventory.includes(item.id)) throw new Error('Already owned');
  if (coins < item.price) throw new Error('Not enough coins');
  // An item you have up for sale has left your inventory but is still yours —
  // see escrow.js. Buying it again spends the coins on a copy that collapses
  // into the escrowed one the moment the listing comes down.
  if ((await ownedIncludingListed(uid, inventory)).includes(item.id)) {
    throw new Error('You have that one up for sale — take the listing down to get it back.');
  }
  // One tag at a time — sell the one you're wearing before taking another.
  if (item.type === 'tag' && tagsHeld(inventory).length > 0) {
    throw new Error('You can only own one tag — sell your current one first');
  }

  const batch = writeBatch(db);
  batch.update(userRef, { coins: increment(-item.price), inventory: arrayUnion(item.id) });
  if (item.unique) {
    // Create-only rule + atomic batch: if someone claimed it first, this
    // whole purchase (coins included) fails.
    batch.set(doc(db, 'shopTags', item.id), { ownerUid: uid, claimedAt: Date.now() });
  }
  await batch.commit();
  // AFTER the commit, and the two lines below it were always the other way
  // round. The log recorded the spend BEFORE the batch was sent, so a purchase
  // the database refused still wrote "shop, −price" — and the comment three
  // lines up names a refusal that genuinely happens: somebody claiming a
  // unique tag first fails the whole purchase, coins included.
  //
  // The player kept their coins and the ledger said they had spent them, which
  // is a lie in the most damaging direction available. The balance audit
  // rebuilds a balance by adding its lines up, so it then reported that player
  // as holding MORE than they should by exactly the price — and the Fix button
  // next to that row sets a balance to what the ledger says. One tap and the
  // coins they still had for a thing they never bought were gone for real.
  // See resellTag and sellItemBack below, which both had it right.
  logCoins({ uid, source: 'shop', amount: -item.price, stake: item.price, detail: item.name });
}

/** Sell an owned unique tag back to the shop for a flat fee, releasing the
 *  claim doc so it's back up for grabs. Auto-unequips it first if worn. */
export async function resellTag(uid, item) {
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  const data = snap.exists() ? snap.data() : {};
  const inventory = data.inventory || [];
  if (!inventory.includes(item.id)) throw new Error('Not owned');
  const equipped = data.equipped || {};
  const nextEquipped = equipped.tag === item.id ? { ...equipped, tag: null } : equipped;

  const batch = writeBatch(db);
  batch.update(userRef, {
    coins: increment(TAG_RESELL_PRICE),
    inventory: arrayRemove(item.id),
    equipped: nextEquipped,
  });
  batch.delete(doc(db, 'shopTags', item.id));
  await batch.commit();
  logCoins({ uid, source: 'sellBack', amount: TAG_RESELL_PRICE, detail: `Sold ${item.name}` });
}

/**
 * Sell an ordinary owned item back to the shop for half what it cost.
 *
 * ── TAGS DO NOT COME THROUGH HERE ───────────────────────────────────────────
 *
 * A unique tag is 1-of-1 and its ownership lives in a claim document; selling
 * one has to DELETE that claim in the same batch or the tag is gone from the
 * shop for ever, owned by nobody. resellTag does that and is still the only
 * way a tag goes back. The security rule excludes tags from this path too, so
 * this check is the polite version of a refusal rather than the control.
 *
 * The write is one update, and it carries `equipped` because selling the frame
 * off your own head has to take it off in the same breath — a slot pointing at
 * something no longer owned renders a cosmetic the player does not have, and
 * the rule refuses the sale outright rather than allow it.
 */
export async function sellItemBack(uid, item) {
  if (isGuest()) throw new Error('Create an account to sell items');
  if (!uid || !item) throw new Error('Nothing to sell');
  if (isTagId(item.id)) throw new Error('Tags are sold back from the tag row');
  // The deep end is final-sale, and the rule refuses it outright — see
  // SELL_BACK_MAX_PRICE. Saying so beats a PERMISSION_DENIED the player has
  // no way to read, on the most expensive thing they own.
  if (!canSellBack(item)) throw new Error('This one is a final sale — it cannot be sold back');
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  const data = snap.exists() ? snap.data() : {};
  const inventory = data.inventory || [];
  if (!inventory.includes(item.id)) throw new Error('Not owned');

  // Clear every slot wearing it, not just the one it "belongs" to. A single
  // item id can only sit in one slot today, but a map that still points at a
  // sold item is exactly what the rule refuses, and finding that out from a
  // PERMISSION_DENIED is a bad way to learn it.
  const equipped = data.equipped || {};
  const nextEquipped = {};
  for (const [slot, id] of Object.entries(equipped)) {
    nextEquipped[slot] = id === item.id ? null : id;
  }

  const paid = sellBackPrice(item);
  await updateDoc(userRef, {
    coins: increment(paid),
    inventory: arrayRemove(item.id),
    equipped: nextEquipped,
  });
  logCoins({ uid, source: 'sellBack', amount: paid, detail: `Sold ${item.name}` });
  return paid;
}

/** Equip (or unequip with null) an owned item into its slot. */
export async function equipItem(uid, slot, itemId) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid), { [`equipped.${slot}`]: itemId ?? null });
  await batch.commit();
}

/** Live map of unique-tag claims: { [tagId]: ownerUid }. */
export function listenTagClaims(callback) {
  return onSnapshot(collection(db, 'shopTags'),
    snap => {
      const m = {};
      snap.docs.forEach(d => { m[d.id] = d.data().ownerUid; });
      callback(m);
    },
    (e) => { console.error('listenTagClaims failed — tags will show as unclaimed:', e); callback({}); });
}

/** One-shot fetch of a user's equipped cosmetics (games call this at boot). */
export async function fetchEquipped(uid) {
  try {
    if (!uid) return {};
    const snap = await getDoc(doc(db, 'users', uid));
    return (snap.exists() && snap.data().equipped) || {};
  } catch { return {}; }
}

/** One-shot fetch of a user's retry-token inventory + last-used dates (Daily
 *  Golf/Racer call this at boot to decide whether to offer a retry today). */
export async function fetchRetryState(uid) {
  try {
    if (!uid) return { inventory: [], lastGolfRetryDate: null, lastRacerRetryDate: null };
    const snap = await getDoc(doc(db, 'users', uid));
    const d = snap.exists() ? snap.data() : {};
    return {
      inventory: d.inventory || [],
      lastGolfRetryDate: d.lastGolfRetryDate || null,
      lastRacerRetryDate: d.lastRacerRetryDate || null,
    };
  } catch { return { inventory: [], lastGolfRetryDate: null, lastRacerRetryDate: null }; }
}

/** Spends a held retry token: removes it from inventory and stamps today's
 *  date on the matching per-game field, so a re-bought token can't be used
 *  twice in the same day. Throws if not owned or already used today. */
export async function spendRetryToken(uid, itemId, dateStr) {
  const dateField = RETRY_DATE_FIELD[itemId];
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  const data = snap.exists() ? snap.data() : {};
  const inventory = data.inventory || [];
  if (!inventory.includes(itemId)) throw new Error('Not owned');
  if (data[dateField] === dateStr) throw new Error('Already used today');

  const batch = writeBatch(db);
  batch.update(userRef, { inventory: arrayRemove(itemId), [dateField]: dateStr });
  await batch.commit();
}
