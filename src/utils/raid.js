/**
 * raid.js — the battle itself: troops, pathing, defences firing, and what a
 * raid is finally worth.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * THE SIM IS A PURE FUNCTION OF STATE AND A TICK. NOTHING IN HERE TOUCHES
 * REACT, FIRESTORE OR THE CLOCK.
 * ─────────────────────────────────────────────────────────────────────────
 *
 * `startRaid` builds a state, `step` advances it by a fixed slice of time, and
 * the screen draws whatever the state currently says. That split is not tidiness
 * — it is the only way a battle with pathfinding, splash damage and live
 * deployment is testable at all. A sim tangled into a component can only be
 * checked by rendering it and squinting, which is how "the troops all walk into
 * a wall and stop" ships.
 *
 * FIXED TIMESTEP, never a frame delta. A phone that drops frames would
 * otherwise produce a different battle from the same inputs — troops teleporting
 * through a wall on a stutter, or a defence getting a free second of fire while
 * the tab was backgrounded. The screen accumulates real time and calls `step`
 * a whole number of times; the battle is identical on a fast phone and a slow
 * one.
 *
 * ── WHAT IS AND IS NOT VERIFIED ─────────────────────────────────────────────
 *
 * None of this is verified by anything. It runs on the attacker's device and
 * the server has no idea what happened — the same position tiger.js is in, and
 * for the same reason: there is no clock and no witness. What is bounded is the
 * MONEY, in three places at once:
 *
 *   · a raid can only take from the defender's VAULT, and vaults cap out;
 *   · LOOT_SHARE means even a perfect raid leaves half of it;
 *   · the rules hold a loot claim to MAX_LOOT on its own stamp and cooldown.
 *
 * So the worst a forged battle achieves is what an honest perfect raid already
 * would, which is the most any unverifiable game can promise.
 */

import {
  GRID, BUILDINGS, layoutOf, buildingHp, clampLevel, cellsOf,
  lootAvailable, LOOT_SHARE, campSpace, ARMY_SPACE, hqLevel,
  MAX_LEVEL, ladder,
} from './base';

export { ARMY_SPACE };

/**
 * THE TWENTY TROOPS.
 *
 * A roster is only a roster if every entry answers something the others cannot
 * — otherwise it is four troops and sixteen decoys, and the player's only
 * decision is which numbers are biggest. So each one below is defined by the
 * PROBLEM it solves, and the problems come from the twenty defences:
 *
 *   · WALLS         the Ram goes through them, the Sapper deletes one and
 *                   dies, the Tunneler goes under, and everything that flies
 *                   ignores them entirely.
 *   · AIR COVER     half this roster flies, which beats a base that spent
 *                   everything on Bolt Towers and loses to one Sky Piercer.
 *   · SPLASH        a Catapult eats a swarm, so the answer to a Catapult is
 *                   something big and single, and the answer to that is
 *                   something small and numerous. The roster has to hold both.
 *   · REACH         the Longshot Perch outranges most of the roster; the
 *                   Archer, Tide Caller and Reef Witch are what shoot back.
 *   · SOAK          somebody has to be shot at. That is the Shellbreaker, the
 *                   Stone Shell and the Leviathan, in ascending order of how
 *                   much of your camp they eat.
 *
 * `housing` is what one costs against your camp space, and it is the only real
 * constraint on a raid — twelve for a Leviathan means a whole army of nothing
 * else at the top of the game.
 *
 * FLAGS, and each one is a mechanic the sim implements and a test proves:
 *   `flying`   walls do not slow it, and only a defence that can shoot air can
 *              touch it at all.
 *   `burrows`  goes UNDER walls without flying — a ground target that a wall
 *              ring does not stop.
 *   `splash`   hits everything within this radius of what it hit.
 *   `heals`    heals nearby troops instead of attacking anything.
 *   `deathDamage`  goes off when it dies, which is the entire point of a Sapper.
 *   `prefers`  'any' | 'wall' | 'defence' | 'vault' | 'core'.
 */
export const TROOPS = {
  // ── ONE SPACE ─────────────────────────────────────────────────────────────
  grunt: {
    id: 'grunt', name: 'Footsoldier', icon: '🗡️', housing: 1,
    hp: 90, dps: 20, speed: 2.2, range: 0.8, prefers: 'any', wallMult: 1,
    desc: 'Cheap and quick. Attacks whatever is nearest, walls included.',
  },
  scout: {
    id: 'scout', name: 'Sand Scout', icon: '👟', housing: 1,
    hp: 55, dps: 26, speed: 3.4, range: 0.8, prefers: 'any', wallMult: 0.5,
    desc: 'The fastest thing in the game and made of paper. Gets somewhere before the towers finish turning.',
  },
  archer: {
    id: 'archer', name: 'Archer', icon: '🏹', housing: 1,
    hp: 60, dps: 24, speed: 2.0, range: 3.2, prefers: 'any', wallMult: 0.4,
    desc: 'Shoots over walls, so a compartment that stops a Footsoldier does not stop her.',
  },
  swarmling: {
    id: 'swarmling', name: 'Gnat Swarm', icon: '🦟', housing: 1,
    hp: 45, dps: 22, speed: 2.6, range: 0.9, prefers: 'any', wallMult: 0.2,
    flying: true,
    desc: 'Flies, so no wall matters. Dies to anything that can hit air, and there are always more.',
  },
  sapper: {
    id: 'sapper', name: 'Sapper', icon: '🧨', housing: 1,
    hp: 70, dps: 8, speed: 2.4, range: 0.7, prefers: 'wall', wallMult: 1,
    // Goes off when it dies, which is how it is meant to be used: it does
    // almost nothing while alive and takes a wall with it when it does not.
    deathDamage: 900, deathRadius: 1.3,
    desc: 'Runs at a wall and explodes on it. Feeble alive, and the cheapest hole in the game.',
  },

  // ── TWO SPACES ────────────────────────────────────────────────────────────
  ram: {
    id: 'ram', name: 'Battering Ram', icon: '🪵', housing: 2,
    hp: 260, dps: 14, speed: 1.5, range: 0.8, prefers: 'wall', wallMult: 12,
    desc: 'Goes straight for walls and goes through them. Feeble against anything else.',
  },
  thief: {
    id: 'thief', name: 'Coin Snatcher', icon: '🪙', housing: 2,
    hp: 130, dps: 30, speed: 3.0, range: 0.8, prefers: 'vault', wallMult: 0.3,
    desc: 'Ignores everything and runs at the Treasury. What you bring when you want the coins and not the stars.',
  },
  lancer: {
    id: 'lancer', name: 'Lancer', icon: '🐎', housing: 2,
    hp: 190, dps: 44, speed: 2.9, range: 0.9, prefers: 'defence', wallMult: 0.3,
    desc: 'Fast, and only interested in the towers. Reaches them before a Shellbreaker has crossed the grass.',
  },
  bomber: {
    id: 'bomber', name: 'Bombardier', icon: '💥', housing: 2,
    hp: 150, dps: 26, speed: 1.9, range: 2.4, prefers: 'any', wallMult: 0.6,
    splash: 1.3,
    desc: 'Lobs shells into a crowd of buildings. Slow, and clears a compartment on its own.',
  },
  hound: {
    id: 'hound', name: 'Sea Hound', icon: '🐕', housing: 2,
    hp: 170, dps: 38, speed: 3.1, range: 0.9, prefers: 'defence', wallMult: 0.2,
    flying: true,
    desc: 'Flies straight at the defences and gets there first. The opening that beats a slow base.',
  },

  // ── THREE AND FOUR SPACES ─────────────────────────────────────────────────
  miner: {
    id: 'miner', name: 'Tunneler', icon: '⛏️', housing: 3,
    hp: 300, dps: 42, speed: 1.8, range: 0.8, prefers: 'core', wallMult: 0.3,
    // Goes UNDER walls without flying, so a wall ring does nothing and a Sky
    // Piercer does nothing either. The answer to both at once, slowly.
    burrows: true,
    desc: 'Tunnels under the walls and comes up at the Headquarters. No wall stops it and no air defence can see it.',
  },
  hawk: {
    id: 'hawk', name: 'Sky Raider', icon: '🦅', housing: 3,
    hp: 340, dps: 46, speed: 2.4, range: 1.0, prefers: 'any', wallMult: 0.2,
    flying: true,
    desc: 'A real flier rather than a swarm of them. Beats any base that forgot air cover.',
  },
  wizard: {
    id: 'wizard', name: 'Tide Caller', icon: '🌊', housing: 3,
    hp: 210, dps: 52, speed: 1.9, range: 3.4, prefers: 'any', wallMult: 0.5,
    splash: 1.5,
    desc: 'Ranged, splashing, and fragile. Stands behind the wall the Rams opened and empties the compartment.',
  },
  balloon: {
    id: 'balloon', name: 'Drift Bomb', icon: '🎈', housing: 3,
    hp: 240, dps: 66, speed: 1.1, range: 0.9, prefers: 'defence', wallMult: 0.2,
    flying: true, splash: 1.2, deathDamage: 260, deathRadius: 1.4,
    desc: 'Drifts slowly to the nearest tower and takes the neighbours with it, alive or dead.',
  },
  valkyrie: {
    id: 'valkyrie', name: 'Whirl Guard', icon: '🌀', housing: 4,
    hp: 520, dps: 58, speed: 2.1, range: 1.1, prefers: 'any', wallMult: 0.7,
    splash: 1.4,
    desc: 'Wades in and hits everything around it at once. The middle of a push rather than the front of one.',
  },
  healer: {
    id: 'healer', name: 'Shell Mender', icon: '💚', housing: 4,
    hp: 400, dps: 0, speed: 2.0, range: 3.0, prefers: 'any', wallMult: 0,
    // Attacks nothing at all. Behind a Stone Shell it roughly doubles how long
    // the push lasts; on its own it achieves precisely nothing.
    heals: 40, healRadius: 2.6,
    desc: 'Attacks nothing and keeps everyone else alive. Worthless alone, and the difference behind a Stone Shell.',
  },
  witch: {
    id: 'witch', name: 'Reef Witch', icon: '🧙', housing: 4,
    hp: 360, dps: 78, speed: 1.7, range: 3.8, prefers: 'defence', wallMult: 0.3,
    desc: 'The longest reach in the roster, aimed at the towers. Outranges everything except a Longshot Perch.',
  },

  // ── THE BIG ONES ──────────────────────────────────────────────────────────
  // The Shellbreaker's wallMult is the one number keeping this roster honest.
  // At 0.6 a maxed one chewed a maxed wall in under five seconds, so eight of
  // them — the whole camp, one troop, no thought — three starred a maxed base
  // from three different deployments. A troop that soaks the fire AND kills
  // the guns AND opens the wall is not a roster, it is the answer.
  brute: {
    id: 'brute', name: 'Shellbreaker', icon: '🛡️', housing: 5,
    hp: 900, dps: 32, speed: 1.2, range: 0.9, prefers: 'defence', wallMult: 0.12,
    desc: 'Slow and enormous, and only ever goes for defences. Soaks the fire, but cannot break a wall — bring a Ram to let it in.',
  },
  golem: {
    id: 'golem', name: 'Stone Shell', icon: '🗿', housing: 8,
    hp: 2200, dps: 40, speed: 0.9, range: 0.9, prefers: 'defence', wallMult: 0.12,
    deathDamage: 500, deathRadius: 2,
    desc: 'Twice the Shellbreaker and slower than walking. Bursts when it finally goes down.',
  },
  titan: {
    id: 'titan', name: 'Leviathan', icon: '🐋', housing: 12,
    hp: 4200, dps: 70, speed: 0.8, range: 1.2, prefers: 'defence', wallMult: 0.15,
    splash: 1.2,
    desc: 'The biggest thing in the game. A whole camp is barely ten of them, and a Flame Spire still melts one.',
  },
};

export const TROOP_IDS = Object.keys(TROOPS);

/**
 * TROOP LEVELS.
 *
 * Every troop upgrades six times, and a level multiplies BOTH its health and
 * its damage. Both halves matter and for different reasons: damage alone makes
 * a stronger army that still evaporates to a Catapult, and health alone makes
 * one that survives to achieve nothing.
 *
 * NOTHING HERE CAN RAISE A PAYOUT, which is why this needed no security work at
 * all. Loot is the defender's available treasury times how much of their base
 * you flattened, and flattening caps at all of it — so the best possible army
 * in the game takes exactly what a lucky one with cheap troops takes, just more
 * reliably. What upgrades buy is consistency against harder bases.
 *
 * ── THE SLOPE, WHICH IS THE PART THAT MATTERS ───────────────────────────────
 *
 * 5.4x at the top is not a feel-good number, it is the DEFENCE ladder read off
 * base.js. Across their six levels buildings gain about 5.2x their hit points
 * and defences about 6.1x their damage. This table shipped at 3.1x.
 *
 * Two ladders with different slopes is a game that gets harder the more both
 * sides upgrade, and at the top it is unwinnable by arithmetic rather than by
 * anybody's choices: a maxed army played perfectly against a maxed base
 * finished at 47% and no stars, and no strategy closes a structural gap of
 * two. Now a maxed army CAN take a maxed base — with the right army, deployed
 * in the right order, and not otherwise.
 *
 * If a building table is ever re-tuned, this number moves with it. There is a
 * case in raid.test.js that fails when it does not, because the symptom of
 * getting this wrong is not an exception anywhere — it is a game nobody at the
 * top of it can win, which reads as difficulty until somebody does the sums.
 */
export const TROOP_MAX_LEVEL = MAX_LEVEL;
export const TROOP_MULT = ladder(1, 40);

/**
 * What each level costs, indexed by the level you are going TO. Level 1 is
 * free: a troop costs nothing once your Headquarters has unlocked it, so the
 * only currency in the roster is the HQ itself. See TROOP_UNLOCK.
 *
 * Priced against housing, so the Shellbreaker at five spaces costs about four
 * times what a Footsoldier does. Otherwise the cheapest troop to upgrade would
 * also be the most efficient and there would be one right answer.
 */
export const TROOP_COST = Object.fromEntries(TROOP_IDS.map(id => {
  // PRICED AGAINST HOUSING, so a Leviathan at twelve spaces costs about twelve
  // times what a Footsoldier does. Otherwise the cheapest troop to upgrade
  // would also be the most efficient and there would be one right answer.
  //
  // Index is the level you are going TO, and index 0 is zero: a troop costs
  // nothing once the Headquarters has unlocked it, so the only currency in the
  // roster itself is the HQ.
  const h = TROOPS[id].housing;
  return [id, [0, ...ladder(400 * h, 260000 * h, MAX_LEVEL - 1)]];
}));

/**
 * WHICH TROOPS YOU HAVE AT ALL, by Headquarters level.
 *
 * This reverses a decision made when the roster was written, and the reversal
 * is worth recording rather than quietly overwriting. The original argument
 * was that everybody should start with all four, because "a roster you have to
 * buy into is a roster where the first raid is fought with one troop and
 * teaches nothing". That is still true of a roster of ONE.
 *
 * So the gate starts at two, not one. A Footsoldier and an Archer are already
 * a real choice — bodies against a wall, or damage that goes over it — so the
 * first raid still teaches something. The Ram and the Shellbreaker are what
 * the first two Headquarters upgrades buy, and they are the two troops that
 * change how a raid is played rather than how hard it hits.
 */
export const TROOP_UNLOCK = {
  grunt: 1, archer: 1,
  ram: 2, scout: 2,
  swarmling: 3, sapper: 3,
  thief: 4,
  lancer: 5, bomber: 5,
  hound: 6,
  brute: 7,
  miner: 8,
  wizard: 9,
  hawk: 10,
  valkyrie: 11,
  balloon: 12,
  healer: 13,
  witch: 13,
  golem: 14,
  titan: 15,
};

/** Is this troop unlocked for this base? */
export const troopUnlocked = (base, id) =>
  !!TROOPS[id] && hqLevel(base) >= TROOP_UNLOCK[id];

/** The troops this base may actually bring, in roster order. */
export const unlockedTroops = (base) => TROOP_IDS.filter(id => troopUnlocked(base, id));

export const troopLevel = (levels, id) =>
  Math.min(TROOP_MAX_LEVEL, Math.max(1, Math.floor(Number(levels?.[id]) || 1)));

/** What the next level of a troop costs, or null at the top. */
export function troopUpgradeCost(levels, id) {
  if (!TROOPS[id]) return null;
  const next = troopLevel(levels, id) + 1;
  return next > TROOP_MAX_LEVEL ? null : TROOP_COST[id][next - 1];
}

/**
 * Why a troop cannot be upgraded yet, or null.
 *
 * Two different gates and they say different things, which matters: "you have
 * not unlocked this" and "you have it but cannot train it further" send a
 * player to the same place — the Headquarters — for reasons they would
 * otherwise have to guess at.
 */
export function troopUpgradeBlockedReason(base, levels, id) {
  if (!TROOPS[id]) return 'No such troop';
  const cap = hqLevel(base);
  if (!troopUnlocked(base, id)) {
    return `Unlocks at Headquarters ${TROOP_UNLOCK[id]}`;
  }
  const next = troopLevel(levels, id) + 1;
  if (next > TROOP_MAX_LEVEL) return 'Fully upgraded';
  if (next > cap) return `Headquarters ${cap} caps this at level ${cap}`;
  return null;
}

/** A troop's real numbers at its level. */
export function troopStats(levels, id) {
  const t = TROOPS[id];
  if (!t) return null;
  const mult = TROOP_MULT[troopLevel(levels, id) - 1];
  return {
    ...t,
    level: troopLevel(levels, id),
    hp: Math.round(t.hp * mult),
    dps: Math.round(t.dps * mult),
    heals: Math.round((t.heals || 0) * mult),
  };
}

/**
 * How much army you can bring.
 *
 * This used to hang off the Headquarters, and moving it to a camp of its own is what
 * gave the offensive half of the game any decisions in it — see CAMP_COST in
 * base.js for the argument.
 */
export const armySpace = (base) => campSpace(base);

/** What an army costs in housing. */
export const armyCost = (army) =>
  TROOP_IDS.reduce((sum, id) => sum + (army?.[id] || 0) * TROOPS[id].housing, 0);

/** Can this army be brought to this base? A reason, not a boolean. */
export function armyBlockedReason(base, army) {
  const cost = armyCost(army);
  if (cost <= 0) return 'Pick some troops first';
  const space = armySpace(base);
  if (cost > space) return `That is ${cost - space} over your camp space`;
  return null;
}

// ── THE SIM ─────────────────────────────────────────────────────────────────

/** One tick, in millis. 100ms is twenty times finer than anything a player can
 *  perceive and cheap enough to run a whole battle in a test in milliseconds. */
export const TICK_MS = 100;

/** How long a raid lasts before it is called. Long enough to walk in from the
 *  edge and break something; short enough to play standing at a bus stop. */
export const RAID_MS = 120000;

/**
 * HOW LONG A SHOT STAYS ON SCREEN, in millis.
 *
 * The sim used to apply damage silently, which meant the single most common
 * question about this game was "what is attacking my troops" — a raid looked
 * like troops walking into a base and evaporating for no visible reason. The
 * numbers were all correct and none of them were on screen.
 *
 * So every shot is now RECORDED as well as applied, and the screen draws a
 * beam from whatever fired to whatever it hit. Two hundred and fifty millis is
 * about two and a half ticks: long enough to read on a phone, short enough
 * that a base with forty towers is a rhythm rather than a solid sheet.
 *
 * BOUNDED, and that matters more than it looks. A twelve-hundred-tick raid
 * with forty defences firing twice a second is tens of thousands of shots; an
 * array that only ever grows is a phone that gets slower the longer the battle
 * runs, which is exactly the wrong direction. Expired shots are dropped at the
 * top of every tick, so what is held is one window's worth.
 */
export const SHOT_MS = 250;

/**
 * A small deterministic random, so a test can pin a whole battle.
 *
 * Every roll in this app is injectable for the same reason, and it matters more
 * here than anywhere: an assertion about a two-minute battle with forty moving
 * parts is worthless if the battle is different every run.
 */
export function makeRng(seed = 1) {
  // THE SEED IS MIXED AND THE GENERATOR WARMED UP, and both are load-bearing.
  //
  // A raw xorshift fed a small number returns a small number FIRST: seeds 0
  // through 299 all produced a first draw under a third, so anything choosing
  // between three options on its first call chose the first option three
  // hundred times out of three hundred. That is not a weak distribution, it is
  // no distribution at all, and it is invisible unless somebody counts —
  // generated raids picked the same difficulty every day and the test that
  // asserted "never the hardest first" passed for entirely the wrong reason.
  //
  // Consecutive seeds are the normal case here, not an edge one: a day's three
  // bases are seeded day+0, day+7919, day+15838, and a raid is seeded from a
  // clock. So the mix below scatters nearby seeds apart, and three discarded
  // draws let the state avalanche before anybody reads it.
  let s = ((Math.floor(seed) || 1) >>> 0);
  s = Math.imul(s ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  const next = () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
  next(); next(); next();
  return next;
}

/** The centre of a building, in grid coordinates. */
export function centreOf(b) {
  const size = BUILDINGS[b.type]?.size || 1;
  return { x: b.x + size / 2, y: b.y + size / 2 };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Set a raid up. `base` is the DEFENDER's document; nothing here mutates it.
 *
 * Buildings become sim objects with their own hit points. The layout is read
 * through layoutOf, so a base document written by somebody else's client — or
 * by a console — cannot put an unknown building or an off-grid coordinate into
 * this loop.
 */
export function startRaid(base, army, seed = 1, levels = null) {
  const buildings = layoutOf(base).map((b, i) => ({
    ...b, id: i, hp: buildingHp(b), maxHp: buildingHp(b),
    kind: BUILDINGS[b.type].kind,
    // A trap fires once and is gone. Tracked on the state rather than by
    // zeroing its hit points, because a spent trap is still a building that
    // has to be destroyed for the raid to count as complete — otherwise
    // setting one off would hand the raider free destruction.
    spent: false,
    cooldown: 0,
    // WHICH WAY IT IS POINTING, in degrees clockwise from east — the same
    // bearing the sprites are drawn along. Zero to start, so a base that has
    // not been shot at yet looks exactly as it does in the editor.
    aim: 0,
  }));
  return {
    t: 0,
    buildings,
    // How many walls are up. The path fields are cached against this, so the
    // moment one comes down every route is recomputed.
    wallsStanding: buildings.filter(b => b.kind === 'wall').length,
    troops: [],
    // What is left to deploy, decremented as you tap.
    reserve: { ...Object.fromEntries(TROOP_IDS.map(id => [id, 0])), ...army },
    // The ATTACKER's troop levels. Carried on the state rather than looked up
    // per tick, and resolved onto each troop as it lands — see deploy.
    //
    // COPIED, NOT HELD BY REFERENCE. The line above is the whole point of this
    // field — a troop whose numbers changed under it mid-raid — and holding
    // the caller's object gave that away for free: an upgrade landing during a
    // battle would reach every troop deployed after it, so half an army would
    // be fighting at one level and half at another. The screen happens to hand
    // in a snapshot of its own today, which is exactly the kind of safety that
    // is one refactor from gone.
    levels: { ...(levels || {}) },
    rng: makeRng(seed),
    over: false,
    events: [],
    // What fired at what, this instant. Drawn by the screen and dropped as it
    // ages — see SHOT_MS.
    shots: [],
  };
}

/** Everything still standing. */
/**
 * What is left that is worth anything.
 *
 * WALLS DO NOT COUNT, for the same reason they do not count toward destruction
 * — and leaving them in here was the other half of that change, missed at the
 * time. A raid that had flattened every real building went on running for the
 * rest of its two minutes while the troops chewed through sixty bricks that
 * were worth nothing, because the end condition asked whether ANY building
 * still stood. The player had already won and was watching a demolition.
 */
const alive = (s) => s.buildings.filter(b => b.hp > 0 && b.kind !== 'wall');

/**
 * HOW MUCH ROOM YOU HAVE TO LEAVE ROUND THE BASE, in cells.
 *
 * DEPLOYMENT USED TO BE EDGE-ONLY, and that rule was doing one job worth
 * keeping and one worth dropping. The job worth keeping: a player who can drop
 * troops anywhere drops them next to the vault, and every wall in the game
 * becomes decoration. The job worth dropping: on a 14x14 board holding a base
 * that fits inside ten of those cells, the raider was pinned to a one-cell
 * picture frame and the whole middle of the field — ground with nothing built
 * on it for six cells in any direction — was off limits for no reason anybody
 * could name.
 *
 * A CLEARANCE IS THE RULE THAT KEEPS THE FIRST JOB WITHOUT THE SECOND. Stay a
 * block off anything standing and you may stand wherever you like. A base
 * packed tight has no cell inside it a block clear of its own bricks, so there
 * is still nowhere to drop but beside it; a base with a courtyard in the
 * middle can be dropped into, which is a thing the defender chose and can
 * unchoose. Both of those are layout decisions, which is the point — under the
 * old rule the layout could not affect where troops landed at all.
 */
export const DEPLOY_CLEAR = 1;

/**
 * Does this building hold troops off?
 *
 * TRAPS DO NOT, and that is deliberate twice over. A trap is hidden from the
 * raider, so a trap that refused a tap would refuse it for a reason the player
 * cannot see — and the moment you draw the refused ground you have drawn the
 * trap. Ignoring them entirely means the keep-out looks exactly as it would if
 * the trap were not there, which is the only version that leaks nothing. It
 * also means you can drop a troop straight onto one and set it off, which is
 * what a trap is for.
 *
 * RUBBLE DOES NOT EITHER. A building at zero hit points is gone, and the
 * ground it was standing on opens up for the rest of the raid.
 */
export const blocksDeploy = (b) => !!b && !BUILDINGS[b.type]?.once && !(b.hp <= 0);

/**
 * Cells between a point and a building's footprint — negative inside it.
 *
 * Chebyshev rather than straight-line: the gap is measured per axis and the
 * bigger one wins, so the clear zone is a square ring one cell thick rather
 * than a circle. A circle would leave the diagonals at a building's corners
 * legal and its flat sides not, which is not a rule anyone could read off a
 * board.
 */
export function deployGap(b, x, y) {
  const size = BUILDINGS[b.type]?.size || 1;
  return Math.max(b.x - x, x - (b.x + size), b.y - y, y - (b.y + size));
}

/**
 * THE EDGE IS ALWAYS LEGAL, whatever is built on it.
 *
 * Not nostalgia for the old rule — a guarantee. The clearance on its own can
 * be satisfied by nowhere at all: a base built wall to wall across the board
 * would leave no cell a block clear of anything, and a raid you cannot deploy
 * into is a raid that is lost before it starts. Keeping the picture frame
 * means there is always somewhere to stand, so the clearance is only ever
 * extra room and can never take the game away.
 */
export const onDeployEdge = (x, y) =>
  x <= 0.75 || y <= 0.75 || x >= GRID - 0.75 || y >= GRID - 0.75;

/** Whether troops may land here, given everything currently standing. */
export const canDeployAt = (buildings, x, y) =>
  onDeployEdge(x, y)
  || buildings.every(b => !blocksDeploy(b) || deployGap(b, x, y) >= DEPLOY_CLEAR);

/** Put a troop on the field. */
export function deploy(state, troopId, x, y) {
  if (state.over) return { ok: false, reason: 'The raid is over' };
  const t = TROOPS[troopId];
  if (!t) return { ok: false, reason: 'No such troop' };
  if (!(state.reserve[troopId] > 0)) return { ok: false, reason: 'None left' };
  if (!canDeployAt(state.buildings, x, y)) {
    return { ok: false, reason: 'Too close to the base' };
  }
  state.reserve[troopId] -= 1;
  // RESOLVED ONCE, HERE, rather than looked up every tick. A troop that read
  // its level out of the state on each of twelve hundred ticks would also be a
  // troop whose numbers changed under it if the document updated mid-raid.
  const at = troopStats(state.levels, troopId);
  state.troops.push({
    id: `${troopId}-${state.troops.length}`,
    type: troopId, x, y, hp: at.hp, maxHp: at.hp, dps: at.dps,
    // WHAT LEVEL THIS ONE IS, resolved here with everything else about it.
    // Only the screen reads it — a troop wears its upgrades, the same way a
    // building does — but it belongs on the troop rather than being looked up
    // per frame, for the same reason its numbers do: the levels prop can
    // change under a raid that is already running, and a sprite that changed
    // kit mid-battle would be showing something that is not fighting.
    lvl: troopLevel(state.levels, troopId),
    // Healing scales with the level like everything else, or a maxed Shell
    // Mender would be keeping a maxed Leviathan alive with level 1 numbers.
    heal: (TROOPS[troopId].heals || 0) * TROOP_MULT[troopLevel(state.levels, troopId) - 1],
    target: null, cooldown: 0,
  });
  return { ok: true };
}

/**
 * Play a deployment script forward to wherever the clock has got to.
 *
 * A SCRIPT IS WHAT MAKES A BATTLE REPLAYABLE. Nothing is recorded frame by
 * frame anywhere in this game — the sim is a pure function of a state and a
 * tick, so given the same layout, army, levels and seed, the only thing that
 * can make two runs differ is WHEN troops landed. Record that and the battle
 * can be run again exactly; the receipt carries a script rather than a film.
 *
 * `from` is the cursor into the script, returned so the caller can carry it to
 * the next tick instead of rescanning the whole list every time.
 *
 * THE ROUNDING IS NOT COSMETIC. Script times are in SECONDS, and a tick is
 * 100ms, so a troop dropped at 3050ms is stored as 3.05 — and 3.05 * 1000 is
 * 3050.0000000000005 in binary floating point, which is not <= 3050. Without
 * the round, every deploy whose tick does not land on a whole tenth of a second
 * replays exactly one tick late, and a replay that runs one tick out of step is
 * a replay of a different battle.
 */
export function deployDue(state, script, from = 0) {
  let i = from;
  while (i < script.length && Math.round(script[i][0] * 1000) <= state.t) {
    const [, id, x, y] = script[i];
    deploy(state, id, x, y);
    i += 1;
  }
  return i;
}

/** One entry for the script above, taken at the instant a troop lands. */
export const scriptEntry = (state, troopId, x, y) => [state.t / 1000, troopId, x, y];

/**
 * WHAT A TROOP WANTS TO HIT.
 *
 * Preference first, then distance. A Brute walks past a vault to reach a
 * cannon, which is the entire reason to bring one; a Ram walks past everything
 * to reach a wall. When nothing preferred is left they fall back to nearest,
 * because a troop standing still because its favourite is gone is a troop that
 * looks broken.
 */
export function pickTarget(troop, buildings) {
  const t = TROOPS[troop.type];
  const standing = buildings.filter(b => b.hp > 0);
  if (!standing.length) return null;
  const preferred = t.prefers === 'any'
    ? []
    : standing.filter(b => b.kind === t.prefers);
  // WALLS ARE NEVER CHOSEN, only broken when they are in the way — unless a
  // troop specifically wants them, which is the Ram's entire job.
  //
  // Choosing them was the bug that made the Archer pointless. A wall is always
  // the nearest thing to somebody standing outside a base, so "attack the
  // nearest building" had her stop at the bricks and shoot them, which is the
  // exact opposite of the one thing she is for. It is also why a Grunt would
  // dismantle a decorative wall in the corner while the Headquarters stood.
  const real = standing.filter(b => b.kind !== 'wall');
  // NO FALLBACK ONTO WALLS. It used to end `: standing`, so once every real
  // building was down the whole army turned on the brickwork — which scores
  // nothing, ends nothing, and is the last thing a player who has just won
  // wants to sit through. With nothing worth hitting there is no target, and
  // the end condition above closes the raid on the same tick.
  const pool = preferred.length ? preferred : real;
  if (!pool.length) return null;
  let best = null;
  let bestD = Infinity;
  for (const b of pool) {
    const d = dist(troop, centreOf(b));
    if (d < bestD) { bestD = d; best = b; }
  }
  return best;
}

/**
 * THE WALL PROBLEM, AND HOW IT IS ANSWERED.
 *
 * A troop that walks in a straight line at its target ignores walls entirely,
 * which makes half the building catalogue pointless. A troop that treats walls
 * as solid and refuses to path through them stands still forever the moment a
 * base is fully enclosed — and a fully enclosed base is the first thing anybody
 * builds.
 *
 * So walls are EXPENSIVE, not impassable. A breadth-first search over the grid
 * weights a wall cell as many steps, so a troop walks a long way round an
 * opening if one exists and chews through the bricks if it does not. That is
 * the behaviour players expect, and it falls out of one number rather than out
 * of a special case.
 *
 * Returns the next cell to move toward, or null when the target is reachable
 * in a straight line (nothing in the way worth pathing around).
 */
/**
 * What walking through a wall costs, against 1 for open ground.
 *
 * Fourteen is "go a long way round if there is any way round at all, and chew
 * through if there is not", which is the behaviour a layout is judged on.
 *
 * BOUNDED, and not for tidiness. The search below is a dial queue — buckets
 * indexed BY COST — so this number sets how many buckets a search can allocate.
 * A sabotage run set it to 1e9 to check that walls stopped being passable, and
 * instead of failing a test the whole suite hung trying to build a billion-entry
 * array. A constant that can hang the game if somebody tunes it upward is a
 * constant that needs a ceiling next to it rather than a comment.
 */
const WALL_COST = 14;
const MAX_PATH_COST = GRID * GRID * WALL_COST;

/**
 * A DISTANCE FIELD FROM THE TARGET OUTWARD, and why it is not a plain BFS.
 *
 * The first version of this expanded the frontier a layer at a time, which
 * finds the path with the fewest STEPS rather than the lowest COST — so a
 * troop walked straight through a wall whenever going round was one step
 * longer, and the doorway somebody left in their layout may as well not have
 * been there. Every test that only asked "did they get in" passed.
 *
 * With two edge weights (1 for open ground, WALL_COST for bricks) a dial queue
 * is the whole of Dijkstra: buckets indexed by cost, popped in order. It is a
 * dozen lines and it is exact.
 *
 * FROM THE TARGET RATHER THAN FROM THE TROOP, which is what makes it cheap
 * enough to run at all. Twenty troops converging on one building share one
 * field, and each of them just steps to whichever neighbour is closer to the
 * goal. Pathing per troop was the same answer computed twenty times.
 */
function buildField(state, target) {
  const wallAt = new Set();
  for (const b of state.buildings) {
    if (b.hp <= 0 || b.kind !== 'wall' || b.id === target.id) continue;
    for (const c of cellsOf(b)) wallAt.add(c);
  }
  const cost = new Map();
  const buckets = [];
  const push = (k, c) => {
    if (!buckets[c]) buckets[c] = [];
    buckets[c].push(k);
  };
  for (const c of cellsOf(target)) { cost.set(c, 0); push(c, 0); }

  for (let c = 0; c <= MAX_PATH_COST; c++) {
    const bucket = buckets[c];
    if (!bucket) continue;
    for (const k of bucket) {
      if ((cost.get(k) ?? Infinity) < c) continue;   // a stale copy
      const [x, y] = k.split(',').map(Number);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
        const nk = `${nx},${ny}`;
        const step = wallAt.has(nk) ? WALL_COST : 1;
        const next = c + step;
        if (next > MAX_PATH_COST) continue;
        if (next < (cost.get(nk) ?? Infinity)) {
          cost.set(nk, next);
          push(nk, next);
        }
      }
    }
  }
  return cost;
}

/** Fields are cached per target and thrown away whenever the map changes —
 *  a wall coming down opens a route, and a troop still walking the old field
 *  would keep chewing through bricks beside an open door. */
function fieldFor(state, target) {
  if (!state.fields) state.fields = new Map();
  if (state.fieldsAt !== state.wallsStanding) {
    state.fields.clear();
    state.fieldsAt = state.wallsStanding;
  }
  let f = state.fields.get(target.id);
  if (!f) { f = buildField(state, target); state.fields.set(target.id, f); }
  return f;
}

/**
 * The next cell to walk toward: whichever neighbour is closer to the target.
 * Null when already on the target's own cells.
 */
export function nextStep(state, from, target) {
  const field = fieldFor(state, target);
  const cx = Math.floor(from.x);
  const cy = Math.floor(from.y);
  const here = field.get(`${cx},${cy}`);
  if (here === 0 || here === undefined) return null;
  let best = null;
  let bestCost = here;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = cx + dx;
    const ny = cy + dy;
    if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
    const c = field.get(`${nx},${ny}`);
    if (c !== undefined && c < bestCost) { bestCost = c; best = { x: nx + 0.5, y: ny + 0.5 }; }
  }
  return best;
}

/**
 * Record a shot so the screen can draw it.
 *
 * COORDINATES, NOT REFERENCES, and that is the whole trick. Troops move every
 * tick; a beam that pointed at a live troop object would swing around behind
 * it for the quarter second it is on screen, which reads as the tower tracking
 * rather than as a shot that already landed. Frozen at the instant it fired,
 * it reads as a shot.
 */
function recordShot(state, b, def, target, extra = {}) {
  const c = centreOf(b);
  state.shots.push({
    fromId: b.id,
    x1: c.x, y1: c.y,
    x2: target.x, y2: target.y,
    kind: def.targets || 'ground',
    at: state.t,
    ...extra,
  });
}

/** Mark a troop as having just been hit, so the screen can flash it. */
function hurt(state, troop, dmg) {
  troop.hp = Math.max(0, troop.hp - dmg);
  troop.hitAt = state.t;
}

/**
 * Can this defence shoot this troop at all?
 *
 * The ground/air split, and it is the single biggest reason the catalogue has
 * twenty entries rather than one with twenty names. A Bolt Tower cannot touch
 * a Gnat Swarm; a Sky Piercer cannot touch a Footsoldier. A base that spends
 * everything on ground cover loses to three Sky Raiders and deserves to.
 *
 * Defaults to 'ground' when a building does not say, which is the safe
 * direction: a new defence that forgot to declare itself is one that cannot
 * hit fliers, rather than one that silently hits everything.
 */
export function canShoot(def, troop) {
  const targets = def.targets || 'ground';
  if (targets === 'both') return true;
  // A Tunneler is underground, not airborne — it is a ground troop that walls
  // do not stop, and an air defence cannot see it either.
  const flying = !!TROOPS[troop.type]?.flying;
  return targets === 'air' ? flying : !flying;
}

/**
 * How much of its speed a troop keeps where it is standing.
 *
 * Multiplicative across overlapping fields, and floored, so a corner covered
 * by three Frost Posts is brutal without being a full stop — a troop frozen
 * to zero never arrives at all, which reads as the game being broken rather
 * than as a good defence.
 */
export const SLOW_FLOOR = 0.25;
export function slowFactorAt(state, troop) {
  let f = 1;
  for (const b of state.buildings) {
    if (b.hp <= 0 || b.kind !== 'defence') continue;
    const d = BUILDINGS[b.type];
    if (!d.slow || !canShoot(d, troop)) continue;
    if (dist(centreOf(b), troop) > d.range[clampLevel(b.level) - 1]) continue;
    f *= d.slow;
  }
  return Math.max(SLOW_FLOOR, f);
}

/**
 * One swing of a troop against a building, splash included.
 *
 * Split out of `step` because three troops now do area damage and the Whirl
 * Guard's whole identity is that it hits the compartment rather than the wall
 * in front of it.
 */
function hitBuilding(state, troop, t, target) {
  const swing = (b) => {
    const mult = b.kind === 'wall' ? t.wallMult : 1;
    b.hp = Math.max(0, b.hp - troop.dps * 0.5 * mult);
  };
  swing(target);
  if (!t.splash) return;
  const centre = centreOf(target);
  for (const b of state.buildings) {
    if (b.hp <= 0 || b.id === target.id) continue;
    if (dist(centre, centreOf(b)) - BUILDINGS[b.type].size / 2 > t.splash) continue;
    swing(b);
  }
}

/**
 * A Shell Mender's tick: follow the push, heal what is hurt.
 *
 * IT MOVES TOWARD THE TROOP IT IS HEALING rather than toward a building, which
 * is the whole of its behaviour. A healer that walks at the base like everyone
 * else arrives first, alone, and dies — and a healer that never moves stays on
 * the edge healing nobody. Neither looks like a bug and both make it useless.
 */
function healStep(state, troop, t, dt) {
  const others = state.troops.filter(x => x.hp > 0 && x !== troop);
  if (!others.length) return;
  // The most hurt thing nearby, or the nearest one if everybody is fine.
  const hurt = others.filter(x => x.hp < x.maxHp);
  const pool = hurt.length ? hurt : others;
  let best = pool[0];
  let bestD = Infinity;
  for (const x of pool) {
    const d = dist(troop, x);
    if (d < bestD) { bestD = d; best = x; }
  }
  troop.cooldown -= dt;
  if (troop.cooldown <= 0) {
    troop.cooldown = 0.5;
    for (const x of others) {
      if (dist(troop, x) > t.healRadius) continue;
      x.hp = Math.min(x.maxHp, x.hp + troop.heal * 0.5);
    }
  }
  if (bestD > t.range) {
    const speed = t.speed * slowFactorAt(state, troop);
    const ang = Math.atan2(best.y - troop.y, best.x - troop.x);
    troop.x += Math.cos(ang) * speed * dt;
    troop.y += Math.sin(ang) * speed * dt;
  }
}

/** The building occupying a cell, if any is still standing. */
function standingAt(state, x, y) {
  const k = `${Math.floor(x)},${Math.floor(y)}`;
  return state.buildings.find(b => b.hp > 0 && cellsOf(b).includes(k)) || null;
}

/**
 * Advance the battle by one tick.
 *
 * Mutates and returns the same state object. Deliberately: a two-minute raid is
 * 1,200 ticks, and rebuilding an array of forty troops and thirty buildings on
 * every one of them is work a phone does not need to do to draw the same frame.
 */
export function step(state) {
  if (state.over) return state;
  const dt = TICK_MS / 1000;
  state.t += TICK_MS;
  // Age out what the screen has already had its chance to draw.
  if (state.shots.length) state.shots = state.shots.filter(x => state.t - x.at < SHOT_MS);

  // ── TROOPS ────────────────────────────────────────────────────────────────
  for (const troop of state.troops) {
    if (troop.hp <= 0) continue;
    const t = TROOPS[troop.type];

    // THE SHELL MENDER, which attacks nothing at all. Handled before targeting
    // rather than inside it, because a healer that picks a building to walk at
    // walks away from the push it is meant to be keeping alive.
    if (t.heals) {
      healStep(state, troop, t, dt);
      continue;
    }

    if (!troop.target || troop.target.hp <= 0) troop.target = pickTarget(troop, state.buildings);
    const target = troop.target;
    if (!target) continue;

    const d = dist(troop, centreOf(target)) - (BUILDINGS[target.type].size / 2);
    // WHICH WAY IT IS LOOKING, kept even while it stands and hits, so a troop
    // does not snap round to face right the moment it stops walking.
    troop.face = Math.sign(centreOf(target).x - troop.x) || troop.face || 1;
    if (d <= t.range) {
      troop.hitting = true;
      troop.cooldown -= dt;
      if (troop.cooldown <= 0) {
        troop.cooldown = 0.5;
        hitBuilding(state, troop, t, target);
      }
      continue;
    }

    // Move. Slowed by anything standing in a Frost Post's field, which is the
    // one defence that is worth more the more of the base is still up.
    const speed = t.speed * slowFactorAt(state, troop);

    // A FLIER OR A TUNNELER GOES STRAIGHT THERE. Neither is stopped by a wall
    // — one over, one under — so neither pays for the pathfinder, and neither
    // stops to chew on bricks it could simply pass.
    if (t.flying || t.burrows) {
      const ang = Math.atan2(centreOf(target).y - troop.y, centreOf(target).x - troop.x);
      troop.hitting = false;
      troop.x += Math.cos(ang) * speed * dt;
      troop.y += Math.sin(ang) * speed * dt;
      continue;
    }

    // A wall directly in the way gets attacked instead of walked into — the
    // pathfinder already decided going through was cheaper than going round,
    // so standing on the spot would be the one thing it must not do.
    const stepTo = nextStep(state, troop, target) || centreOf(target);
    const ang = Math.atan2(stepTo.y - troop.y, stepTo.x - troop.x);
    const nx = troop.x + Math.cos(ang) * speed * dt;
    const ny = troop.y + Math.sin(ang) * speed * dt;
    const blocking = standingAt(state, nx, ny);
    if (blocking && blocking.kind === 'wall' && blocking.id !== target.id) {
      troop.hitting = true;
      troop.cooldown -= dt;
      if (troop.cooldown <= 0) {
        troop.cooldown = 0.5;
        blocking.hp = Math.max(0, blocking.hp - troop.dps * 0.5 * t.wallMult);
      }
      continue;
    }
    troop.hitting = false;
    troop.face = Math.sign(nx - troop.x) || troop.face || 1;
    troop.x = nx;
    troop.y = ny;
  }

  // ── DEFENCES ──────────────────────────────────────────────────────────────
  const living = state.troops.filter(x => x.hp > 0);
  for (const b of state.buildings) {
    if (b.hp <= 0 || b.kind !== 'defence' || b.spent) continue;
    const d = BUILDINGS[b.type];
    const lvl = clampLevel(b.level);
    const range = d.range[lvl - 1];
    const centre = centreOf(b);
    b.cooldown -= dt;
    if (b.cooldown > 0) continue;

    // A BOG VENT HITS EVERYTHING IN RANGE AT ONCE rather than picking a mark.
    // Weak per tick and impossible to out-number, which is what finally
    // answers twenty Gnats that a single-target tower cannot chew through.
    if (d.aura) {
      const dmg = d.dps[lvl - 1] * 0.5;
      let hit = false;
      for (const troop of living) {
        if (!canShoot(d, troop) || dist(centre, troop) > range) continue;
        hurt(state, troop, dmg);
        hit = true;
      }
      // ONE RING, NOT A BEAM PER TROOP. Drawn once with its radius, because
      // that is what a Bog Vent does — a beam each was tried and fifteen of
      // them merged into a solid blob that hid the troops it was hitting,
      // which is worse than the silence it replaced.
      if (hit) {
        state.shots.push({
          fromId: b.id, x1: centre.x, y1: centre.y, x2: centre.x, y2: centre.y,
          kind: d.targets || 'ground', at: state.t, aura: range,
        });
        b.cooldown = 0.5;
      }
      continue;
    }

    let mark = null;
    let markD = Infinity;
    for (const troop of living) {
      // WHAT IT CAN EVEN SHOOT AT. A Bolt Tower cannot touch a flier and a Sky
      // Piercer cannot touch a Footsoldier — that pairing is most of what
      // makes twenty defences twenty defences rather than one with twenty
      // names, and it is why a base with no air cover simply loses.
      if (!canShoot(d, troop)) continue;
      const td = dist(centre, troop);
      // A blind spot up close is the price of reach. Without it a Catapult is
      // a Bolt Tower that also outranges everything.
      if (td > range || td < (d.minRange || 0)) continue;
      if (td < markD) { markD = td; mark = troop; }
    }
    if (!mark) continue;
    /**
     * IT TURNS TO FACE WHOEVER IT IS SHOOTING.
     *
     * Set HERE, at the branch that picked the target, for the same reason a
     * troop's `hitting` and `face` are: a renderer working the angle out for
     * itself would be a second copy of the targeting rules, and a worse one.
     * It would have only the beams to go on — and a beam lives a quarter of a
     * second, so between shots the tower would snap back to due east and the
     * whole thing would read as a twitch rather than as a gun tracking.
     *
     * It is not cleared when the target dies. A tower left pointing where it
     * last fired is what a tower does; swinging back to a default bearing the
     * moment a troop falls is the twitch again, by another route.
     *
     * Whole degrees, because this ends up in a style attribute forty times a
     * second and 37.42981231 buys nothing a thumb can see.
     */
    b.aim = Math.round(Math.atan2(mark.y - centre.y, mark.x - centre.x) * 180 / Math.PI);
    b.cooldown = 0.5;
    const dmg = d.dps[lvl - 1] * 0.5;

    // The beam to whatever it aimed at, drawn whatever kind of shot follows.
    recordShot(state, b, d, mark, d.splash > 0 ? { splash: d.splash } : {});

    if (d.splash > 0) {
      // Splash follows the MARK, which is why it beats a clump.
      for (const troop of living) {
        if (canShoot(d, troop) && dist(mark, troop) <= d.splash) {
          hurt(state, troop, dmg);
        }
      }
    } else if (d.chain) {
      // A chain follows the CROWD instead — the nearest few to the mark,
      // whatever shape they are standing in — so it beats a column where
      // splash beats a clump.
      const arc = living
        .filter(x => x !== mark && canShoot(d, x))
        .sort((a, c) => dist(mark, a) - dist(mark, c))
        .slice(0, d.chain);
      hurt(state, mark, dmg);
      let from = mark;
      for (const troop of arc) {
        hurt(state, troop, dmg * 0.5);
        // Arc to arc rather than tower to each, so the picture matches the
        // mechanic: it jumps along the line, it does not fire three shots.
        state.shots.push({
          fromId: b.id, x1: from.x, y1: from.y, x2: troop.x, y2: troop.y,
          kind: d.targets || 'ground', at: state.t, chain: true,
        });
        from = troop;
      }
    } else {
      hurt(state, mark, dmg);
    }

    // A TRAP FIRES ONCE. Marked spent rather than destroyed, because a spent
    // trap is still a building the raider has to knock down to finish the job.
    if (d.once) b.spent = true;
  }

  // ── WHAT DYING DOES ───────────────────────────────────────────────────────
  // A Sapper is worth nothing until this happens, and a Drift Bomb takes the
  // neighbours with it either way. Resolved after everything else so a troop
  // killed this tick still goes off, which is the whole bargain.
  for (const troop of state.troops) {
    if (troop.hp > 0 || troop.blew) continue;
    troop.blew = true;
    const t = TROOPS[troop.type];
    if (!t.deathDamage) continue;
    const mult = TROOP_MULT[troopLevel(state.levels, troop.type) - 1];
    const blast = t.deathDamage * mult;
    for (const b of state.buildings) {
      if (b.hp <= 0) continue;
      if (dist(troop, centreOf(b)) - BUILDINGS[b.type].size / 2 > t.deathRadius) continue;
      const wallMult = b.kind === 'wall' ? t.wallMult : 1;
      b.hp = Math.max(0, b.hp - blast * wallMult);
    }
  }

  state.wallsStanding = state.buildings.filter(b => b.kind === 'wall' && b.hp > 0).length;

  const anyLeft = state.troops.some(x => x.hp > 0)
    || TROOP_IDS.some(id => state.reserve[id] > 0);
  // Nothing left that scores, nobody left to send, or the clock. A base of
  // nothing but walls ends instantly, which is right: there is nothing in it.
  if (state.t >= RAID_MS || !alive(state).length || !anyLeft) state.over = true;
  return state;
}

// ── WHAT IT WAS WORTH ───────────────────────────────────────────────────────

/**
 * How much of the base was destroyed, 0..1, weighted by hit points.
 *
 * BY HIT POINTS RATHER THAN BY COUNT, because buildings are not
 * interchangeable: counting them would score a Coin Mine and the Headquarters the
 * same, so flattening four mines would read as more of a raid than taking the
 * heart of the base.
 *
 * WALLS DO NOT COUNT, and this is the correction that made the number mean
 * anything. Forty maxed walls are 152,000 hit points against 30,300 for every
 * real building in a maxed base put together — EIGHTY-THREE PER CENT of it is
 * bricks. So "destruction" was measuring how much masonry you had chewed, and
 * the strategy it rewarded was twenty-one Battering Rams eating a wall ring
 * while every defence and the Headquarters stood untouched. Meanwhile a raid that
 * levelled the whole base but went round the walls scored in the twenties.
 *
 * A wall is an OBSTACLE, not a prize. It still has to be broken to get at what
 * is behind it, it still soaks a Ram's time, and it still shapes where troops
 * walk — it simply stops being the scoreboard. Which also means the percentage
 * a defender reads in their log is now the honest one: 60% means most of their
 * base is gone, not that somebody redecorated the perimeter.
 */
export function destruction(state) {
  const real = state.buildings.filter(b => b.kind !== 'wall');
  const total = real.reduce((s, b) => s + b.maxHp, 0);
  // A base of nothing but walls has no treasury to raid and no buildings to
  // count, so there is nothing to have destroyed.
  if (!total) return 0;
  const gone = real.reduce((s, b) => s + (b.maxHp - b.hp), 0);
  return Math.min(1, gone / total);
}

/** Stars, the shorthand everybody already understands. */
export const STAR_CORE = 1;        // the Headquarters down
export const STAR_HALF = 0.5;      // half the base flattened
export const STAR_ALL = 1;         // all of it

export function stars(state) {
  const pct = destruction(state);
  const coreDown = state.buildings.some(b => b.kind === 'core' && b.hp <= 0);
  let n = 0;
  if (coreDown) n += 1;
  if (pct >= STAR_HALF) n += 1;
  if (pct >= 0.999) n += 1;
  return n;
}

/**
 * What the raid pays.
 *
 * Proportional to destruction, out of the HALF of the vault that is at stake,
 * and it can never exceed what is actually sitting there — a raid on an empty
 * base pays nothing however cleanly it is done, which is the thing that stops
 * one player being farmed all day for loot they have not earned yet.
 */
export function lootFor(state, base, now = Date.now()) {
  return Math.floor(lootAvailable(base, now) * destruction(state));
}

/** A raid nobody would bother writing down. Below this the loot is not worth
 *  the write, the receipt or the defender's push notification. */
export const MIN_LOOT = 1;

export { LOOT_SHARE };
