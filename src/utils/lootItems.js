/**
 * lootItems.js — the 50 cosmetics that arrived with the loot boxes.
 *
 * These are appended to SHOP_ITEMS like anything else, so equipping, the
 * inventory, the previews and the duplicate refund all work with no special
 * cases. `rarity` is the tier of box they tend to drop from, and it drives
 * how an admin sees them grouped.
 *
 * They are NOT permanently box-only any more: the shop is a daily rotation
 * (see dailyShop.js) and these take their turn on its shelves like
 * everything else. Only the Dark Matter pair is barred from it for good.
 *
 * PRICES ARE REACHABILITY, NOT JUST VALUE
 *
 * A box rolls a value and then picks an item priced between 60% and 100% of
 * it (see lootItemPool), so an item only ever drops if its price sits where
 * that tier's rolls actually land. The skews crowd rolls toward each tier's
 * floor, so these are priced near the floor of the tier they belong to:
 * common around 800–4,000, rare 10,000–24,000, legendary 26,000 upward —
 * with the two dearest legendaries deliberately out at the far end of the
 * curve, where only a few percent of boxes ever reach.
 *
 * A price is also what a duplicate refunds, which is the other reason they
 * climb with rarity.
 *
 * EVERY ITEM NEEDS ITS LOOK WIRING UP
 *
 * Nothing here renders on its own:
 *   carSkin       → CAR_SKINS in dailyRacer/DailyRacerScene.jsx
 *   golfBall      → BALL_SKIN_COLORS / BALL_SKIN_TEXTURES in scene/ballTexture.js
 *   golfTrail     → TRAIL_COLORS or TRAIL_GRADIENTS in scene/trailColors.js
 *   profileFrame  → a .pa-{id} rule in index.css
 *   profileBanner → a .pb-{id} rule in index.css
 * A drift test fails if any of those is missing, because the item would
 * otherwise drop looking like nothing at all.
 */

/**
 * `lootOnly` means NEVER in the shop, at any price, on any day — not merely
 * "not on today's shelf". Since the shop became a daily rotation these fifty
 * take their turn on it like everything else; the flag is now carried by the
 * Dark Matter pair alone, because being able to simply buy the rarest set in
 * the game on the right morning would end what makes it rare.
 */
const loot = (rarity) => (id, type, name, price, desc, icon) =>
  ({ id, type, name, price, desc, icon, rarity });

const common = loot('common');
const rare = loot('rare');
const legendary = loot('legendary');
const mythic = (id, type, name, price, desc, icon) =>
  ({ ...loot('darkmatter')(id, type, name, price, desc, icon), lootOnly: true });

/** Above mythic. One rarity, two pieces, and nothing else will ever have it. */
const eternal = (id, type, name, price, desc, icon) =>
  ({ ...loot('eternal')(id, type, name, price, desc, icon), lootOnly: true });

/**
 * 30 commons — the everyday drops. Recognisable, flat colours; the kind of
 * thing you're pleased to see once.
 */
export const COMMON_LOOT_ITEMS = [
  // Car skins
  common('car_rust',    'carSkin', 'Rustbucket',    800,  'Held together by paint and optimism.',   '🛞🏎️'),
  common('car_slate',   'carSkin', 'Slate Runner',  1000, 'Plain grey, quietly quick.',             '🪨🏎️'),
  common('car_mint',    'carSkin', 'Mint Condition', 1200, 'Pale mint over deep green.',            '🌿🏎️'),
  common('car_sand',    'carSkin', 'Dune Drifter',  1200, 'Desert tan with a sun-bleached stripe.', '🏜️🏎️'),
  common('car_lime',    'carSkin', 'Lime Fizz',     1400, 'Sharp lime, fizzing at the edges.',      '🍋🏎️'),
  common('car_cherry',  'carSkin', 'Cherry Bomb',   1500, 'Bright red and completely unsubtle.',    '🍒🏎️'),
  common('car_ink',     'carSkin', 'Inkwell',       1800, 'Midnight navy with an indigo streak.',   '🖋️🏎️'),
  common('car_frost',   'carSkin', 'Frostbite',     2000, 'Pale ice over deep winter blue.',        '🥶🏎️'),
  common('car_copper',  'carSkin', 'Copperhead',    2200, 'Beaten copper with a gold stripe.',      '🥉🏎️'),
  common('car_ember',   'carSkin', 'Emberglow',     2400, 'Dark red, still warm from the forge.',   '🔥🏎️'),
  // Golf balls
  common('ball_moon',   'golfBall', 'Moon Rock',    900,  'Dusty grey, lightly cratered.',          '🌕'),
  common('ball_slate',  'golfBall', 'Graphite',     900,  'Matte pencil-lead grey.',                '✏️'),
  common('ball_coral',  'golfBall', 'Coral',        1000, 'Warm reef pink.',                        '🪸'),
  common('ball_jade',   'golfBall', 'Jade',         1100, 'Polished green stone.',                  '🟩'),
  common('ball_plum',   'golfBall', 'Plum',         1200, 'Deep bruised purple.',                   '🫐'),
  common('ball_lava',   'golfBall', 'Lava Core',    1300, 'Molten orange, best not held.',          '🌋'),
  common('ball_honey',  'golfBall', 'Honeycomb',    1400, 'Warm amber gold.',                       '🍯'),
  common('ball_abyss',  'golfBall', 'Abyss',        1600, 'So dark it looks like a hole.',          '🕳️'),
  // Trails
  common('trail_ember', 'golfTrail', 'Ember Trail', 1000, 'A warm orange streak.',                  '🟠'),
  common('trail_mint',  'golfTrail', 'Mint Trail',  1000, 'Cool pale green.',                       '🌱'),
  common('trail_plum',  'golfTrail', 'Plum Trail',  1000, 'Soft violet.',                           '🍇'),
  common('trail_sand',  'golfTrail', 'Dust Trail',  1200, 'A puff of desert dust.',                 '🏜️'),
  common('trail_blood', 'golfTrail', 'Crimson Trail', 1400, 'Deep, serious red.',                   '🩸'),
  common('trail_sea',   'golfTrail', 'Seafoam Trail', 2000, 'Fades white → cyan → deep sea.',       '🌊'),
  common('trail_dusk',  'golfTrail', 'Dusk Trail',  2400, 'Fades gold → pink → night.',             '🌆'),
  // Banners
  common('banner_slate', 'profileBanner', 'Slate',       1500, 'Cool grey stone under your name.',  '🪨'),
  common('banner_moss',  'profileBanner', 'Mossbank',    1800, 'Damp green, quietly growing.',      '🌿'),
  common('banner_clay',  'profileBanner', 'Terracotta',  2000, 'Warm baked earth.',                 '🏺'),
  common('banner_dusk',  'profileBanner', 'Dusk',        2600, 'The last of the light.',            '🌆'),
  common('banner_tide',  'profileBanner', 'Tide',        3000, 'Slow water rolling across the row.', '🌊'),
];

/**
 * 15 rares — richer colours and the first gradients and rings. Priced from
 * the Rare box's floor upward, so the cheapest are the ones you'll actually
 * see and the dearest need a good roll.
 */
export const RARE_LOOT_ITEMS = [
  rare('car_chrome',   'carSkin', 'Chrome Mirage', 10000, 'Mirror-polished, hard to look at directly.', '🪞🏎️'),
  rare('car_venom',    'carSkin', 'Venom',         12000, 'Acid green over gunmetal.',                  '🐍🏎️'),
  rare('car_magma',    'carSkin', 'Magma Flow',    16000, 'Black crust cracked with molten orange.',    '🌋🏎️'),
  rare('ball_aurora',  'golfBall', 'Aurora Ball',  10000, 'Green and violet drifting over the surface.', '🌌'),
  rare('ball_obsidian', 'golfBall', 'Obsidian',    11000, 'Volcanic glass with a hard shine.',          '⬛'),
  rare('ball_prism',   'golfBall', 'Prism Ball',   14000, 'Splits the light as it rolls.',              '🔮'),
  rare('trail_aurora', 'golfTrail', 'Aurora Trail', 10000, 'Fades green → violet → deep space.',        '🌌'),
  rare('trail_venom',  'golfTrail', 'Venom Trail',  12000, 'Fades acid green → toxic yellow → black.',  '🐍'),
  rare('trail_starlight', 'golfTrail', 'Starlight Trail', 15000, 'Fades white-hot → gold → indigo.',    '✨'),
  rare('frame_copper', 'profileFrame', 'Copper Ring', 10000, 'Hammered copper with a warm sheen.',      '🥉'),
  rare('frame_amethyst', 'profileFrame', 'Amethyst Ring', 13000, 'Cut violet stone, faintly lit.',      '💜'),
  rare('frame_storm',  'profileFrame', 'Storm Ring',  18000, 'Thunderhead grey, lit from within.',      '⛈️'),
  rare('banner_nebula', 'profileBanner', 'Nebula',    10000, 'Dust and light, very far away.',          '🌌'),
  rare('banner_magma',  'profileBanner', 'Magma',     14000, 'Cracked black over a molten seam.',       '🌋'),
  rare('banner_circuit', 'profileBanner', 'Circuit',  20000, 'Traces of light running under the name.', '🔌'),
];

/**
 * 5 legendaries — all of them move. These are the only items in the app that
 * animate on their own, which is the point: you should be able to tell one
 * across a leaderboard without reading anything.
 *
 * The last two sit far enough up the price curve that only a few percent of
 * Legendary boxes ever roll high enough to offer them.
 */
export const LEGENDARY_LOOT_ITEMS = [
  legendary('frame_eclipse', 'profileFrame', 'Eclipse Ring', 35000,
    'A black ring with a corona that turns forever.', '🌑'),
  legendary('car_phantom', 'carSkin', 'Phantom', 55000,
    'Barely there. Violet where the light catches it.', '👻🏎️'),
  legendary('ball_supernova', 'golfBall', 'Supernova', 85000,
    'A star mid-collapse, somehow teed up.', '💥'),
  legendary('banner_voidfire', 'profileBanner', 'Voidfire', 160000,
    'Cold fire crawling the length of your row.', '🔮'),
  legendary('frame_ouroboros', 'profileFrame', 'Ouroboros', 300000,
    'Gold and green, endlessly eating its own tail. The rarest thing in the game.', '🐍'),
];

/**
 * DARK MATTER — the two-piece set, and the rarest thing in the game.
 *
 * It is not a reward the value roll can produce. Every other drop is "roll a
 * number, find an item worth about that much"; this one is a separate coin
 * flip on a Legendary box at DARK_MATTER_CHANCE, and when it comes up you
 * get BOTH pieces at once. The set is valued at 3,000,000 — three times the
 * highest a box can roll — so it could never have come out of the ordinary
 * path anyway, which is a useful second lock: priced above every possible
 * roll, lootItemPool can't offer it even if the explicit exclusion were
 * removed.
 *
 * It cannot drop for someone who already owns it. That is what keeps it a
 * trophy rather than a faucet: a duplicate refunds an item's price, and
 * 1,500,000 coins out of a 50,000 box would be the end of the economy.
 */
export const DARK_MATTER_ITEMS = [
  mythic('frame_darkmatter', 'profileFrame', 'Dark Matter Ring', 1500000,
    'Living violet plasma with embers burning through it. Half of the rarest set in the game.', '🌌'),
  mythic('banner_darkmatter', 'profileBanner', 'Dark Matter Banner', 1500000,
    'The same storm, stretched the whole width of your row. The other half.', '🌌'),
];

/** Both pieces, in the order they're granted. */
export const DARK_MATTER_IDS = DARK_MATTER_ITEMS.map(i => i.id);
/** What the set is worth, and what makes it the dearest thing in the game. */
export const DARK_MATTER_VALUE = DARK_MATTER_ITEMS.reduce((n, i) => n + i.price, 0);

/**
 * ETERNAL — the storm. Two pieces, one gift, and the rarest thing in the game
 * by a distance.
 *
 * Dark Matter is 1 in 500 Legendary boxes. This is 1 in 10,000 of the same
 * box, which at 50,000 coins a go is half a billion coins of expected spend
 * for the pair. That is not a number anyone reaches by grinding; it is a
 * number that means a handful of people will ever hold this, and everyone
 * else will have seen it on somebody's row.
 *
 * Like Dark Matter it can't be bought, can't be sold, and can't drop twice —
 * see isValidEternalDrop in firestore.rules. It has no price in the rules'
 * purchase table at all, which is what makes "only from a Legendary box"
 * true rather than merely intended.
 */
export const ETERNAL_ITEMS = [
  eternal('frame_eternal', 'profileFrame', 'Eternal Ring', 5000000,
    'A thunderhead turning around your avatar, lit from inside by forked lightning. '
    + 'Half of the rarest thing in the game.', '⚡'),
  eternal('banner_eternal', 'profileBanner', 'Eternal Banner', 5000000,
    'The same storm across your whole row — cloud, arcing bolts and gold light breaking through. '
    + 'The other half.', '⚡'),
];

export const ETERNAL_IDS = ETERNAL_ITEMS.map(i => i.id);
/** What the set is worth. Nothing else in the game comes close. */
export const ETERNAL_VALUE = ETERNAL_ITEMS.reduce((n, i) => n + i.price, 0);

export const LOOT_ITEMS = [
  ...COMMON_LOOT_ITEMS, ...RARE_LOOT_ITEMS, ...LEGENDARY_LOOT_ITEMS,
  ...DARK_MATTER_ITEMS, ...ETERNAL_ITEMS,
];

/** How many of each rarity there should be — pinned so a stray edit shows up. */
export const LOOT_RARITY_COUNTS = { common: 30, rare: 15, legendary: 5, darkmatter: 2, eternal: 2 };

export const isLootOnly = (item) => !!item?.lootOnly;
export const isDarkMatter = (item) => item?.rarity === 'darkmatter';
export const isEternal = (item) => item?.rarity === 'eternal';
