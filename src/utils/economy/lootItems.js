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
/** The Dark Matter pair. Its own rarity, and never on a shelf. */
const darkMatterPiece = (id, type, name, price, desc, icon) =>
  ({ ...loot('darkmatter')(id, type, name, price, desc, icon), lootOnly: true });

/**
 * The God pair — the top of the ladder, and the only two items with this
 * rarity. Never on a shelf, and out of every ordinary pool: they come from a
 * single place, the Eternal box, and nowhere else.
 */
const godPiece = (id, type, name, price, desc, icon) =>
  ({ ...loot('god')(id, type, name, price, desc, icon), lootOnly: true });

/** The two new box tiers' own rarities. Ordinary items in every other way —
 *  they rotate through the shop, refund as duplicates, and can be traded. */
const mythicLoot = loot('mythic');
const eternalLoot = loot('eternal');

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
  // ── THE EIGHT AT THE BOTTOM OF THE CURVE ──────────────────────────────────
  //
  // Priced 440–560, which looks arbitrary and is not: the Common box's median
  // roll is 563, and the pool takes items priced 75–100% of the roll, so the
  // window a typical open can actually pay from is roughly 422–563. NOTHING was
  // priced in it — the cheapest cosmetic was 800 — so every ordinary open fell
  // through to the widest band and picked from everything cheap, which is why
  // the three 250-coin turtle items took 56.5% of all opens between them.
  //
  // See the measurement in lootConcentration.test.js.
  common('car_cider',   'carSkin', 'Cider Press',   440,  'Pressed apple brown, faintly sweet.',    '🍎🏎️'),
  common('ball_pebble', 'golfBall', 'Pebble',       460,  'A stone off the path, near enough.',     '🪨'),
  common('trail_chalk', 'golfTrail', 'Chalk Trail', 470,  'A dry white line, like a touchline.',    '🥛'),
  common('car_fern',    'carSkin', 'Fern',          490,  'Shaded green, from under the trees.',    '🌿🏎️'),
  common('ball_clay',   'golfBall', 'Clay',         510,  'Fired earth, still a little rough.',     '🏺'),
  common('trail_soot',  'golfTrail', 'Soot Trail',  520,  'What is left after the fire.',           '🕯️'),
  common('car_dune',    'carSkin', 'Dunecrest',     540,  'Pale sand with the wind still in it.',   '🏜️🏎️'),
  common('ball_moss',   'golfBall', 'Moss',         560,  'Soft green over something older.',       '🍃'),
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
    'Gold and green, endlessly eating its own tail. The best a Legendary box has.', '🐍'),
  // ── THE TEN THE TIER WAS MISSING, AND WHY THEY START AT THE FLOOR ─────────
  //
  // The five above are the tier as it was, and between them they were reachable
  // by almost nobody. The Legendary box's skew is 48, so `r^48` is nil for
  // nearly every roll and the value lands ON the floor: the measured median was
  // 25,000 exactly and the 90th percentile only 31,365. The pool then takes
  // items priced 75–100% of that, floored at the box's own minimum — so the
  // window a typical open pays from was 25,000 to 25,000, and the only two
  // things in it were the Gold Ring and the Emerald Ring. Ordinary shop frames.
  //
  // Measured over 50,000 opens: those two took 90.6% of every Legendary box,
  // and only 4.3% paid an item marked legendary at all. Worse, once you owned
  // both — three opens, on average — 90.3% of opens were DUPLICATES, refunding
  // 25,000 against a 50,000 box. Not a bad run: the expected outcome.
  //
  // So five of these sit at exactly 25,000. That is the shape the Rare box
  // already proves works — four rares priced at exactly its 10,000 floor, and
  // no single one takes more than 7.2% of that box. The other five climb to
  // 33,000, inside the 90th percentile, so a good roll has somewhere to go.
  //
  // NONE OF THEM IS A FRAME OR A BANNER, and that is deliberate twice over.
  // Those two types are painted by rules in index.css, which every phone
  // downloads before it can draw the home screen — ten new ones would be paid
  // for by people who never open a box. And the drift test requires a legendary
  // frame or banner to ANIMATE, which is what marks the dear five out; adding
  // ten more animated rings at a seventh of the price would flatten exactly the
  // distinction the tier is built on. Balls, trails and cars are data in a lazy
  // chunk and cost the home screen nothing.
  legendary('trail_wildfire', 'golfTrail', 'Wildfire', 25000,
    'Pale gold at the head, going black behind it.', '🔥'),
  legendary('ball_thunderhead', 'golfBall', 'Thunderhead', 25000,
    'The colour of the sky ten minutes before it breaks.', '⛈️'),
  legendary('car_nightshade', 'carSkin', 'Nightshade', 25000,
    'Deep violet over black. Poisonous on purpose.', '🌑🏎️'),
  legendary('trail_glacierfall', 'golfTrail', 'Glacierfall', 25000,
    'White to meltwater blue to the deep underneath.', '🧊'),
  legendary('ball_emberglass', 'golfBall', 'Emberglass', 25000,
    'Glass pulled straight from the furnace.', '🫗'),
  legendary('car_stormfront', 'carSkin', 'Stormfront', 26000,
    'Slate grey with the lightning already in it.', '⚡🏎️'),
  legendary('trail_verdigris', 'golfTrail', 'Verdigris', 28000,
    'Old copper going green, drawn out behind you.', '🟢'),
  legendary('ball_moonstone', 'golfBall', 'Moonstone', 30000,
    'Pale blue with something moving under the surface.', '🌙'),
  legendary('car_bloodmoon', 'carSkin', 'Blood Moon', 32000,
    'Dark red, and it does not reflect much.', '🌕🏎️'),
  legendary('trail_solarwind', 'golfTrail', 'Solar Wind', 33000,
    'What the sun throws out and never gets back.', '☀️'),
];

/**
 * MYTHIC — the twenty-five that come out of the 250,000 box.
 *
 * Priced from 125,000 so the cheapest of them stands ON the box's floor. That
 * is not decoration: the pool for a roll is everything between the floor and
 * the roll, and the skew crowds rolls toward the floor, so a tier whose
 * cheapest item sits above its own floor spends most of its opens handing out
 * the tier BELOW. A Mythic box that mostly pays Legendary items is not a
 * Mythic box.
 */
export const MYTHIC_LOOT_ITEMS = [
  // Golf trails
  mythicLoot('trail_quasar',      'golfTrail', 'Quasar',        125000, 'A jet of light from something enormous and far away.', '🔭'),
  mythicLoot('trail_eclipse',     'golfTrail', 'Eclipse',       150000, 'A black disc with the corona burning around it.',      '🌑'),
  mythicLoot('trail_solstice',    'golfTrail', 'Solstice',      175000, 'The longest light of the year, drawn out behind you.', '🌅'),
  mythicLoot('trail_pulsar',      'golfTrail', 'Pulsar',        200000, 'Blue-white, and it beats.',                           '📡'),
  mythicLoot('trail_zenith',      'golfTrail', 'Zenith',        230000, 'Straight up, and nothing above it.',                  '🗻'),
  mythicLoot('trail_singularity', 'golfTrail', 'Singularity',   260000, 'Everything behind you, bending in.',                  '⚫'),
  // Golf balls
  mythicLoot('ball_quasar',    'golfBall', 'Quasar Core',   140000, 'Too bright to look at directly.',              '🔆'),
  mythicLoot('ball_meteor',    'golfBall', 'Meteor',        165000, 'Scorched on one side from the way in.',        '☄️'),
  mythicLoot('ball_helios',    'golfBall', 'Helios',        190000, 'A small sun, teed up.',                        '🌞'),
  mythicLoot('ball_titan',     'golfBall', 'Titan',         220000, 'Orange haze over a frozen sea.',               '🪐'),
  mythicLoot('ball_pulsar',    'golfBall', 'Pulsar',        250000, 'It keeps time better than you do.',            '⏱️'),
  mythicLoot('ball_oblivion',  'golfBall', 'Oblivion',      290000, 'Matte black. It gives nothing back.',          '🕳️'),
  // Hole explosions
  mythicLoot('explode_quasar',    'holeExplosion', 'Quasar Burst',  155000, 'A column of light out of the cup.',        '🔆'),
  mythicLoot('explode_meteor',    'holeExplosion', 'Meteor Shower', 185000, 'The sky falls in, briefly.',               '☄️'),
  mythicLoot('explode_starstorm', 'holeExplosion', 'Star Storm',    215000, 'Every star at once, then none.',           '🌠'),
  mythicLoot('explode_cataclysm', 'holeExplosion', 'Cataclysm',     245000, 'Rather more than the hole deserved.',      '🌋'),
  // Car skins
  mythicLoot('car_quasar',      'carSkin', 'Quasar',       320000, 'White-violet, and it hums at rest.',        '🔭🏎️'),
  mythicLoot('car_eclipse',     'carSkin', 'Eclipse',      380000, 'Black body, corona-gold edges.',            '🌑🏎️'),
  mythicLoot('car_titan',       'carSkin', 'Titan',        440000, 'Orange haze over dark methane blue.',       '🪐🏎️'),
  mythicLoot('car_helios',      'carSkin', 'Helios',       500000, 'Solar gold, too bright for the pit lane.',  '🌞🏎️'),
  mythicLoot('car_singularity', 'carSkin', 'Singularity',  560000, 'Light goes in. Nothing comes out.',         '⚫🏎️'),
  // Profile banners
  mythicLoot('banner_horizon', 'profileBanner', 'Event Horizon', 640000, 'The last light before the fall, stretched across your row.', '🌌'),
  mythicLoot('banner_cascade', 'profileBanner', 'Star Cascade',  760000, 'A slow rain of stars behind your name.',                     '🌠'),
  // Profile frames
  mythicLoot('frame_halo',  'profileFrame', 'Halo',    820000, 'A ring of solar fire, turning slowly.',              '🌞'),
  mythicLoot('frame_orbit', 'profileFrame', 'Orbital', 900000, 'Three bodies going round you, and never touching.',  '🪐'),
  // ── SIX MORE ON THE FLOOR, AND FOUR JUST ABOVE IT ────────────────────────
  //
  // The note at the top of this list has the right instinct — price the
  // cheapest mythic ON the box's floor, or the box spends its opens paying the
  // tier below. It worked, and then it went one step too far: Quasar was the
  // ONLY item at 125,000, so it became the only thing the median roll could
  // buy. Measured over 50,000 opens, Quasar alone took 67.2% of every Mythic
  // box, and a player who owns it takes a duplicate 64.8% of the time —
  // 125,000 back against a 250,000 box.
  //
  // The floor was never the problem. Being alone on it was. Six items share it
  // now, so the median roll picks between seven rather than one, and four more
  // sit between 132,000 and 160,000 for the rolls that clear it.
  mythicLoot('trail_starfall',  'golfTrail', 'Starfall',    125000, 'Everything above you, coming down at once.',    '💫'),
  mythicLoot('ball_nova',       'golfBall', 'Nova',         125000, 'A star at the exact moment it gives up.',        '🌟'),
  mythicLoot('car_corona',      'carSkin', 'Corona',        125000, 'The part of the sun you can only see in shadow.', '🌞🏎️'),
  mythicLoot('trail_voidlight', 'golfTrail', 'Voidlight',   125000, 'Light with nothing behind it.',                  '🕳️'),
  mythicLoot('ball_perihelion', 'golfBall', 'Perihelion',   125000, 'The closest it ever gets before it turns away.',  '☄️'),
  mythicLoot('car_umbra',       'carSkin', 'Umbra',         125000, 'The dark middle of a shadow, moving fast.',      '🌑🏎️'),
  mythicLoot('trail_lodestar',  'golfTrail', 'Lodestar',    132000, 'The one they steered by.',                       '🧭'),
  mythicLoot('ball_ionstorm',   'golfBall', 'Ion Storm',    140000, 'Charged, and audible from a distance.',          '⚡'),
  mythicLoot('car_penumbra',    'carSkin', 'Penumbra',      150000, 'The soft edge, where the light gives out.',      '🌘🏎️'),
  mythicLoot('trail_magnetar',  'golfTrail', 'Magnetar',    160000, 'A field strong enough to be a problem.',         '🧲'),
];

/**
 * ETERNAL — the twenty-five out of the 1,500,000 box.
 *
 * Same reasoning on the floor as Mythic: the cheapest sits at 750,000, on the
 * box's own floor, so an Eternal box hands out Eternal things rather than
 * whatever the tier below happens to have lying at that price.
 */
export const ETERNAL_LOOT_ITEMS = [
  // Golf trails
  eternalLoot('trail_aeon',      'golfTrail', 'Aeon',       750000,  'Slow gold. It was here before you.',           '⌛'),
  eternalLoot('trail_empyrean',  'golfTrail', 'Empyrean',   880000,  'The high air, where the light comes from.',    '🕊️'),
  eternalLoot('trail_seraph',    'golfTrail', 'Seraphim',   1000000, 'Six wings of white fire.',                     '😇'),
  eternalLoot('trail_covenant',  'golfTrail', 'Covenant',   1150000, 'A promise, in seven colours.',                 '🌈'),
  eternalLoot('trail_judgement', 'golfTrail', 'Judgement',  1300000, 'It arrives all at once.',                      '⚖️'),
  eternalLoot('trail_infinity',  'golfTrail', 'Infinity',   1500000, 'It does not end. That is the whole trick.',    '♾️'),
  // Golf balls
  eternalLoot('ball_aeon',      'golfBall', 'Aeon',        800000,  'Older than the course.',                    '⌛'),
  eternalLoot('ball_ambrosia',  'golfBall', 'Ambrosia',    950000,  'Gold, and faintly sweet.',                  '🍯'),
  eternalLoot('ball_seraph',    'golfBall', 'Seraphim',    1100000, 'White fire, cupped in your hand.',          '😇'),
  eternalLoot('ball_olympus',   'golfBall', 'Olympus',     1250000, 'Cloud-marbled marble.',                     '🏛️'),
  eternalLoot('ball_ascension', 'golfBall', 'Ascension',   1400000, 'It would rather go up.',                    '🕊️'),
  eternalLoot('ball_eternity',  'golfBall', 'Eternity',    1600000, 'You will run out before it does.',          '♾️'),
  // Hole explosions
  eternalLoot('explode_ascension', 'holeExplosion', 'Ascension',  850000,  'The ball does not come back down.',   '🕊️'),
  eternalLoot('explode_judgement', 'holeExplosion', 'Judgement',  1050000, 'A pillar of light, and silence.',     '⚖️'),
  eternalLoot('explode_rapture',   'holeExplosion', 'Rapture',    1250000, 'Everything nearby leaves at once.',   '✨'),
  eternalLoot('explode_genesis',   'holeExplosion', 'Genesis',    1450000, 'A small universe, briefly.',          '🌌'),
  // Car skins
  eternalLoot('car_aeon',      'carSkin', 'Aeon',       1700000, 'Gold that predates the sport.',            '⌛🏎️'),
  eternalLoot('car_empyrean',  'carSkin', 'Empyrean',   1900000, 'White and impossible blue.',               '🕊️🏎️'),
  eternalLoot('car_olympus',   'carSkin', 'Olympus',    2100000, 'Marble and laurel, doing 200.',            '🏛️🏎️'),
  eternalLoot('car_seraph',    'carSkin', 'Seraphim',   2350000, 'Six wings, folded into a chassis.',        '😇🏎️'),
  eternalLoot('car_eternity',  'carSkin', 'Eternity',   2600000, 'The last car anyone will need.',           '♾️🏎️'),
  // Profile banners
  eternalLoot('banner_empyrean', 'profileBanner', 'Empyrean',  2200000, 'The high air behind your name, lit from above.', '🕊️'),
  eternalLoot('banner_olympus',  'profileBanner', 'Olympus',   2500000, 'Cloud, marble and a long gold dawn.',            '🏛️'),
  // Profile frames
  eternalLoot('frame_laurel',   'profileFrame', 'Laurel',    2750000, 'Gold laurel, grown around you.',       '🏛️'),
  eternalLoot('frame_seraphim', 'profileFrame', 'Seraphim',  3000000, 'Six wings of white fire, turning.',    '😇'),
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
  darkMatterPiece('frame_darkmatter', 'profileFrame', 'Dark Matter Ring', 1500000,
    'Living violet plasma with embers burning through it. Half of a set only a Legendary box gives up.', '🌌'),
  darkMatterPiece('banner_darkmatter', 'profileBanner', 'Dark Matter Banner', 1500000,
    'The same storm, stretched the whole width of your row. The other half.', '🌌'),
];

/** Both pieces, in the order they're granted. */
export const DARK_MATTER_IDS = DARK_MATTER_ITEMS.map(i => i.id);
/** What the set is worth, and what makes it the dearest thing in the game. */
export const DARK_MATTER_VALUE = DARK_MATTER_ITEMS.reduce((n, i) => n + i.price, 0);

/**
 * THE GOD SET — two pieces, and the rarest thing in the game. Nothing above
 * it, and nothing else will ever carry this rarity.
 *
 * WHY THE IDS STILL SAY "eternal"
 *
 * These shipped as the Eternal Ring and Eternal Banner. "Eternal" is now the
 * name of a whole 25-item tier with its own box, so the pair was renamed to
 * God — but an item's id is what an inventory stores, what the CSS keys off
 * and what the security rules name, so changing it would strand anyone
 * holding one and rename it in three places that must agree. The id is
 * internal; the name is what anybody sees. It stays.
 *
 * It comes from ONE place: the Eternal box, at GOD_CHANCE. It has no price in
 * the rules' purchase table, so "not for sale, at any price, ever" is true
 * rather than merely intended, and it cannot drop twice — see isValidGodDrop
 * in firestore.rules.
 */
export const GOD_ITEMS = [
  godPiece('frame_eternal', 'profileFrame', 'God Ring', 5000000,
    'A thunderhead turning around your avatar, lit from inside by forked lightning. '
    + 'Half of the rarest thing in the game — there is nothing above this.', '⚡'),
  godPiece('banner_eternal', 'profileBanner', 'God Banner', 5000000,
    'The same storm across your whole row — cloud, arcing bolts and gold light breaking through. '
    + 'The other half of the rarest thing in the game.', '⚡'),
];

export const GOD_IDS = GOD_ITEMS.map(i => i.id);
/** What the set is worth. Nothing else in the game comes close. */
export const GOD_VALUE = GOD_ITEMS.reduce((n, i) => n + i.price, 0);

export const LOOT_ITEMS = [
  ...COMMON_LOOT_ITEMS, ...RARE_LOOT_ITEMS, ...LEGENDARY_LOOT_ITEMS,
  ...MYTHIC_LOOT_ITEMS, ...DARK_MATTER_ITEMS, ...ETERNAL_LOOT_ITEMS, ...GOD_ITEMS,
];

/** How many of each rarity there should be — pinned so a stray edit shows up. */
export const LOOT_RARITY_COUNTS = {
  common: 38, rare: 15, legendary: 15, mythic: 35, darkmatter: 2, eternal: 25, god: 2,
};

/** Rarest first. The one place the ladder is written down, so nothing has to
 *  infer it from prices — which is how Ouroboros ended up calling itself the
 *  rarest thing in the game while four rarities sat above it. */
export const LOOT_RARITY_ORDER = ['god', 'eternal', 'darkmatter', 'mythic', 'legendary', 'rare', 'common'];

export const isLootOnly = (item) => !!item?.lootOnly;
export const isDarkMatter = (item) => item?.rarity === 'darkmatter';
export const isEternal = (item) => item?.rarity === 'eternal';
export const isGod = (item) => item?.rarity === 'god';
