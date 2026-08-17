/**
 * animalGear.js — a hundred pieces of kit for the turtle and the tiger.
 *
 * WHY THESE ARE ORDINARY SHOP ITEMS AND NOT A NEW SYSTEM.
 *
 * The game already has a cosmetics economy: a catalogue, an inventory, a daily
 * shop rotation, loot boxes with rarity tiers, duplicate refunds, a
 * marketplace, and a security rule that refuses to equip anything you do not
 * own. Every one of those would have had to be rebuilt, or special-cased, for a
 * parallel "animal gear" system — and the special cases are where the bugs
 * live. So these are shaped exactly like the loot-box cosmetics in lootItems.js
 * and appended to the same SHOP_ITEMS array. Buying, dropping, refunding,
 * trading and equipping all work because nothing about them is new.
 *
 * What IS new is that a cosmetic now has to be DRAWN on an animal rather than
 * being a colour on a car or a CSS class behind a name. That is the `slot` and
 * `shape` pair, and the art lives in components/gearArt.jsx.
 *
 * TYPES ARE EQUIP SLOTS, and there are eight of them: four on each animal.
 *
 *   turtleHat  turtleFace  turtleHeld  turtleBody
 *   tigerHat   tigerFace   tigerHeld   tigerBody
 *
 * Four rather than one because a shotgun and a top hat are not alternatives —
 * the whole appeal is the combination, and one slot per animal would have made
 * every purchase a replacement for the last. Four rather than eight because
 * every slot costs a clause in the equip rule, which shares Firestore's
 * thousand-expression budget with the rest of the user document.
 *
 * NOT FOUND ON THE ROAD. The turtle already has nine rare looks that quests
 * turn up (see turtleRewards.js) and those stay exactly as they are — found,
 * not bought, and worth having for that reason. These are the other half:
 * bought or dropped, and never a quest reward. Two ways to get a look, and
 * neither devalues the other.
 *
 * PRICES ARE RARITY, and the two must agree. `itemRarity` in shop.js prefers an
 * item's own `rarity` field but falls back to price bands, and a test holds
 * every item here to landing inside the band its stored rarity names — an item
 * that says RARE while costing a common's money would read as one thing in the
 * shop and another in the inventory. The bands: common under 3,500, uncommon
 * under 10,000, rare under 25,000, legendary under 125,000, mythic above.
 */

/**
 * The palettes. Named rather than inlined because a colour scheme is the thing
 * most likely to be reused across a hat and the cape that matches it, and
 * because four hex codes repeated ninety times is where typos go to hide.
 */
const PAL = {
  straw:    { main: '#e0c483', dark: '#9c7a3c', light: '#f5e2b4', accent: '#b98f45' },
  teal:     { main: '#2f8f8f', dark: '#175353', light: '#7fd4d4', accent: '#ffd76e' },
  navy:     { main: '#2b3d63', dark: '#141f38', light: '#6d85b8', accent: '#e0c483' },
  crimson:  { main: '#b8322f', dark: '#6d1715', light: '#f08a7a', accent: '#f2d16b' },
  bronze:   { main: '#b07c3a', dark: '#66421a', light: '#e8bf7e', accent: '#f4dd9a' },
  ink:      { main: '#232733', dark: '#0d0f16', light: '#5a6274', accent: '#c9a227' },
  bone:     { main: '#f0ead8', dark: '#a89f86', light: '#ffffff', accent: '#d9cdae' },
  moss:     { main: '#4f7a3a', dark: '#2a441c', light: '#8fbf6e', accent: '#e7c65a' },
  gold:     { main: '#e6b422', dark: '#8a6410', light: '#ffe89a', accent: '#fff6cf' },
  iron:     { main: '#8d98a6', dark: '#4a525e', light: '#d3dae2', accent: '#c8532e' },
  copper:   { main: '#b5642c', dark: '#6a3413', light: '#e6a05a', accent: '#ffd9a0' },
  cyan:     { main: '#3fc7e0', dark: '#186b7c', light: '#b6f0fa', accent: '#ffffff' },
  violet:   { main: '#7b4fd0', dark: '#3c2073', light: '#c0a4f5', accent: '#ffd76e' },
  coral:    { main: '#f07a67', dark: '#9c3a2c', light: '#ffc0b3', accent: '#fff0d6' },
  ember:    { main: '#e2622a', dark: '#8a2e0c', light: '#ffb27a', accent: '#ffe08a' },
  jade:     { main: '#2fa06a', dark: '#155838', light: '#88dcb0', accent: '#f2e6a0' },
  ash:      { main: '#6f6f78', dark: '#3a3a41', light: '#b3b3bc', accent: '#e0e0e6' },
  void:     { main: '#2a1e40', dark: '#120b20', light: '#6f57a8', accent: '#c86bff' },
  blood:    { main: '#7d1d1d', dark: '#3f0c0c', light: '#c65252', accent: '#ffcf5c' },
  snow:     { main: '#e9f2f8', dark: '#96aebe', light: '#ffffff', accent: '#79c8e8' },
  storm:    { main: '#4a5f86', dark: '#22304a', light: '#93aad4', accent: '#ffe36b' },
  sun:      { main: '#f2a63b', dark: '#9c5c10', light: '#ffd894', accent: '#fff3cd' },
};

/**
 * One item. `type` is the equip slot the shop and the rules know about; `slot`
 * is which family of art it is, and `shape` is the drawing.
 */
const gear = (type, slot) => (rarity) =>
  (id, shape, name, price, desc, icon, pal) =>
    ({ id, type, slot, shape, name, price, desc, icon, rarity, palette: PAL[pal] });

const tHat = gear('turtleHat', 'hat');
const tFace = gear('turtleFace', 'face');
const tHeld = gear('turtleHeld', 'held');
const tBody = gear('turtleBody', 'body');
const gHat = gear('tigerHat', 'hat');
const gFace = gear('tigerFace', 'face');
const gHeld = gear('tigerHeld', 'held');
const gBody = gear('tigerBody', 'body');

/**
 * THE TURTLE'S FIFTY — seafaring, because that is what he does. He walks long
 * roads and comes home with a satchel, so his kit is an explorer's: charts,
 * harpoons, oilskins, and the occasional thing pulled off a wreck.
 */
export const TURTLE_GEAR = [
  // ── Hats ────────────────────────────────────────────────────────────────
  tHat('common')('tg_hat_straw', 'cap', 'Straw Skipper', 1600, 'Bleached by a hundred crossings.', '🧢', 'straw'),
  tHat('common')('tg_hat_deck', 'beanie', 'Deck Beanie', 2100, 'For the watch nobody wants.', '🧶', 'navy'),
  tHat('common')('tg_hat_rag', 'bandana', 'Buccaneer Rag', 2600, 'Tied on in a hurry, kept for years.', '🏴‍☠️', 'crimson'),
  tHat('uncommon')('tg_hat_shell', 'knight', 'Shell Helm', 4200, 'Beaten bronze, shaped for a broad skull.', '⛑️', 'bronze'),
  tHat('uncommon')('tg_hat_tricorn', 'tricorn', 'Tortoise Tricorn', 5200, 'Three corners, one very slow captain.', '🎩', 'ink'),
  tHat('uncommon')('tg_hat_chef', 'chef', 'Galley Whites', 5800, 'He does the cooking. Nobody complains twice.', '👨‍🍳', 'bone'),
  tHat('uncommon')('tg_hat_drover', 'cowboy', 'Longshore Drover', 6400, 'A wide brim against a wider sun.', '🤠', 'straw'),
  tHat('rare')('tg_hat_mariner', 'tophat', 'Mariner’s Tall Hat', 15000, 'Absurd at sea. Worn anyway.', '🎩', 'navy'),
  tHat('rare')('tg_hat_raider', 'viking', 'Reefraider Helm', 18000, 'Horns, because subtlety never landed a ship.', '🪖', 'iron'),
  tHat('rare')('tg_hat_prop', 'propeller', 'Cartographer’s Whirl', 22000, 'Spins when he thinks. Which is often.', '🚁', 'copper'),
  tHat('legendary')('tg_hat_archmage', 'wizard', 'Archmage of Tides', 34000, 'The stars on it are the ones he navigates by.', '🧙', 'storm'),
  tHat('legendary')('tg_hat_coral', 'crown', 'Coral Diadem', 60000, 'Grown, not made. It took longer than he did.', '👑', 'coral'),

  // ── Face ────────────────────────────────────────────────────────────────
  tFace('common')('tg_face_tide', 'shades', 'Tide Shades', 1500, 'Glare off the water is the real enemy.', '🕶️', 'ink'),
  tFace('common')('tg_face_chart', 'nerd', 'Chart Glasses', 2200, 'For reading very small islands.', '👓', 'bronze'),
  tFace('common')('tg_face_scar', 'scar', 'Salt Scar', 2700, 'A reef got closer than it should have.', '🩹', 'coral'),
  tFace('uncommon')('tg_face_visor', 'visor', 'Lagoon Visor', 4400, 'Everything below looks shallower than it is.', '🥽', 'cyan'),
  tFace('uncommon')('tg_face_snorkel', 'snorkel', 'Reef Snorkel', 5000, 'He does not need it. He likes it.', '🤿', 'teal'),
  tFace('uncommon')('tg_face_patch', 'eyepatch', 'Corsair’s Patch', 6800, 'The eye is fine. The story is better.', '🏴‍☠️', 'ink'),
  tFace('uncommon')('tg_face_bandit', 'bandit', 'Deckhand’s Cover', 7600, 'Pulled up against spray, or recognition.', '😷', 'crimson'),
  tFace('rare')('tg_face_monocle', 'monocle', 'Admiral’s Monocle', 12000, 'Worn by someone who outranks you.', '🧐', 'gold'),
  tFace('rare')('tg_face_paint', 'warpaint', 'Tidewar Paint', 16000, 'Four stripes. One for each sea he has crossed.', '🎨', 'storm'),
  tFace('rare')('tg_face_mask', 'domino', 'Masked Marauder', 20000, 'Nobody has ever recognised him. Somehow.', '🎭', 'ink'),
  tFace('legendary')('tg_face_abyss', 'glow', 'Abyssal Sight', 42000, 'He saw something down there and kept the eyes.', '👁️', 'cyan'),
  tFace('mythic')('tg_face_leviathan', 'glow', 'Leviathan’s Gaze', 260000, 'Something very old looked back, and stayed.', '🐙', 'void'),

  // ── Held ────────────────────────────────────────────────────────────────
  tHeld('common')('tg_held_bat', 'bat', 'Driftwood Club', 1700, 'Washed up, dried out, put to work.', '🪵', 'straw'),
  tHeld('common')('tg_held_rod', 'rod', 'Fishing Rod', 2400, 'The satchel is not the only thing he fills.', '🎣', 'moss'),
  tHeld('common')('tg_held_pistol', 'pistol', 'Boarding Pistol', 3200, 'One shot, then it is a very heavy stick.', '🔫', 'bronze'),
  tHeld('uncommon')('tg_held_harpoon', 'spear', 'Harpoon', 4600, 'Thrown once. Retrieved slowly.', '🔱', 'iron'),
  tHeld('uncommon')('tg_held_torch', 'torch', 'Signal Torch', 5400, 'Seen from the shore, on a good night.', '🔥', 'ember'),
  tHeld('uncommon')('tg_held_cutlass', 'sword', 'Cutlass', 7200, 'Short, curved, and to the point.', '⚔️', 'iron'),
  tHeld('uncommon')('tg_held_axe', 'axe', 'Boarding Axe', 8800, 'For rope, mostly. Mostly.', '🪓', 'copper'),
  tHeld('rare')('tg_held_trident', 'trident', 'Reef Trident', 14000, 'Three points, no arguments.', '🔱', 'teal'),
  tHeld('rare')('tg_held_bow', 'bow', 'Coral Longbow', 17000, 'Grown into shape over a decade.', '🏹', 'coral'),
  tHeld('rare')('tg_held_wand', 'wand', 'Pearl Wand', 21000, 'It does something. He has not worked out what.', '✨', 'snow'),
  tHeld('rare')('tg_held_blunder', 'shotgun', 'Blunderbuss', 24000, 'Loud, brass, and wildly imprecise.', '💥', 'bronze'),
  tHeld('legendary')('tg_held_hammer', 'hammer', 'Storm Hammer', 38000, 'The weather changes when he sets it down.', '🔨', 'storm'),
  tHeld('legendary')('tg_held_katana', 'katana', 'Kraken’s Tooth', 75000, 'Not forged. Pulled out of something.', '🗡️', 'void'),
  tHeld('legendary')('tg_held_flag', 'flag', 'Tidebreaker Standard', 100000, 'Planted on nine shores and counting.', '🚩', 'crimson'),

  // ── Body ────────────────────────────────────────────────────────────────
  tBody('common')('tg_body_pack', 'pack', 'Canvas Pack', 1900, 'A second satchel, for the overflow.', '🎒', 'straw'),
  tBody('common')('tg_body_scarf', 'scarf', 'Rope Scarf', 2800, 'Warm, and useful in an emergency.', '🧣', 'moss'),
  tBody('common')('tg_body_barnacle', 'shellspikes', 'Barnacle Ridge', 3300, 'He stopped scraping them off years ago.', '🐚', 'ash'),
  tBody('uncommon')('tg_body_navcape', 'cape', 'Navigator’s Cape', 4800, 'Oilskin. Sheds weather and opinion alike.', '🧥', 'navy'),
  tBody('uncommon')('tg_body_quiver', 'quiver', 'Diver’s Quiver', 6000, 'Bolts, kept dry. Somehow.', '🏹', 'bronze'),
  tBody('uncommon')('tg_body_carapace', 'armour', 'Plated Carapace', 9200, 'Bronze over a shell that hardly needed it.', '🛡️', 'bronze'),
  tBody('common')('tg_body_kelp', 'scarf', 'Kelp Wrap', 3400, 'Fresh every morning. Smells accordingly.', '🌿', 'jade'),
  tBody('uncommon')('tg_body_sail', 'wings', 'Sailcloth Wings', 7400, 'Canvas and batten. It works, downhill.', '🪽', 'bone'),
  tBody('rare')('tg_body_wings', 'wings', 'Skyfin Wings', 19000, 'He cannot fly. He glides, briefly, downhill.', '🪽', 'cyan'),
  tBody('rare')('tg_body_jet', 'jetpack', 'Steam Jetpack', 23000, 'Doubles his speed and halves his dignity.', '🚀', 'iron'),
  tBody('legendary')('tg_body_admiral', 'cape', 'Admiral’s Mantle', 55000, 'Given, not bought. Then bought anyway.', '🧥', 'crimson'),
  tBody('mythic')('tg_body_void', 'armour', 'Voidshell Plates', 380000, 'The shell underneath is no longer entirely there.', '🌌', 'void'),
];

/**
 * THE TIGER'S FIFTY — a hunter's kit rather than a sailor's. He fights all day
 * for coins, so his is warpaint, iron and things with edges, and the flavour
 * leans savannah and warband where the turtle's leans salt and rope.
 */
export const TIGER_GEAR = [
  // ── Hats ────────────────────────────────────────────────────────────────
  gHat('common')('tgr_hat_cap', 'cap', 'Hunter’s Cap', 1600, 'Faded orange, like everything he owns.', '🧢', 'sun'),
  gHat('common')('tgr_hat_band', 'bandana', 'Warband Rag', 2400, 'Every stripe on it was earned.', '🔥', 'ember'),
  gHat('uncommon')('tgr_hat_helm', 'knight', 'Ironjaw Helm', 4400, 'Built for a skull this shape. Only just.', '⛑️', 'iron'),
  gHat('uncommon')('tgr_hat_horns', 'viking', 'Raider’s Horns', 5600, 'Taken off something that also had horns.', '🪖', 'bone'),
  gHat('uncommon')('tgr_hat_drover', 'cowboy', 'Dust Drover', 6200, 'Shade, in a place that offers none.', '🤠', 'straw'),
  gHat('uncommon')('tgr_hat_antler', 'antlers', 'Stagbone Crest', 8600, 'A trophy, worn where trophies go.', '🦌', 'bone'),
  gHat('rare')('tgr_hat_crown', 'crown', 'Crown of Fangs', 13500, 'The teeth are not his. They were.', '👑', 'gold'),
  gHat('rare')('tgr_hat_phones', 'headphones', 'Prowl Cans', 16500, 'He hunts to something with a beat.', '🎧', 'violet'),
  gHat('rare')('tgr_hat_top', 'tophat', 'Ringmaster’s Tall Hat', 19500, 'Somebody once tried to tame him. Once.', '🎩', 'blood'),
  gHat('rare')('tgr_hat_crab', 'crab', 'Reefcrab Helm', 23000, 'A gift from a turtle. He wears it grudgingly.', '🦀', 'coral'),
  gHat('legendary')('tgr_hat_wizard', 'wizard', 'Emberweaver’s Hat', 36000, 'The stars on it are cinders.', '🧙', 'ember'),
  gHat('legendary')('tgr_hat_halo', 'halo', 'Halo of the Ninth Kill', 82000, 'Undeserved. Unarguable.', '😇', 'gold'),

  // ── Face ────────────────────────────────────────────────────────────────
  gFace('common')('tgr_face_shades', 'shades', 'Prowler Shades', 1500, 'Nothing has ever seen his eyes.', '🕶️', 'ink'),
  gFace('common')('tgr_face_scar', 'scar', 'Three Claws', 2300, 'The other one came off worse.', '🩹', 'blood'),
  gFace('common')('tgr_face_stache', 'moustache', 'Distinguished Whiskers', 2900, 'It changes his whole face. Not for the better.', '👨', 'bone'),
  gFace('uncommon')('tgr_face_paint', 'warpaint', 'Warpaint', 4200, 'Applied before a hunt, never after.', '🎨', 'blood'),
  gFace('uncommon')('tgr_face_patch', 'eyepatch', 'Torn Eye', 5400, 'He still sees you.', '🏴‍☠️', 'ink'),
  gFace('uncommon')('tgr_face_bandit', 'bandit', 'Ashmask', 6600, 'Against the dust, and against being known.', '😷', 'ash'),
  gFace('uncommon')('tgr_face_visor', 'visor', 'Hunter’s Visor', 8200, 'Marks what is worth chasing.', '🥽', 'ember'),
  gFace('rare')('tgr_face_nerd', 'nerd', 'Reading Glasses', 11500, 'He is enormous, lethal, and slightly long-sighted.', '👓', 'bronze'),
  gFace('rare')('tgr_face_domino', 'domino', 'Nightprowl Mask', 15500, 'The last thing several things saw.', '🎭', 'void'),
  gFace('rare')('tgr_face_monocle', 'monocle', 'Gentleman’s Monocle', 21000, 'A predator, but a polite one.', '🧐', 'gold'),
  gFace('legendary')('tgr_face_glow', 'glow', 'Emberlight Eyes', 44000, 'They do not go out when he sleeps.', '👁️', 'ember'),
  gFace('mythic')('tgr_face_void', 'glow', 'Eyes of the Long Dark', 290000, 'Look once. Only once.', '🌑', 'void'),

  // ── Held ────────────────────────────────────────────────────────────────
  gHeld('common')('tgr_held_bat', 'bat', 'Bonebreaker', 1800, 'Simple, heavy, entirely sufficient.', '🦴', 'bone'),
  gHeld('common')('tgr_held_torch', 'torch', 'Hunt Torch', 2500, 'Lit at dusk. Rarely needed after.', '🔥', 'ember'),
  gHeld('common')('tgr_held_spear', 'spear', 'Bonepoint Spear', 3300, 'Reach, for something that already has plenty.', '🔱', 'bone'),
  gHeld('uncommon')('tgr_held_pistol', 'pistol', 'Sidearm', 4400, 'Held in a paw that was never designed for it.', '🔫', 'iron'),
  gHeld('uncommon')('tgr_held_axe', 'axe', 'Splitter', 5900, 'Two hands for you. One for him.', '🪓', 'iron'),
  gHeld('uncommon')('tgr_held_bow', 'bow', 'Longstalk Bow', 7400, 'He prefers close. He owns this anyway.', '🏹', 'moss'),
  gHeld('uncommon')('tgr_held_sword', 'sword', 'Warband Blade', 9400, 'Notched in nine places.', '⚔️', 'iron'),
  gHeld('rare')('tgr_held_shotgun', 'shotgun', 'Sawn-Off', 14500, 'Loud enough to end an argument outright.', '💥', 'ink'),
  gHeld('rare')('tgr_held_hammer', 'hammer', 'Skullmaul', 17500, 'Named honestly.', '🔨', 'ash'),
  gHeld('rare')('tgr_held_katana', 'katana', 'Whisperfang', 20500, 'Drawn quietly. That is the whole trick.', '🗡️', 'snow'),
  gHeld('rare')('tgr_held_trident', 'trident', 'Threefang', 24000, 'Because one fang was not making the point.', '🔱', 'bronze'),
  gHeld('legendary')('tgr_held_wand', 'wand', 'Cinderwand', 40000, 'A tiger with magic is simply unfair.', '✨', 'ember'),
  gHeld('legendary')('tgr_held_flag', 'flag', 'Warband Standard', 70000, 'Everything under it belongs to him.', '🚩', 'blood'),
  gHeld('legendary')('tgr_held_rod', 'rod', 'Patience, Tested', 110000, 'The one thing he owns that took real patience.', '🎣', 'jade'),

  // ── Body ────────────────────────────────────────────────────────────────
  gBody('common')('tgr_body_scarf', 'scarf', 'Hunt Scarf', 1900, 'Against the dust on a long stalk.', '🧣', 'ember'),
  gBody('common')('tgr_body_pack', 'pack', 'Ranger’s Pack', 2600, 'Dried meat and very little else.', '🎒', 'moss'),
  gBody('common')('tgr_body_quiver', 'quiver', 'Bone Quiver', 3200, 'Rattles. He is past caring.', '🏹', 'bone'),
  gBody('uncommon')('tgr_body_cape', 'cape', 'Prowler’s Cloak', 4600, 'Makes a large animal into a shape.', '🧥', 'ink'),
  gBody('uncommon')('tgr_body_spikes', 'shellspikes', 'Ridgeplate', 6800, 'Iron along the spine. Nothing lands there twice.', '🛡️', 'iron'),
  gBody('uncommon')('tgr_body_armour', 'armour', 'Warband Harness', 9600, 'Buckled on before dawn.', '🛡️', 'blood'),
  gBody('common')('tgr_body_hide', 'cape', 'Hide Wrap', 3300, 'Something else’s. He is not sentimental.', '🧥', 'bronze'),
  gBody('uncommon')('tgr_body_kit', 'pack', 'Warband Kit', 8400, 'Everything he needs for four days out.', '🎒', 'iron'),
  gBody('rare')('tgr_body_jet', 'jetpack', 'Burnpack', 18500, 'A tiger that can now also arrive from above.', '🚀', 'ember'),
  gBody('rare')('tgr_body_wings', 'wings', 'Ashwing Mantle', 22500, 'Cinders that hold their shape.', '🪽', 'ash'),
  gBody('legendary')('tgr_body_kingcape', 'cape', 'Mantle of the Ninth', 65000, 'Nine hunts. Nine trophies. One cape.', '🧥', 'gold'),
  gBody('mythic')('tgr_body_voidmail', 'armour', 'Longdark Mail', 420000, 'It was not made for a tiger. He wears it anyway.', '🌌', 'void'),
];

export const ANIMAL_GEAR = [...TURTLE_GEAR, ...TIGER_GEAR];

/**
 * The eight equip slots, and the two halves they split into.
 *
 * Exported as data rather than typed out again in shop.js, the rules test, the
 * customiser and the admin grant — four places that must agree, and the kind of
 * list that gets a fifth entry added to three of them.
 */
export const GEAR_SLOTS_BY_ANIMAL = {
  turtle: ['turtleHat', 'turtleFace', 'turtleHeld', 'turtleBody'],
  tiger: ['tigerHat', 'tigerFace', 'tigerHeld', 'tigerBody'],
};
export const GEAR_SLOTS = [...GEAR_SLOTS_BY_ANIMAL.turtle, ...GEAR_SLOTS_BY_ANIMAL.tiger];

/** What each slot is called on screen. */
export const GEAR_SLOT_LABELS = {
  turtleHat: 'Hat', turtleFace: 'Face', turtleHeld: 'Held', turtleBody: 'Back',
  tigerHat: 'Hat', tigerFace: 'Face', tigerHeld: 'Held', tigerBody: 'Back',
};

export const isGearSlot = (type) => GEAR_SLOTS.includes(type);
export const gearForAnimal = (animal) =>
  (animal === 'tiger' ? TIGER_GEAR : TURTLE_GEAR);

/**
 * What an animal is actually wearing, resolved from the equipped map.
 *
 * Returns the item objects rather than ids, in a fixed slot order — body first,
 * then held, then hat, then face — because that is PAINT ORDER and it is the
 * one thing about this that cannot be left to whoever calls it. A cape drawn
 * after a face covers the face.
 */
const PAINT_ORDER = ['Body', 'Held', 'Hat', 'Face'];
export function wornBy(animal, equipped = {}) {
  const prefix = animal === 'tiger' ? 'tiger' : 'turtle';
  const byId = Object.fromEntries(ANIMAL_GEAR.map(i => [i.id, i]));
  return PAINT_ORDER
    .map(part => byId[equipped?.[`${prefix}${part}`]])
    .filter(item => item && item.type.startsWith(prefix));
}
