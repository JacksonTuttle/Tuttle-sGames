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
} from './base';

export { ARMY_SPACE };

/**
 * THE TROOPS.
 *
 * Four, and each one exists to answer something a base can do. A roster where
 * two troops solve the same problem is a roster with three troops and a decoy.
 *
 *   Footsoldier   cheap bodies. Beats an under-defended base by weight of numbers,
 *            and evaporates to a mortar.
 *   Ram           goes for WALLS and hits them for many times normal damage. The
 *            answer to a layout that is mostly bricks.
 *   Archer        outranges nothing much but shoots OVER walls, so a compartment
 *            that stops a Grunt does not stop her.
 *   Shellbreaker  slow, enormous, and only ever attacks DEFENCES. Soaks the fire
 *            while everything else works.
 *
 * `housing` is what it costs against your army space, which is the only real
 * constraint on a raid — see ARMY_SPACE.
 */
export const TROOPS = {
  grunt: {
    id: 'grunt', name: 'Footsoldier', icon: '🗡️', housing: 1,
    hp: 90, dps: 20, speed: 2.2, range: 0.8, prefers: 'any', wallMult: 1,
    desc: 'Cheap and quick. Attacks whatever is nearest, walls included.',
  },
  ram: {
    id: 'ram', name: 'Battering Ram', icon: '🪵', housing: 2,
    hp: 260, dps: 14, speed: 1.5, range: 0.8, prefers: 'wall', wallMult: 12,
    desc: 'Goes straight for walls and goes through them. Feeble against anything else.',
  },
  archer: {
    id: 'archer', name: 'Archer', icon: '🏹', housing: 1,
    hp: 60, dps: 24, speed: 2.0, range: 3.2, prefers: 'any', wallMult: 0.4,
    desc: 'Shoots over walls, so a compartment that stops a Grunt does not stop her.',
  },
  // The Shellbreaker's wallMult is the one number keeping this roster honest.
  // At 0.6 a maxed Shellbreaker chewed a maxed wall in under five seconds, so
  // eight of them — the whole camp, one troop, no thought — three starred a
  // maxed base from three different deployments. A troop that soaks the fire
  // AND kills the guns AND opens the wall is not a roster, it is the answer.
  // At 0.12 it is hopeless against bricks and needs somebody to let it in,
  // which is what the Battering Ram is for.
  brute: {
    id: 'brute', name: 'Shellbreaker', icon: '🛡️', housing: 5,
    hp: 900, dps: 32, speed: 1.2, range: 0.9, prefers: 'defence', wallMult: 0.12,
    desc: 'Slow and enormous, and only ever goes for defences. Soaks the fire, but cannot break a wall — bring a Ram to let it in.',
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
export const TROOP_MAX_LEVEL = 6;
export const TROOP_MULT = [1, 1.35, 1.85, 2.6, 3.7, 5.4];

/**
 * What each level costs, indexed by the level you are going TO. Level 1 is
 * free: a troop costs nothing once your Headquarters has unlocked it, so the
 * only currency in the roster is the HQ itself. See TROOP_UNLOCK.
 *
 * Priced against housing, so the Shellbreaker at five spaces costs about four
 * times what a Footsoldier does. Otherwise the cheapest troop to upgrade would
 * also be the most efficient and there would be one right answer.
 */
export const TROOP_COST = {
  grunt:  [0, 600, 2000, 6000, 17000, 48000],
  ram:    [0, 1000, 3400, 10000, 29000, 82000],
  archer: [0, 800, 2600, 7800, 22000, 62000],
  brute:  [0, 2200, 7000, 21000, 60000, 170000],
};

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
export const TROOP_UNLOCK = { grunt: 1, archer: 1, ram: 2, brute: 3 };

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
 * A small deterministic random, so a test can pin a whole battle.
 *
 * Every roll in this app is injectable for the same reason, and it matters more
 * here than anywhere: an assertion about a two-minute battle with forty moving
 * parts is worthless if the battle is different every run.
 */
export function makeRng(seed = 1) {
  let s = (Math.floor(seed) || 1) >>> 0;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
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
    cooldown: 0,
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
    levels: levels || {},
    rng: makeRng(seed),
    over: false,
    events: [],
  };
}

/** Everything still standing. */
const alive = (s) => s.buildings.filter(b => b.hp > 0);

/**
 * Put a troop on the field.
 *
 * DEPLOYMENT IS EDGE-ONLY, and it is the one rule that makes a layout mean
 * anything. Allowed to drop troops anywhere, a player would simply place them
 * next to the vault and every wall in the game would be decoration.
 */
export function deploy(state, troopId, x, y) {
  if (state.over) return { ok: false, reason: 'The raid is over' };
  const t = TROOPS[troopId];
  if (!t) return { ok: false, reason: 'No such troop' };
  if (!(state.reserve[troopId] > 0)) return { ok: false, reason: 'None left' };
  const onEdge = x <= 0.75 || y <= 0.75 || x >= GRID - 0.75 || y >= GRID - 0.75;
  if (!onEdge) return { ok: false, reason: 'Deploy around the edge' };
  state.reserve[troopId] -= 1;
  // RESOLVED ONCE, HERE, rather than looked up every tick. A troop that read
  // its level out of the state on each of twelve hundred ticks would also be a
  // troop whose numbers changed under it if the document updated mid-raid.
  const at = troopStats(state.levels, troopId);
  state.troops.push({
    id: `${troopId}-${state.troops.length}`,
    type: troopId, x, y, hp: at.hp, maxHp: at.hp, dps: at.dps,
    target: null, cooldown: 0,
  });
  return { ok: true };
}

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
  const pool = preferred.length ? preferred : (real.length ? real : standing);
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

  // ── TROOPS ────────────────────────────────────────────────────────────────
  for (const troop of state.troops) {
    if (troop.hp <= 0) continue;
    const t = TROOPS[troop.type];
    if (!troop.target || troop.target.hp <= 0) troop.target = pickTarget(troop, state.buildings);
    const target = troop.target;
    if (!target) continue;

    const d = dist(troop, centreOf(target)) - (BUILDINGS[target.type].size / 2);
    if (d <= t.range) {
      troop.cooldown -= dt;
      if (troop.cooldown <= 0) {
        troop.cooldown = 0.5;
        const mult = target.kind === 'wall' ? t.wallMult : 1;
        target.hp = Math.max(0, target.hp - troop.dps * 0.5 * mult);
      }
      continue;
    }

    // Move. A wall directly in the way gets attacked instead of walked into —
    // the pathfinder already decided going through was cheaper than going
    // round, so standing on the spot would be the one thing it must not do.
    const stepTo = nextStep(state, troop, target) || centreOf(target);
    const ang = Math.atan2(stepTo.y - troop.y, stepTo.x - troop.x);
    const nx = troop.x + Math.cos(ang) * t.speed * dt;
    const ny = troop.y + Math.sin(ang) * t.speed * dt;
    const blocking = standingAt(state, nx, ny);
    if (blocking && blocking.kind === 'wall' && blocking.id !== target.id) {
      troop.cooldown -= dt;
      if (troop.cooldown <= 0) {
        troop.cooldown = 0.5;
        blocking.hp = Math.max(0, blocking.hp - troop.dps * 0.5 * t.wallMult);
      }
      continue;
    }
    troop.x = nx;
    troop.y = ny;
  }

  // ── DEFENCES ──────────────────────────────────────────────────────────────
  const living = state.troops.filter(x => x.hp > 0);
  for (const b of state.buildings) {
    if (b.hp <= 0 || b.kind !== 'defence') continue;
    const d = BUILDINGS[b.type];
    const lvl = clampLevel(b.level);
    const range = d.range[lvl - 1];
    const centre = centreOf(b);
    b.cooldown -= dt;
    if (b.cooldown > 0) continue;

    let mark = null;
    let markD = Infinity;
    for (const troop of living) {
      const td = dist(centre, troop);
      if (td <= range && td < markD) { markD = td; mark = troop; }
    }
    if (!mark) continue;
    b.cooldown = 0.5;
    const dmg = d.dps[lvl - 1] * 0.5;
    if (d.splash > 0) {
      // Splash is what answers a crowd, and it is the reason a pile of Grunts
      // stops being a strategy at higher levels.
      for (const troop of living) {
        if (dist(mark, troop) <= d.splash) troop.hp = Math.max(0, troop.hp - dmg);
      }
    } else {
      mark.hp = Math.max(0, mark.hp - dmg);
    }
  }

  state.wallsStanding = state.buildings.filter(b => b.kind === 'wall' && b.hp > 0).length;

  const anyLeft = state.troops.some(x => x.hp > 0)
    || TROOP_IDS.some(id => state.reserve[id] > 0);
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
