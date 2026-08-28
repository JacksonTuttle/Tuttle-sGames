/**
 * base.js — Turtle Warfare: the thing you build, and the thing people come for.
 *
 * You lay out a base on a grid, defences and all, and it quietly produces loot
 * into a vault while you are gone. Other players raid it. You raid theirs. Both
 * halves upgrade.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * THE ECONOMY DECISION, MADE FIRST BECAUSE EVERYTHING ELSE HANGS OFF IT.
 * ─────────────────────────────────────────────────────────────────────────
 *
 * A raid game is a coin faucet unless you make it something else, and this app
 * already has plenty: a daily bonus to 25,000, a maxed turtle at ~114,000 a
 * day, a tiger at 75,000, plus golf, Word Hunt, the racer and four casino
 * games. Another six-figure faucet would not add a game, it would devalue every
 * hour anybody has already spent.
 *
 * So RAIDS MOVE COINS, THEY DO NOT MINT THEM — mostly. What a raider takes
 * comes out of the defender's VAULT, and the vault is not their balance:
 *
 *   · the base produces into the vault over time, and the vault CAPS OUT;
 *   · a raid can only ever take what is sitting in a vault;
 *   · your golf winnings, your casino balance and your turtle hauls are never
 *     at stake, however badly the raid goes.
 *
 * That is the satchel argument from turtle.js, and it is here for the same two
 * reasons. It bounds what a forged raid claim is worth — the rules cannot see
 * a vault any more than they can see a turtle, so the ceiling they enforce is
 * whatever the fullest legitimate vault holds. And it means being robbed in
 * your sleep costs you something you were going to collect anyway, not
 * something you earned somewhere else, which is the difference between tension
 * and resentment for the half of this family who will never raid anybody.
 *
 * The faucet is the PRODUCTION, and it is deliberately small next to the
 * turtle — see the note on the mine's rate table for the number and why. The
 * game is meant to be the raiding, not the earning.
 */

/**
 * THE GRID.
 *
 * Fourteen by fourteen, and the number is a phone-screen decision before it is
 * a design one. A cell has to stay big enough for a thumb to place a building
 * onto — about 22px on the narrowest phone this game is played on, which is
 * close to the floor. Sixteen would look better on a desktop and be unusable
 * on the device everybody actually plays on.
 *
 * IT WAS TWELVE, and grew with the catalogue rather than for the look of it.
 * Twenty defences, forty walls, four mines and two treasuries is a shade under
 * a hundred and eighty cells if you build one of everything the Headquarters
 * allows; a 12x12 board holds a hundred and forty-four, so at the top of the
 * game the limits were being enforced by the floor space rather than by the
 * gate that is supposed to enforce them. Fourteen holds a hundred and
 * ninety-six — enough that a maxed base is a set of choices rather than a
 * packing puzzle, and still not enough to build literally everything, which is
 * the right kind of tight.
 *
 * Growing it is the safe direction: every base already built fits inside the
 * bottom-left corner of a larger board, so nothing needs migrating.
 */
export const GRID = 14;

/** How far anything in this game upgrades. See HQ_LIMITS for what gates it. */
export const MAX_LEVEL = 15;

/**
 * A LADDER FROM ITS TWO ENDS.
 *
 * Fifteen levels across twenty-three buildings is about fifteen hundred
 * numbers, and this file used to write every one of them out by hand — for a
 * good reason, recorded at the time: "a table is the whole balance rather than
 * a formula plus a fudge factor". That argument holds at six levels and four
 * buildings. At fifteen and twenty-three it stops being a balance decision and
 * becomes a transcription exercise, and transcription is exactly the sort of
 * thing that ships a Catapult whose level 11 is weaker than its level 10 and
 * nobody notices for months.
 *
 * So the BALANCE is still explicit — it is the two ends, which is what anybody
 * tuning this actually thinks in ("a Bolt Tower starts at 420 health and
 * finishes at 30,000") — and the shape between them is one documented curve.
 * Geometric, because every ladder in this game is multiplicative: what matters
 * at level 12 is what your last upgrade bought you, not a flat increment that
 * was meaningful at level 2 and is a rounding error by the top.
 *
 * ROUNDED TO THREE SIGNIFICANT FIGURES so the numbers read like numbers a
 * person chose. That rounding is safe against the monotonic guard because the
 * gentlest ladder in the game still climbs about 15% a level, which is thirty
 * times the granularity of the rounding.
 */
export function ladder(first, last, steps = MAX_LEVEL) {
  if (steps <= 1) return [first];
  const ratio = (last / first) ** (1 / (steps - 1));
  return Array.from({ length: steps }, (_, i) => {
    const raw = first * ratio ** i;
    if (i === 0) return first;
    if (i === steps - 1) return last;
    return roundNice(raw);
  });
}

/** Three significant figures, or one decimal place for the small numbers
 *  ranges are written in. */
function roundNice(v) {
  if (v < 10) return Math.round(v * 10) / 10;
  const mag = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 2);
  return Math.round(v / mag) * mag;
}

/**
 * A ladder that stops early, held flat afterwards.
 *
 * THE TREASURY HALF OF THE BASE STOPS AT LEVEL 6, and that is the single most
 * consequential decision in this expansion, so it is written down rather than
 * left to be inferred from a table.
 *
 * Mine production is the ONLY thing in Turtle Warfare that mints a coin —
 * everything else a raid moves comes out of somebody else's treasury. Four
 * maxed mines make about 30,000 a day against a maxed turtle's 114,000, and
 * that ratio is the whole reason this game was allowed to exist alongside the
 * turtle at all. Stretching income over fifteen levels does one of two things
 * and both are bad: stretch it to the same ceiling and everybody who has
 * already maxed their mines is quietly robbed, or carry the curve upward and
 * the raid game becomes a second six-figure faucet that devalues every hour
 * anybody has spent on the first one.
 *
 * There is a third option, which is this one. The back half of the ladder is
 * COMBAT — defences, walls, the Headquarters, troops, the camp. Income is
 * finished at level 6 and MAX_VAULT, MAX_LOOT and the mining rate the security
 * rules are written against do not move by a single coin.
 */
const ECONOMY_MAX = 6;
function shortLadder(first, last) {
  const climb = ladder(first, last, ECONOMY_MAX);
  return [...climb, ...Array(MAX_LEVEL - ECONOMY_MAX).fill(last)];
}

/** How far this building may actually be upgraded. */
export const maxLevelOf = (type) => BUILDINGS[type]?.maxLevel ?? MAX_LEVEL;

/**
 * The buildings, and what each one is for.
 *
 * `size` is a square footprint in cells. KIND drives everything the sim does:
 *   'core'    the Headquarters. Losing it is worth a large slice of the raid,
 *             and it is the ceiling on everything else you own.
 *   'vault'   holds the loot. What a raid is FOR.
 *   'mine'    produces into the vault while you are away.
 *   'defence' shoots at troops.
 *   'wall'    does nothing but stand in the way, which is the whole point.
 *
 * ── THE TWENTY DEFENCES ─────────────────────────────────────────────────────
 *
 * A catalogue of twenty is only a catalogue if twenty different things are
 * being answered, so each one is defined by what it BEATS rather than by a
 * number that is slightly bigger than the last one's. The axes are: what it
 * can shoot at (`targets`), how far (`range`), whether it has a blind spot
 * (`minRange`), whether it hits one troop or a crowd (`splash`, `chain`),
 * whether it slows what it hits (`slow`), and whether it fires once and is
 * gone (`once`).
 *
 *   · AIR is the big one. Half the new troops fly, walls do not stop them, and
 *     a base with no air cover loses to a Sky Raider every time. Ground-only
 *     defences are cheap and hit hard; air cover costs more and is useless
 *     against a Footsoldier.
 *   · TRAPS fire once. They are cheap, invisible in the sense that matters —
 *     you cannot tell what a base holds until it goes off — and they punish
 *     the deploy-everything-at-once opening specifically.
 *   · SLOW does no damage worth counting and doubles the time everything else
 *     gets to shoot, which makes it the one defence that is worth more the
 *     more of the rest of the base is still standing.
 */
export const BUILDINGS = {
  outpost: {
    id: 'outpost', name: 'Headquarters', kind: 'core', icon: '🏰', size: 2,
    max: 1,
    hp: ladder(800, 42000),
    desc: 'The heart of it, and the ceiling on everything else you own. Losing it loses most of the raid on its own.',
    cost: ladder(900, 2400000),
  },
  vault: {
    id: 'vault', name: 'Treasury', kind: 'vault', icon: '💰', size: 2,
    max: 2, maxLevel: ECONOMY_MAX,
    hp: shortLadder(400, 2100),
    // What ONE vault at this level can hold. MAX_VAULT is derived from the top
    // of this, and the security rules are written against MAX_VAULT — see the
    // note on ECONOMY_MAX for why this ladder stops where it does.
    holds: shortLadder(700, 15000),
    desc: 'Holds what your mines bring in. Raiders can take from here and nowhere else.',
    cost: shortLadder(600, 130000),
  },
  mine: {
    id: 'mine', name: 'Coin Mine', kind: 'mine', icon: '⛏️', size: 1,
    max: 4, maxLevel: ECONOMY_MAX,
    hp: shortLadder(200, 1040),
    // Coins per hour, per mine. THE ONLY FAUCET IN THE WHOLE GAME.
    rate: shortLadder(20, 320),
    desc: 'Fills the vault while you are away. Does not defend itself. Stops at level 6 — this game moves coins, it does not mint them.',
    cost: shortLadder(400, 95000),
  },

  // ── GROUND DEFENCES ───────────────────────────────────────────────────────
  cannon: {
    id: 'cannon', name: 'Bolt Tower', kind: 'defence', icon: '🗼', size: 2,
    max: 4, targets: 'ground',
    hp: ladder(420, 26000), dps: ladder(22, 1500), range: ladder(3.5, 5.5),
    splash: 0,
    desc: 'Steady single-target damage against anything on the ground. The backbone of any layout.',
    cost: ladder(350, 1300000),
  },
  mortar: {
    id: 'mortar', name: 'Catapult', kind: 'defence', icon: '🪨', size: 2,
    max: 3, targets: 'ground',
    hp: ladder(340, 21000), dps: ladder(14, 960), range: ladder(5.5, 8),
    // Hits everything within this radius of its target, and CANNOT hit
    // anything closer than minRange — the blind spot is the price of the reach
    // and it is what makes where you put it a decision.
    splash: 1.4, minRange: 2,
    desc: 'Long range, hits a whole group at once, and completely blind up close.',
    cost: ladder(600, 1500000),
  },
  tesla: {
    id: 'tesla', name: 'Spike Trap', kind: 'defence', icon: '🪤', size: 1,
    max: 3, targets: 'both',
    hp: ladder(260, 15000), dps: ladder(34, 2100), range: ladder(2.5, 3.5),
    splash: 0,
    desc: 'Short range and vicious, and it hits fliers. Buried inside a layout, it ruins a push.',
    cost: ladder(500, 1200000),
  },
  repeater: {
    id: 'repeater', name: 'Quill Turret', kind: 'defence', icon: '🦔', size: 1,
    max: 4, targets: 'ground',
    hp: ladder(220, 12000), dps: ladder(28, 1700), range: ladder(3, 4),
    splash: 0,
    desc: 'Cheap, small and quick. Two of these cost what one Bolt Tower does and cover twice as much ground.',
    cost: ladder(260, 780000),
  },
  sniper: {
    id: 'sniper', name: 'Longshot Perch', kind: 'defence', icon: '🔭', size: 1,
    max: 2, targets: 'ground',
    hp: ladder(240, 13000), dps: ladder(40, 2400), range: ladder(7, 10),
    splash: 0, minRange: 3,
    desc: 'Reaches almost across the board and hits hard, and cannot defend itself at all.',
    cost: ladder(700, 1600000),
  },
  bombard: {
    id: 'bombard', name: 'Shell Lobber', kind: 'defence', icon: '💣', size: 2,
    max: 2, targets: 'ground',
    hp: ladder(400, 24000), dps: ladder(20, 1250), range: ladder(6, 8.5),
    splash: 2.2, minRange: 2.5,
    desc: 'A wider Catapult with a bigger blind spot. The answer to a swarm arriving in one lane.',
    cost: ladder(900, 1900000),
  },
  scatter: {
    id: 'scatter', name: 'Scattergun', kind: 'defence', icon: '🌾', size: 2,
    max: 2, targets: 'both',
    hp: ladder(380, 23000), dps: ladder(30, 1800), range: ladder(3, 4),
    splash: 1.6,
    desc: 'Short range, wide spread, hits fliers. What you put where you expect the crowd.',
    cost: ladder(1100, 2000000),
  },
  giantBow: {
    id: 'giantBow', name: 'Great Bow', kind: 'defence', icon: '🏹', size: 2,
    max: 2, targets: 'ground',
    hp: ladder(460, 27000), dps: ladder(52, 3000), range: ladder(6, 8),
    splash: 0,
    desc: 'One enormous bolt at a time. Deletes a Stone Shell and wastes itself on a swarm.',
    cost: ladder(1400, 2200000),
  },
  guardian: {
    id: 'guardian', name: 'Shell Guardian', kind: 'defence', icon: '🐚', size: 2,
    max: 2, targets: 'ground',
    hp: ladder(900, 60000), dps: ladder(12, 700), range: ladder(2.5, 3.5),
    splash: 0,
    desc: 'A wall that shoots. Enormous health, feeble damage — it is there to be attacked instead of the thing behind it.',
    cost: ladder(800, 1700000),
  },

  // ── AIR DEFENCES ──────────────────────────────────────────────────────────
  flak: {
    id: 'flak', name: 'Sky Piercer', kind: 'defence', icon: '🎇', size: 2,
    max: 3, targets: 'air',
    hp: ladder(360, 22000), dps: ladder(46, 2800), range: ladder(5, 7),
    splash: 0,
    desc: 'Air only, and brutal at it. Useless against anything walking.',
    cost: ladder(800, 1700000),
  },
  archerTower: {
    id: 'archerTower', name: 'Crossbow Nest', kind: 'defence', icon: '🎯', size: 1,
    max: 4, targets: 'both',
    hp: ladder(280, 16000), dps: ladder(26, 1550), range: ladder(4.5, 6),
    splash: 0,
    desc: 'Hits ground and air for a fair price at neither. The one you build when you do not know what is coming.',
    cost: ladder(450, 1100000),
  },
  eagle: {
    id: 'eagle', name: 'Storm Beak', kind: 'defence', icon: '🦅', size: 2,
    max: 1, targets: 'air',
    hp: ladder(520, 30000), dps: ladder(60, 3600), range: ladder(7, 9.5),
    splash: 1.2,
    desc: 'Reaches the whole sky and hits a flight at once. One per base, and worth the whole corner it sits in.',
    cost: ladder(2000, 2400000),
  },
  coilTower: {
    id: 'coilTower', name: 'Chain Coil', kind: 'defence', icon: '⚡', size: 1,
    max: 2, targets: 'both',
    hp: ladder(250, 14000), dps: ladder(24, 1450), range: ladder(3.5, 4.5),
    // Arcs to the two next nearest troops for half. Splash follows the MARK;
    // a chain follows the crowd, so it beats a line where splash beats a clump.
    splash: 0, chain: 2,
    desc: 'Arcs from whatever it hits to two more. Beats a column; a Catapult beats a clump.',
    cost: ladder(950, 1800000),
  },
  airMine: {
    id: 'airMine', name: 'Sky Mine', kind: 'defence', icon: '🎈', size: 1,
    max: 3, targets: 'air',
    hp: ladder(120, 6000), dps: ladder(320, 20000), range: ladder(2, 2.6),
    splash: 1.2, once: true,
    desc: 'Goes off once, takes most of a flight with it, and is gone. Cheap, and nobody knows it is there until it happens.',
    cost: ladder(300, 700000),
  },

  // ── TRAPS AND CONTROL ─────────────────────────────────────────────────────
  spikePit: {
    id: 'spikePit', name: 'Pit Trap', kind: 'defence', icon: '🕳', size: 1,
    max: 4, targets: 'ground',
    hp: ladder(100, 5000), dps: ladder(280, 17000), range: ladder(1.6, 2.2),
    splash: 1.4, once: true,
    desc: 'One enormous hit on whatever walks over it, then nothing. Punishes sending everything down one lane.',
    cost: ladder(220, 600000),
  },
  frost: {
    id: 'frost', name: 'Frost Post', kind: 'defence', icon: '🧊', size: 1,
    max: 2, targets: 'both',
    hp: ladder(230, 13000), dps: ladder(8, 480), range: ladder(3.5, 4.5),
    // Halves the speed of everything in range. Does almost no damage and is
    // worth more the more of the rest of the base is still standing.
    splash: 0, slow: 0.5,
    desc: 'Halves the speed of everything near it. Does almost no damage, and doubles how long everything else gets to shoot.',
    cost: ladder(650, 1400000),
  },
  moatTurret: {
    id: 'moatTurret', name: 'Moat Turret', kind: 'defence', icon: '🌊', size: 1,
    max: 2, targets: 'ground',
    hp: ladder(270, 15000), dps: ladder(22, 1350), range: ladder(3, 4),
    splash: 0, slow: 0.7,
    desc: 'Slows what it shoots at while it shoots at it. Half a Frost Post and half a turret.',
    cost: ladder(700, 1500000),
  },
  poison: {
    id: 'poison', name: 'Bog Vent', kind: 'defence', icon: '☠️', size: 1,
    max: 3, targets: 'both',
    hp: ladder(200, 11000), dps: ladder(16, 950), range: ladder(2.8, 3.8),
    // Weak, constant, and hits everything in range at once rather than one
    // mark — the answer to twenty Gnats that a single-target tower cannot chew
    // through fast enough.
    splash: 0, aura: true,
    desc: 'Weak, constant, and it hits everything in range at once. What finally answers a swarm.',
    cost: ladder(600, 1300000),
  },
  wallGun: {
    id: 'wallGun', name: 'Rampart Gun', kind: 'defence', icon: '🔫', size: 1,
    max: 4, targets: 'ground',
    hp: ladder(300, 17000), dps: ladder(18, 1100), range: ladder(2.2, 3),
    splash: 0,
    desc: 'The cheapest thing in the game that shoots back. Sits in a wall line and makes breaking it cost something.',
    cost: ladder(180, 500000),
  },
  inferno: {
    id: 'inferno', name: 'Flame Spire', kind: 'defence', icon: '🔥', size: 2,
    max: 1, targets: 'both',
    hp: ladder(480, 28000), dps: ladder(90, 5400), range: ladder(3.5, 4.5),
    splash: 0,
    desc: 'The most damage in the game to a single target, at almost no range. Melts a Leviathan and cannot touch a swarm.',
    cost: ladder(2200, 2400000),
  },

  wall: {
    id: 'wall', name: 'Wall', kind: 'wall', icon: '🧱', size: 1,
    // NINETY, up from sixty, and the ladder below hands them out faster too.
    // Ninety is more than a single ring around anything — it is a ring plus
    // compartments, which is the layout decision walls are for. It also does
    // not fit alongside one of every defence a Headquarters 15 allows, and
    // that is the point: bricks or towers is a choice, and a base that could
    // have both would only ever have one shape.
    max: 90,
    hp: ladder(300, 46000),
    desc: 'Does nothing except stand in the way. That is the entire job — and it does not stop anything that flies.',
    cost: ladder(30, 260000),
  },
};

export const BUILDING_IDS = Object.keys(BUILDINGS);

/** Every building, in the order the build menu should show them. */
export const BUILD_MENU = [
  'wall',
  'cannon', 'repeater', 'wallGun', 'sniper', 'giantBow', 'guardian',
  'mortar', 'bombard', 'scatter',
  'archerTower', 'flak', 'eagle', 'coilTower',
  'tesla', 'inferno', 'poison', 'frost', 'moatTurret',
  'spikePit', 'airMine',
  'mine', 'vault', 'outpost',
];

/** Just the ones that shoot, which is the twenty the catalogue promises. */
export const DEFENCE_IDS = BUILDING_IDS.filter(id => BUILDINGS[id].kind === 'defence');

const def = (type) => BUILDINGS[type] || null;

/** A level clamped into the table, so a corrupt document cannot index off the
 *  end of an array and hand somebody an undefined amount of hit points. */
export const clampLevel = (lvl) =>
  Math.min(MAX_LEVEL, Math.max(1, Math.floor(Number(lvl) || 1)));

/**
 * WHAT A BUILDING LOOKS LIKE AT THIS LEVEL.
 *
 * Fifteen levels is a long climb, and until now the only thing that changed
 * over the whole of it was a two-pixel number in the corner. A base at
 * Headquarters 15 with everything maxed looked identical to the one the game
 * hands you on day one, which makes every upgrade an act of faith — you paid
 * two million coins and the board did not change.
 *
 * FIVE TIERS, three levels each, and the tiers are DERIVED from MAX_LEVEL
 * rather than listed. A hand-written mapping is a copy of a constant that
 * nothing checks, and the last two expansions both moved MAX_LEVEL — the third
 * one would have left the top tier unreachable with nothing to say so.
 *
 * The tier is drawn as a FRAME, never as the fill. The fill already means
 * something — what kind of building this is, which is the thing a raider reads
 * first — so putting two meanings on one channel would cost more than it
 * bought. A frame is a second channel that is free, and it is legible at the
 * twenty-two pixels a cell gets on the narrowest phone this is played on.
 */
export const TIER_COUNT = 5;
export const TIER_NAMES = ['Rough', 'Stone', 'Bronze', 'Silver', 'Gold'];

/**
 * RELATIVE TO WHAT THIS BUILDING CAN REACH, not to fifteen.
 *
 * The first version measured every building against MAX_LEVEL, and it made a
 * FULLY UPGRADED Coin Mine look cheap: mines stop at level 6, so a maxed one
 * came out two tiers up a fifteen-level scale and sat there in stone next to a
 * half-finished tower in bronze. The board was reporting "how big is this
 * number" when what a player wants from it is "how much of this is finished".
 */
export const tierOf = (level, type) => {
  const cap = type ? maxLevelOf(type) : MAX_LEVEL;
  return Math.min(TIER_COUNT, Math.max(1,
    Math.ceil(clampLevel(level) / (cap / TIER_COUNT))));
};

/** The name of a building's tier, for the places that have room for a word. */
export const tierName = (level, type) => TIER_NAMES[tierOf(level, type) - 1];

/** The level at which a building next changes its looks, or null at the top. */
export function nextTierAt(level, type) {
  const cap = type ? maxLevelOf(type) : MAX_LEVEL;
  const lvl = clampLevel(level);
  for (let n = lvl + 1; n <= cap; n++) {
    if (tierOf(n, type) > tierOf(lvl, type)) return n;
  }
  return null;
}

/**
 * A TRAP YOU CANNOT SEE UNTIL IT GOES OFF.
 *
 * A Pit Trap you can see is a Pit Trap you walk around, which makes it a very
 * expensive decoration — the whole of a trap is that it is unknown. So on
 * somebody ELSE'S base a trap that has not fired is not drawn at all.
 *
 * NEVER ON YOUR OWN BASE. You placed them, so you get to see them: a defender
 * who could not find their own traps could not lay a base out around them, and
 * would buy the same one twice.
 *
 * It stops hiding the moment it is spent or destroyed, which is the payoff —
 * the attacker learns where it was by standing on it.
 *
 * A MODEL RULE RATHER THAN A RENDERING ONE, which is why it lives here. It has
 * to hold in every place a stranger's base is drawn — the battle and the scout
 * screen both — and a predicate that lived in one component would be
 * reimplemented, slightly differently, in the other.
 */
export const isConcealed = (b, conceal) =>
  !!conceal && !!BUILDINGS[b?.type]?.once && !b.spent && !(b.hp <= 0);

/** Hit points for one building at its level. */
export function buildingHp(b) {
  const d = def(b?.type);
  return d ? d.hp[clampLevel(b.level) - 1] : 0;
}

/** What upgrading to the NEXT level costs, or null at the top. Index is the
 *  level you are going TO, so cost[0] is what the first one costs to place. */
export function upgradeCost(type, level) {
  const d = def(type);
  if (!d) return null;
  const next = clampLevel(level) + 1;
  return next > MAX_LEVEL ? null : d.cost[next - 1];
}

/** What placing a brand new one costs. */
export function placeCost(type) {
  const d = def(type);
  return d ? d.cost[0] : null;
}

/**
 * Everything spent to get this building where it stands — the placement, plus
 * every upgrade since. Removing gives nothing back on purpose, which is defensible and brutal to
 * discover by accident — and somebody did: "I accidentally deleted two upgraded
 * towers." Remove sits next to Move in the same row, and one tap was the whole
 * transaction. So the confirmation names the loss in the only unit it is felt
 * in — the coins it would take to build again. A level is a label; 340,000 is
 * a decision.
 *
 * Sums the cost ladder rather than tracking spend on the document, because the
 * ladder IS the spend — every level was paid at its listed price, no discounts
 * anywhere — which keeps this a pure function with nothing to migrate.
 */
export function investedIn(type, level) {
  const d = def(type);
  if (!d) return 0;
  const lvl = clampLevel(level);
  let total = 0;
  for (let i = 0; i < lvl; i++) total += d.cost[i] ?? 0;
  return total;
}

/** How many of this type a base may hold. */
export const buildingMax = (type) => def(type)?.max ?? 0;

// ── THE LAYOUT ──────────────────────────────────────────────────────────────

/**
 * A base's buildings, normalised.
 *
 * Documents are read defensively everywhere in this app, and a LAYOUT is the
 * worst case: it is the one player-authored structure that another player's
 * device has to render and simulate against. Anything unrecognised is dropped
 * rather than trusted — an unknown type, an off-grid coordinate or an overlap
 * would otherwise become an exception inside somebody else's raid.
 */
export function layoutOf(base) {
  const raw = Array.isArray(base?.layout) ? base.layout : [];
  const seen = [];
  const out = [];
  for (const b of raw) {
    const d = def(b?.type);
    if (!d) continue;
    const x = Math.floor(Number(b.x));
    const y = Math.floor(Number(b.y));
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < 0 || y < 0 || x + d.size > GRID || y + d.size > GRID) continue;
    // THE CATALOGUE MAXIMUM, DELIBERATELY NOT THE HEADQUARTERS LIMIT.
    //
    // This runs on a stranger's device against a document they did not write,
    // so it drops anything structurally impossible. But an HQ limit is a rule
    // about BUYING, and applying it here would silently delete buildings that
    // people already own the moment a limit table is re-tuned downward — and
    // delete them from the copy a raider simulates against, so the defender
    // would be robbed of defences they still had. Over-limit buildings keep
    // working; what the gate refuses is the next purchase.
    if (out.filter(o => o.type === b.type).length >= d.max) continue;
    const cells = cellsOf({ type: b.type, x, y });
    if (cells.some(c => seen.includes(c))) continue;
    seen.push(...cells);
    out.push({ type: b.type, x, y, level: clampLevel(b.level) });
  }
  return out;
}

/**
 * ── THE SHELF ───────────────────────────────────────────────────────────────
 *
 * Buildings you own that are not on the board. Same shape as a layout entry
 * minus the coordinates, because that is exactly what being in storage is: a
 * building with no square.
 *
 * WHY IT EXISTS. Remove destroyed things outright and gave nothing back, which
 * is a defensible economy rule right up until somebody's thumb slips while
 * rearranging: "I accidentally deleted two upgraded towers." The confirmation
 * that shipped first was the obvious answer and the worse one — his was better.
 * "Instead of remove it could be storage and you can place it later." An undo
 * beats an are-you-sure: nothing is destroyed, so nothing has to be guarded.
 *
 * NOTHING HERE MOVES A COIN, in either direction, and that is what keeps it out
 * of the economy entirely. Storing refunds nothing and placing charges nothing,
 * because the building was paid for once already and never stopped being owned.
 * There is no faucet to bound and nothing for logCoins to record.
 *
 * COUNTED AGAINST THE HEADQUARTERS LIMIT, WHICH IS THE WHOLE SAFETY ARGUMENT.
 * If the shelf were free of the caps it would be a way to buy past them: build
 * four Coin Mines, shelve them, buy four more, then put the first four back and
 * stand on eight — paying full price each time, which the gate does not care
 * about, and doubling the only building in the game that produces coins. So
 * "owned" means on the board OR on the shelf, everywhere a limit is checked.
 *
 * The pleasant consequence of counting that way is that PUTTING SOMETHING BACK
 * CAN NEVER BREAK A CAP — it was already counted while it sat there — so the
 * return trip only has to ask whether the square is free. See
 * unstoreBlockedReason.
 */
export function storedOf(base) {
  const raw = Array.isArray(base?.stored) ? base.stored : [];
  // Counting from what is already on the board, for the same reason layoutOf
  // counts as it goes: this runs against a document the reader did not write,
  // and the catalogue maximum is the one bound that must hold however the
  // fields got there. A legitimate document can never reach it — you cannot buy
  // the one that would exceed it — so this only ever trims a forged one.
  const counts = {};
  for (const b of layoutOf(base)) counts[b.type] = (counts[b.type] || 0) + 1;
  const out = [];
  for (const b of raw) {
    const d = def(b?.type);
    if (!d) continue;
    if ((counts[b.type] || 0) >= d.max) continue;
    counts[b.type] = (counts[b.type] || 0) + 1;
    out.push({ type: b.type, level: clampLevel(b.level) });
  }
  return out;
}

/** How many of a type you own altogether — on the board and on the shelf. */
export function ownedCount(layout, stored, type) {
  return (layout || []).filter(b => b.type === type).length
    + (stored || []).filter(b => b.type === type).length;
}

/** The grid cells one building covers, as "x,y" keys. */
export function cellsOf(b) {
  const size = def(b?.type)?.size || 1;
  const cells = [];
  for (let dx = 0; dx < size; dx++) {
    for (let dy = 0; dy < size; dy++) cells.push(`${b.x + dx},${b.y + dy}`);
  }
  return cells;
}

/**
 * Can this building go here? A REASON rather than a boolean, because a tap
 * that silently does nothing is the fastest way to make somebody think the
 * editor is broken — the same argument as upgradeBlockedReason on the turtle.
 */
export function placeBlockedReason(layout, type, x, y, ignoreIndex = -1, stored = []) {
  const d = def(type);
  if (!d) return 'Not a building';
  const allowed = allowedCount(layout, type);
  if (allowed <= 0) {
    return `${d.name} needs Headquarters ${unlocksAt(type)}`;
  }
  // THE SHELF COUNTS. A building in storage is a building you own, and leaving
  // it out of this total would make the shelf a way to buy past the caps —
  // shelve four mines, buy four more, put the first four back. See storedOf.
  const others = layout.filter((_, i) => i !== ignoreIndex);
  if (ownedCount(others, stored, type) >= allowed) {
    return allowed < d.max
      ? `Headquarters ${hqLevel(layout)} allows ${allowed} — upgrade it for more`
      : `You can only have ${allowed} ${allowed === 1 ? '' : 'of those'}`.trim();
  }
  return fitsBlockedReason(layout, type, x, y, ignoreIndex);
}

/**
 * Whether this square can physically take the building — on the grid, and
 * nothing already standing there.
 *
 * Split out of placeBlockedReason so that TAKING SOMETHING OFF THE SHELF can
 * ask this and nothing else. It cannot break a limit: it was counted against
 * the cap for the whole time it sat in storage, so the board plus the shelf
 * holds exactly the same number of them after as before.
 *
 * Getting that wrong is an off-by-one that only bites at the ceiling — with
 * four mines allowed, three on the board and the fourth on the shelf, running
 * the full check would count the very building being placed and refuse it with
 * "Headquarters 4 allows 4". The last one back is the one you would notice
 * least and the hardest to explain.
 */
export function fitsBlockedReason(layout, type, x, y, ignoreIndex = -1) {
  const d = def(type);
  if (!d) return 'Not a building';
  if (x < 0 || y < 0 || x + d.size > GRID || y + d.size > GRID) return 'Off the grid';
  const others = layout.filter((_, i) => i !== ignoreIndex);
  const want = cellsOf({ type, x, y });
  const taken = new Set(others.flatMap(cellsOf));
  if (want.some(c => taken.has(c))) return 'Something is already there';
  return null;
}

// ── THE HEADQUARTERS, WHICH IS THE PROGRESSION ──────────────────────────────

/**
 * EVERY CEILING IN THE GAME IS THE HEADQUARTERS LEVEL. That is the whole rule,
 * and it is one sentence on purpose:
 *
 *   · how many of each building you may own — the table below;
 *   · what level anything may be upgraded to — your HQ level;
 *   · which troops you have at all — TROOP_UNLOCK in raid.js;
 *   · how big your camp may get — CAMP_MAX capped the same way.
 *
 * WHY ONE RULE RATHER THAN FOUR TABLES. A game where the walls cap at one
 * thing, the troops at another and the camp at a third is a game where nobody
 * can answer "what do I upgrade next", so everybody upgrades whatever is
 * cheapest and the progression is noise. With a single gate the answer is
 * always the same and always legible: the Headquarters, and here is the list
 * of what it opens.
 *
 * It also gives the building its job back. Before this it was a 2x2 with a lot
 * of hit points that everybody put in the middle because the rules said one
 * per base — an upgrade with no reason to buy it beyond the hit points.
 */
export const HQ_TYPE = 'outpost';

/**
 * How many of each building a Headquarters of each level allows, indexed by
 * HQ level.
 *
 * A zero is a building you have not unlocked yet, which is where most of the
 * feeling of progress lives — the first Catapult and the first Spike Trap are
 * events, and they are events precisely because there was a stretch without
 * them.
 *
 * LEVEL 1 MUST ADMIT THE STARTING BASE, which is one Headquarters, one
 * Treasury, two Coin Mines and two Bolt Towers. A gate that refuses the base
 * the game hands you would read as the editor being broken on the first tap.
 */
export const HQ_LIMITS = {
  //                1   2   3   4   5   6   7   8   9  10  11  12  13  14  15
  outpost:      [   1,  1,  1,  1,  1,  1,  1,  1,  1,  1,  1,  1,  1,  1,  1],
  vault:        [   1,  1,  2,  2,  2,  2,  2,  2,  2,  2,  2,  2,  2,  2,  2],
  mine:         [   2,  2,  3,  4,  4,  4,  4,  4,  4,  4,  4,  4,  4,  4,  4],
  // Walls arrive in real handfuls rather than a trickle — the old ladder gave
  // four a level through the middle of the game, which is not enough to
  // rearrange anything, so a Headquarters upgrade never changed how a base was
  // laid out. Ten at a time early is a new compartment each level.
  wall:         [  14, 24, 34, 42, 50, 56, 62, 68, 72, 76, 80, 83, 86, 88, 90],

  // Ground, cheapest first. Something new every level or two, and never so
  // much at once that a Headquarters upgrade is a shopping list nobody reads.
  wallGun:      [   1,  2,  2,  3,  3,  3,  4,  4,  4,  4,  4,  4,  4,  4,  4],
  cannon:       [   2,  2,  3,  3,  3,  3,  4,  4,  4,  4,  4,  4,  4,  4,  4],
  repeater:     [   0,  1,  1,  2,  2,  3,  3,  3,  4,  4,  4,  4,  4,  4,  4],
  mortar:       [   0,  1,  1,  1,  2,  2,  2,  3,  3,  3,  3,  3,  3,  3,  3],
  tesla:        [   0,  0,  1,  1,  2,  2,  2,  2,  3,  3,  3,  3,  3,  3,  3],
  sniper:       [   0,  0,  0,  1,  1,  1,  1,  2,  2,  2,  2,  2,  2,  2,  2],
  guardian:     [   0,  0,  0,  0,  1,  1,  1,  1,  1,  2,  2,  2,  2,  2,  2],
  bombard:      [   0,  0,  0,  0,  0,  1,  1,  1,  1,  1,  2,  2,  2,  2,  2],
  giantBow:     [   0,  0,  0,  0,  0,  0,  1,  1,  1,  1,  1,  2,  2,  2,  2],
  scatter:      [   0,  0,  0,  0,  0,  0,  0,  1,  1,  1,  1,  1,  2,  2,  2],

  // Air cover. Arrives one level after the troop that makes it necessary, so
  // the first Gnat Swarm through your roof is a lesson rather than a rule.
  archerTower:  [   0,  0,  0,  1,  1,  2,  2,  3,  3,  3,  4,  4,  4,  4,  4],
  flak:         [   0,  0,  0,  0,  1,  1,  1,  2,  2,  2,  2,  3,  3,  3,  3],
  airMine:      [   0,  0,  0,  0,  0,  1,  1,  1,  2,  2,  2,  3,  3,  3,  3],
  coilTower:    [   0,  0,  0,  0,  0,  0,  0,  0,  1,  1,  1,  1,  2,  2,  2],
  eagle:        [   0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  1,  1,  1,  1],

  // Traps and control.
  spikePit:     [   0,  0,  1,  1,  2,  2,  3,  3,  3,  4,  4,  4,  4,  4,  4],
  poison:       [   0,  0,  0,  0,  0,  0,  1,  1,  1,  2,  2,  2,  3,  3,  3],
  frost:        [   0,  0,  0,  0,  0,  0,  0,  1,  1,  1,  1,  2,  2,  2,  2],
  moatTurret:   [   0,  0,  0,  0,  0,  0,  0,  0,  0,  1,  1,  1,  1,  2,  2],
  inferno:      [   0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  0,  1,  1],
};

/** Your Headquarters level. Takes a base or a layout — both are read all over
 *  the place and having two names for this would guarantee the wrong one. */
export function hqLevel(baseOrLayout) {
  const layout = Array.isArray(baseOrLayout) ? baseOrLayout : layoutOf(baseOrLayout);
  const hq = layout.find(b => b.type === HQ_TYPE);
  return hq ? clampLevel(hq.level) : 1;
}

/** How many of this type you are allowed right now. */
export function allowedCount(baseOrLayout, type) {
  const row = HQ_LIMITS[type];
  if (!row) return 0;
  return row[hqLevel(baseOrLayout) - 1];
}

/** The first Headquarters level that allows this building at all, or null if
 *  it is available from the start. */
export function unlocksAt(type) {
  const row = HQ_LIMITS[type];
  if (!row) return null;
  const i = row.findIndex(n => n > 0);
  return i <= 0 ? null : i + 1;
}

/**
 * Why you cannot upgrade this building yet, or null.
 *
 * THE HEADQUARTERS IS EXEMPT FROM ITS OWN CEILING, which is not a special case
 * so much as the only way the gate can ever open — a building capped by its
 * own level is a building capped at the level it starts on, and the whole
 * progression would be sealed behind itself.
 */
export function upgradeBlockedReason(layout, index) {
  const b = layout?.[index];
  if (!b) return 'Nothing selected';
  const lvl = clampLevel(b.level);
  if (lvl >= MAX_LEVEL) return 'Fully upgraded';
  if (b.type === HQ_TYPE) return null;
  const cap = hqLevel(layout);
  if (lvl >= cap) return `Headquarters ${cap} caps this at level ${cap}`;
  return null;
}

/**
 * ── UPGRADING A WHOLE TYPE AT ONCE ──────────────────────────────────────────
 *
 * A base at Headquarters 15 holds NINETY WALLS. Levelling them one tap at a
 * time is ninety selections, ninety Upgrade buttons and ninety round trips to
 * the server, and it was reported as exactly that: having to go round clicking
 * on every wall.
 *
 * The plan is worked out HERE, pure, rather than in the screen — it decides
 * what a player is charged, and a number the screen invents is a number the
 * store never agreed to.
 *
 * ONE LEVEL EACH, LOWEST FIRST, and both halves of that are deliberate:
 *
 *   ONE LEVEL, not "spend everything I have". A button that empties a treasury
 *   is a button nobody taps twice, and tapping it again is now cheap. What the
 *   caller shows on it is exactly what it will do.
 *
 *   LOWEST FIRST, because the weakest wall is the one a raider walks through,
 *   and because it is also the cheapest — so a player who cannot afford the
 *   whole sweep gets the half that matters most for the least money. The two
 *   reasons happen to agree, which is the only reason this needs no setting.
 *
 * Anything the Headquarters caps is left out rather than refused later, which
 * is the same rule the tray follows: an offer that cannot be taken reads as the
 * editor being broken.
 */
export function bulkUpgradePlan(layout, type, coins = Infinity) {
  const list = Array.isArray(layout) ? layout : [];
  const able = list
    .map((b, i) => ({ b, i }))
    .filter(({ b, i }) => b?.type === type
      && upgradeCost(b.type, b.level) !== null
      && !upgradeBlockedReason(list, i))
    .sort((a, z) => clampLevel(a.b.level) - clampLevel(z.b.level));

  const indices = [];
  let cost = 0;
  for (const { b, i } of able) {
    const step = upgradeCost(b.type, b.level);
    if (cost + step > coins) break;
    indices.push(i);
    cost += step;
  }
  return { indices, cost, able: able.length, total: list.filter(b => b?.type === type).length };
}

/** The plan applied — a new layout, nothing mutated. */
export const applyBulkUpgrade = (layout, indices) => {
  const set = new Set(indices);
  return layout.map((b, i) => (set.has(i) ? { ...b, level: clampLevel(b.level) + 1 } : b));
};

/**
 * The most coins one write may spend, mirrored from firestore.rules.
 *
 * It matters here and nowhere else in the game, because every other purchase is
 * a single item well under it and a sweep of ninety walls is not: the dearest
 * one-level sweep is over twenty-three million, seven times what a single write
 * is allowed to move. So a sweep is PAID AND APPLIED IN BATCHES under this
 * number rather than as one refused write — see upgradeAll in baseStore.js.
 *
 * base.test.js holds it equal to the rules file. A copy nothing checks is how
 * this app has shipped a limit that refused the one purchase somebody had been
 * saving for.
 */
export const MAX_WARFARE_DEBIT = 3120000;

/** A sweep split into batches no single write would be refused for. */
export function bulkUpgradeBatches(layout, indices) {
  const out = [];
  let batch = [];
  let cost = 0;
  for (const i of indices) {
    const step = upgradeCost(layout[i].type, layout[i].level);
    if (batch.length && cost + step > MAX_WARFARE_DEBIT) {
      out.push({ indices: batch, cost });
      batch = [];
      cost = 0;
    }
    batch.push(i);
    cost += step;
  }
  if (batch.length) out.push({ indices: batch, cost });
  return out;
}

/**
 * What the NEXT Headquarters level opens up, as lines a player can read.
 *
 * Generated from the tables rather than written out, because a hand-written
 * "what's new" list is the first thing to go stale — this app has already
 * shipped a rules card advertising a paytable that had been cut months
 * earlier. `troopLines` is passed in by the caller because troops live in
 * raid.js, which imports this file and cannot be imported back.
 */
export function hqUnlockLines(level, troopLines = []) {
  const next = clampLevel(level) + 1;
  if (next > MAX_LEVEL) return [];
  const lines = [];
  for (const [type, row] of Object.entries(HQ_LIMITS)) {
    if (type === HQ_TYPE) continue;
    const was = row[next - 2];
    const now = row[next - 1];
    if (now <= was) continue;
    const d = BUILDINGS[type];
    lines.push(was === 0
      ? `${d.icon} ${d.name} unlocked`
      : `${d.icon} ${d.name} ${was} → ${now}`);
  }
  lines.push(...troopLines);
  lines.push(`⬆️ Everything upgradeable to level ${next}`);
  return lines;
}

/** The starting base, which is the one thing every new player has in common.
 *  Small, centred, and already raidable — an empty grid would make the first
 *  raid against you a formality and teach nothing. */
export function newBase() {
  return {
    layout: [
      { type: 'outpost', x: 5, y: 5, level: 1 },
      { type: 'vault', x: 5, y: 2, level: 1 },
      { type: 'mine', x: 3, y: 6, level: 1 },
      { type: 'mine', x: 8, y: 6, level: 1 },
      { type: 'cannon', x: 3, y: 3, level: 1 },
      { type: 'cannon', x: 7, y: 3, level: 1 },
    ],
    vault: 0,
    vaultAt: null,
    // The offensive half, which lives on the document rather than on the grid —
    // see CAMP_MAX. Written out at level 1 rather than left absent so a base
    // reads the same whether it was founded before troop levels existed or
    // after; every reader clamps a missing one to 1 anyway.
    camp: 1,
    troops: {},
    raids: 0,
    defended: 0,
    lost: 0,
  };
}

// ── THE VAULT ───────────────────────────────────────────────────────────────

/** Coins an hour, across every mine. */
export function ratePerHour(base) {
  return layoutOf(base)
    .filter(b => b.type === 'mine')
    .reduce((sum, b) => sum + BUILDINGS.mine.rate[clampLevel(b.level) - 1], 0);
}

/** The most this base's vaults can hold between them. */
export function vaultCap(base) {
  return layoutOf(base)
    .filter(b => b.type === 'vault')
    .reduce((sum, b) => sum + BUILDINGS.vault.holds[clampLevel(b.level) - 1], 0);
}

/**
 * What is actually in the vault right now: what was banked, plus what the
 * mines have produced since, capped.
 *
 * A pure function of two timestamps, like the turtle's satchel, so the screen
 * can tick it every second without asking the server and the server can
 * recompute the same number when it matters.
 */
export function vaultNow(base, now = Date.now()) {
  const stored = Math.max(0, Math.floor(Number(base?.vault) || 0));
  const since = tsMillis(base?.vaultAt);
  const cap = vaultCap(base);
  if (!since || !(now > since)) return Math.min(cap, stored);
  const hours = (now - since) / 3600000;
  return Math.min(cap, Math.floor(stored + ratePerHour(base) * hours));
}

/** How long until the vault is full, in millis — 0 if it already is. */
export function msUntilFull(base, now = Date.now()) {
  const rate = ratePerHour(base);
  const cap = vaultCap(base);
  const have = vaultNow(base, now);
  if (!rate || have >= cap) return 0;
  return Math.ceil(((cap - have) / rate) * 3600000);
}

/**
 * THE MOST ANY VAULT CAN EVER HOLD, and therefore the most a single raid can
 * ever legitimately pay.
 *
 * Mirrored by firestore.rules, which cannot see a base document while judging
 * a coin write and so must allow whatever the best legitimate one could be
 * carrying. Derived rather than typed for the reason every other ceiling in
 * this app is: a re-tune here that did not reach the rules would silently mean
 * the server refusing the biggest raid in the game, for exactly the player who
 * had invested most.
 */
export const MAX_VAULT =
  BUILDINGS.vault.holds[MAX_LEVEL - 1] * BUILDINGS.vault.max;

/**
 * The share of a vault a perfect raid takes.
 *
 * NOT ALL OF IT, and that is a deliberate kindness rather than a balance
 * accident. Losing everything to one raid you were asleep for is how a casual
 * player decides the game is not for them, and this family has more of those
 * than it has raiders. Half of a full vault is still the biggest single payday
 * outside a turtle escape.
 */
export const LOOT_SHARE = 0.5;

/** The most one raid can take from this base right now. */
export const lootAvailable = (base, now = Date.now()) =>
  Math.floor(vaultNow(base, now) * LOOT_SHARE);

/** The rules ceiling: a perfect raid on the fullest possible vault. */
export const MAX_LOOT = Math.floor(MAX_VAULT * LOOT_SHARE);

/**
 * THE FASTEST ANY BASE CAN FILL, in coins per hour.
 *
 * Mirrored twice in firestore.rules — isValidWarfareCollect bounds a collect by
 * elapsed time at this rate, and isWarfareRaidWrite uses it to work out how
 * much a treasury could have gained since `vaultAt` while judging what a raider
 * may leave behind.
 *
 * That second use is why this is now a named export rather than a number
 * remembered in two places. The raid rule did not account for accrual at all —
 * it compared the raider's write against the STORED vault, which is the total
 * as of vaultAt and smaller than the live one by exactly this rate times the
 * elapsed time. Honest raids were refused silently, and the raider was not paid.
 *
 * Derived, so a re-tune of the mine ladder or the mine limit cannot leave the
 * rules judging raids against a rate the game no longer has — rulesMirror.test
 * fails if the two stop agreeing.
 */
export const MAX_RATE_PER_HOUR =
  BUILDINGS.mine.rate[ECONOMY_MAX - 1] * BUILDINGS.mine.max;

// ── THE CAMP ────────────────────────────────────────────────────────────────

/**
 * HOW BIG AN ARMY YOU CAN TAKE, by camp level.
 *
 * MOVED OFF THE HEADQUARTERS, where it used to live. Hanging it there made one
 * upgrade improve both halves of the game, which sounded elegant and played
 * badly: the Headquarters is a 2x2 you have exactly one of and it is the first
 * anybody upgrades anyway, so the offensive half of the game had no decisions
 * in it at all. A camp of its own is a real choice — spend on walls and towers,
 * or on being able to knock somebody else's down.
 *
 * It is deliberately NOT a building on the grid. A camp is where your troops
 * live before they leave, so there is nothing for a raider to destroy: burning
 * it would only stop the defender attacking somebody else, which punishes the
 * victim twice and is nobody's idea of a good evening.
 */
export const CAMP_MAX = MAX_LEVEL;
export const ARMY_SPACE = ladder(12, 150).map(Math.round);
export const CAMP_COST = [0, ...ladder(1500, 1800000, MAX_LEVEL - 1)];

export const campLevel = (base) =>
  Math.min(CAMP_MAX, Math.max(1, Math.floor(Number(base?.camp) || 1)));

export const campSpace = (base) => ARMY_SPACE[campLevel(base) - 1];

/** What the next camp level costs, or null at the top. */
export function campUpgradeCost(base) {
  const next = campLevel(base) + 1;
  return next > CAMP_MAX ? null : CAMP_COST[next - 1];
}

/**
 * Why the camp cannot grow yet, or null. Gated by the Headquarters like
 * everything else — see HQ_LIMITS. Without this the camp is the one ladder you
 * could climb to the top on day one, and forty-two space of level 1 troops is
 * a worse army than twelve of level 6, so it would also be a trap.
 */
export function campBlockedReason(base) {
  const next = campLevel(base) + 1;
  if (next > CAMP_MAX) return 'Fully upgraded';
  const cap = hqLevel(base);
  if (next > cap) return `Headquarters ${cap} caps the camp at ${cap}`;
  return null;
}

// ── SHIELDS ─────────────────────────────────────────────────────────────────

/**
 * How long a base is left alone after it is beaten, in millis.
 *
 * Without this, the player with the weakest base is the one everybody raids,
 * repeatedly, all day — they lose every vault they ever fill and can never
 * climb out, which is a game that punishes being new. Eight hours means one
 * bad night is one bad night.
 */
export const SHIELD_MS = 8 * 3600000;

export const shieldMsLeft = (base, now = Date.now()) =>
  Math.max(0, (tsMillis(base?.shieldUntil) || 0) - now);

export const isShielded = (base, now = Date.now()) => shieldMsLeft(base, now) > 0;

// ── ODDS AND ENDS ───────────────────────────────────────────────────────────

/** Firestore timestamps, client Dates and plain millis all read the same. */
export function tsMillis(v) {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (v instanceof Date) return v.getTime();
  return 0;
}

/** What the base is worth as a target, used to match raiders against bases
 *  they can plausibly beat rather than against whoever happens to be next. */
export function baseStrength(base) {
  return layoutOf(base).reduce((sum, b) => {
    const d = def(b.type);
    const lvl = clampLevel(b.level);
    const offence = d.dps ? d.dps[lvl - 1] * 3 : 0;
    return sum + d.hp[lvl - 1] + offence;
  }, 0);
}
