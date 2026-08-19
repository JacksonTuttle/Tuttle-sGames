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
 * Twelve by twelve, and the number is a phone-screen decision before it is a
 * design one. A 12-wide grid at a comfortable tap target is about 26px a cell
 * on the narrowest phone this game is played on, which is the smallest thing a
 * thumb can reliably place a building onto. Sixteen would look better on a
 * desktop and be unusable on the device everybody actually plays on.
 */
export const GRID = 12;

/**
 * The buildings, and what each one is for.
 *
 * `size` is a square footprint in cells. `hp` and any combat numbers are given
 * per LEVEL as arrays, so a table is the whole balance rather than a formula
 * plus a fudge factor — the same reason turtle.js writes FORTUNE_MULT out by
 * hand.
 *
 * KIND drives everything the sim does with a building:
 *   'core'    the Outpost itself. Destroying it is worth a large slice of the
 *             raid on its own, and you always have exactly one.
 *   'vault'   holds the loot. What a raid is FOR.
 *   'mine'    produces into the vault while you are away.
 *   'defence' shoots at troops.
 *   'wall'    does nothing but stand in the way, which is the whole point.
 */
export const BUILDINGS = {
  outpost: {
    id: 'outpost', name: 'Headquarters', kind: 'core', icon: '🏰', size: 2,
    max: 1,
    hp: [800, 1100, 1500, 2000, 2700, 3600],
    desc: 'The heart of it, and the ceiling on everything else you own. Losing it loses most of the raid on its own.',
    cost: [0, 900, 3200, 10000, 30000, 88000],
  },
  vault: {
    id: 'vault', name: 'Treasury', kind: 'vault', icon: '💰', size: 2,
    max: 2,
    hp: [400, 560, 780, 1080, 1500, 2100],
    // What ONE vault at this level can hold. The raid ceiling in the rules is
    // derived from this — see MAX_VAULT.
    //
    // SIZED AGAINST THE MINES, not picked for the look of it. A cap far above
    // what production can fill means a vault that is never full, so raiders
    // find scraps and defending stops mattering; a cap far below it means the
    // vault caps out overnight and the mines are decoration. Every level here
    // is about a day's production for a base of that level, so the loop reads
    // the same at the bottom of the game as at the top.
    holds: [700, 1500, 3000, 5500, 9000, 15000],
    desc: 'Holds what your mines bring in. Raiders can take from here and nowhere else.',
    cost: [600, 2000, 6000, 17000, 48000, 130000],
  },
  mine: {
    id: 'mine', name: 'Coin Mine', kind: 'mine', icon: '⛏️', size: 1,
    max: 4,
    hp: [200, 280, 390, 540, 750, 1040],
    // Coins per hour, per mine.
    //
    // THIS IS THE ONLY FAUCET IN THE WHOLE GAME — everything else a raid moves
    // comes out of somebody else's vault — so it is the number the economy is
    // actually set by. Four maxed mines make about 30,000 a day, which is
    // roughly a quarter of a maxed turtle. Deliberately small: the appeal here
    // is meant to be the raiding, and a second six-figure income would devalue
    // every hour anybody has already spent on the turtle.
    rate: [20, 40, 75, 130, 210, 320],
    desc: 'Fills the vault while you are away. Does not defend itself.',
    cost: [400, 1400, 4200, 12000, 34000, 95000],
  },
  cannon: {
    id: 'cannon', name: 'Bolt Tower', kind: 'defence', icon: '🗼', size: 2,
    max: 4,
    hp: [420, 590, 820, 1140, 1580, 2200],
    dps: [22, 32, 46, 66, 94, 134],
    range: [3.5, 3.5, 4, 4, 4.5, 4.5],
    splash: 0,
    desc: 'Steady single-target damage. The backbone of any layout.',
    cost: [350, 1200, 3600, 10500, 30000, 85000],
  },
  mortar: {
    id: 'mortar', name: 'Catapult', kind: 'defence', icon: '🪨', size: 2,
    max: 3,
    hp: [340, 480, 670, 930, 1290, 1800],
    dps: [14, 20, 29, 42, 60, 86],
    range: [5.5, 5.5, 6, 6, 6.5, 6.5],
    // Hits everything within this radius of its target. What answers a crowd
    // of cheap troops, and the reason Grunts alone stop working.
    splash: 1.4,
    desc: 'Long range, hits a whole group at once. Slow, and useless up close.',
    cost: [600, 2000, 5800, 17000, 48000, 135000],
  },
  tesla: {
    id: 'tesla', name: 'Spike Trap', kind: 'defence', icon: '🪤', size: 1,
    max: 3,
    hp: [260, 370, 510, 710, 990, 1380],
    dps: [34, 49, 70, 100, 143, 204],
    range: [2.5, 2.5, 2.5, 3, 3, 3],
    splash: 0,
    desc: 'Short range and vicious. Buried inside a layout, it ruins a push.',
    cost: [500, 1700, 5000, 14500, 41000, 115000],
  },
  wall: {
    id: 'wall', name: 'Wall', kind: 'wall', icon: '🧱', size: 1,
    max: 40,
    hp: [300, 500, 850, 1400, 2300, 3800],
    desc: 'Does nothing except stand in the way. That is the entire job.',
    cost: [30, 110, 400, 1400, 4600, 15000],
  },
};

export const BUILDING_IDS = Object.keys(BUILDINGS);
export const MAX_LEVEL = 6;

/** Every building, in the order the build menu should show them. */
export const BUILD_MENU = ['wall', 'cannon', 'mortar', 'tesla', 'mine', 'vault', 'outpost'];

const def = (type) => BUILDINGS[type] || null;

/** A level clamped into the table, so a corrupt document cannot index off the
 *  end of an array and hand somebody an undefined amount of hit points. */
export const clampLevel = (lvl) =>
  Math.min(MAX_LEVEL, Math.max(1, Math.floor(Number(lvl) || 1)));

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
export function placeBlockedReason(layout, type, x, y, ignoreIndex = -1) {
  const d = def(type);
  if (!d) return 'Not a building';
  if (x < 0 || y < 0 || x + d.size > GRID || y + d.size > GRID) return 'Off the grid';
  const others = layout.filter((_, i) => i !== ignoreIndex);
  const allowed = allowedCount(layout, type);
  if (allowed <= 0) {
    return `${d.name} needs Headquarters ${unlocksAt(type)}`;
  }
  if (others.filter(b => b.type === type).length >= allowed) {
    return allowed < d.max
      ? `Headquarters ${hqLevel(layout)} allows ${allowed} — upgrade it for more`
      : `You can only have ${allowed} ${allowed === 1 ? '' : 'of those'}`.trim();
  }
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
  outpost: [1, 1, 1, 1, 1, 1],
  vault:   [1, 1, 2, 2, 2, 2],
  mine:    [2, 2, 3, 4, 4, 4],
  cannon:  [2, 2, 3, 3, 4, 4],
  mortar:  [0, 1, 1, 2, 3, 3],
  tesla:   [0, 0, 1, 2, 3, 3],
  wall:    [10, 16, 22, 28, 34, 40],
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
export const CAMP_MAX = 6;
export const ARMY_SPACE = [12, 16, 21, 27, 34, 42];
export const CAMP_COST = [0, 1500, 5000, 15000, 44000, 125000];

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
