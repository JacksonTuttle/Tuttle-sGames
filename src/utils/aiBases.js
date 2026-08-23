/**
 * aiBases.js — somebody to fight when nobody is online, and somebody who
 * fights back while you are not.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * WHY THIS EXISTS AT ALL
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Turtle Warfare is a two-sided game played by a family. On a quiet evening
 * `findTarget` reads the whole `bases` collection, finds three people who are
 * all shielded or all asleep, and returns null — so the attacking half of the
 * game is unavailable exactly when somebody has sat down to play it. And the
 * defending half was worse: your walls, your Catapults and your Spike Traps
 * only ever did anything if a human happened to pick you, which for most
 * players is never. People were upgrading defences they had never once seen
 * work.
 *
 * So: generated opponents to raid, and generated raiders who come for you.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * THE ECONOMY PROBLEM, WHICH IS THE WHOLE DIFFICULTY
 * ─────────────────────────────────────────────────────────────────────────
 *
 * A raid on a real player MOVES coins: what the raider gains, the defender
 * loses out of a treasury that was capped and slowly filled. Nothing is
 * created. That is the entire reason this game was allowed to exist beside the
 * turtle, and it is written at the top of base.js in as many words.
 *
 * A raid on a generated base MINTS them. There is nobody on the other end to
 * lose anything, so every coin is new. Left alone that turns Turtle Warfare
 * into a faucet paying up to MAX_LOOT every five minutes, which is more per
 * hour than a maxed turtle makes in a day.
 *
 * Two things hold it down, and both are enforced by the rules rather than
 * asked for politely:
 *
 *   · AI loot is a FRACTION of what the same raid on a person pays — see
 *     AI_LOOT_SHARE. Raiding people is meant to be the better game.
 *   · There is a DAILY CAP on the total, the same shape as the tiger's, so a
 *     quiet evening of practice cannot become an income.
 *
 * The reverse direction is safe and needs neither: when an AI raids YOU it
 * takes coins out of your treasury and nobody receives them. That is a sink,
 * and a sink can never be the thing that breaks an economy.
 */

import {
  GRID, BUILDINGS, HQ_LIMITS, MAX_LEVEL, cellsOf, maxLevelOf, layoutOf,
  vaultCap, LOOT_SHARE, MAX_VAULT,
} from './base';
import { makeRng, TROOPS, TROOP_UNLOCK, armySpace } from './raid';

/**
 * THE THREE DIFFICULTIES, and they are a promise to the player rather than a
 * label: an Easy base has to be beatable by whoever is being offered it, and a
 * Hard one has to be able to say no.
 *
 * `hq` is the Headquarters level the base is built to, which by way of
 * HQ_LIMITS decides how much of everything it owns and how far it is upgraded
 * — one number, the same gate a real player climbs.
 *
 * `gaps` is how many holes are left in the wall ring. It is the single biggest
 * lever on how hard a base actually plays, and it is not a number a real
 * player would think of as difficulty: a sealed ring costs an attacker their
 * Rams, three gaps funnel them in and cost them nothing.
 */
export const AI_TIERS = [
  {
    id: 'easy', name: 'Easy', tone: 'good', hqDrop: 3, gaps: 3, fill: 0.55,
    desc: 'Under-built and full of holes. Somewhere to try an army out.',
  },
  {
    id: 'medium', name: 'Medium', tone: 'warn', hqDrop: 1, gaps: 1, fill: 0.8,
    desc: 'About your level, laid out properly.',
  },
  {
    id: 'hard', name: 'Hard', tone: 'bad', hqDrop: -1, gaps: 0, fill: 1,
    desc: 'Above your level, sealed, and every trap it is allowed.',
  },
];

export const AI_TIER_IDS = AI_TIERS.map(t => t.id);
export const aiTier = (id) => AI_TIERS.find(t => t.id === id) || AI_TIERS[1];

/**
 * What a raid on a generated base pays, against what the same raid on a person
 * would. A quarter, because this is minted rather than moved and because
 * raiding people has to stay the better game — see the note at the top.
 */
export const AI_LOOT_SHARE = 0.25;

/**
 * The most a player may take from generated bases in one day, across all of
 * them. Mirrored in firestore.rules, which enforces it — this constant is the
 * client's copy and a test holds the two together.
 *
 * Twelve thousand is about a third of what four maxed mines produce in a day,
 * so it is worth having and is nowhere near a living.
 */
export const AI_DAILY_CAP = 12000;

/**
 * The most one raid on a generated base can pay: a perfect raid on the fullest
 * one there is. Derived rather than typed, for the reason every ceiling in
 * this app is — firestore.rules carries a copy it cannot import, and a re-tune
 * that did not reach it would silently refuse the best raid in the game.
 */
export const MAX_AI_LOOT = Math.floor(MAX_VAULT * LOOT_SHARE * AI_LOOT_SHARE);

/** Opponents, so a target has a name rather than a number. */
const AI_NAMES = [
  'Driftwood Keep', 'Salt Reach', 'The Kelp Line', 'Barnacle Hold', 'Reefwatch',
  'Tidebreak', 'Coral Redoubt', 'Sandspur', 'The Shallows', 'Anchor Rock',
  'Greenshell Camp', 'Lantern Cove', 'Old Pier', 'The Bight', 'Stormguard',
  'Netmender', 'Mudflat Station', 'Pale Lagoon', 'Crabclaw', 'Longshore',
];

/** A tier's Headquarters level for a player at `hq`, kept on the board. */
export const aiHqLevel = (tier, hq) =>
  Math.max(1, Math.min(MAX_LEVEL, Math.round(hq) - aiTier(tier.id ?? tier).hqDrop));

/**
 * BUILD ONE.
 *
 * Deterministic in `seed`, so the same target can be offered twice, replayed,
 * and tested — and so two bases generated on the same evening are different
 * from each other rather than the same base with a different name, which is
 * what "all different bases" was asking for.
 *
 * The packing is the same shape a person's base takes: the Headquarters in the
 * middle, the big things around it, the small things in the gaps, and a wall
 * ring with however many holes the difficulty allows.
 */
export function makeAiBase(seed, tierId, playerHq = 5) {
  const rng = makeRng(seed);
  const tier = aiTier(tierId);
  const hq = aiHqLevel(tier, playerHq);
  const layout = [];
  const taken = new Set();

  const fits = (type, x, y) => {
    const size = BUILDINGS[type].size;
    if (x < 0 || y < 0 || x + size > GRID || y + size > GRID) return false;
    return cellsOf({ type, x, y }).every(c => !taken.has(c));
  };
  const put = (type, x, y, level) => {
    layout.push({ type, x, y, level: Math.min(level, maxLevelOf(type)) });
    for (const c of cellsOf({ type, x, y })) taken.add(c);
  };

  // The Headquarters, near the middle but not always dead centre — a base
  // whose core is always at (6,6) is a base every raider learns once.
  const cx = Math.floor(GRID / 2) - 1 + Math.round(rng() * 2 - 1);
  const cy = Math.floor(GRID / 2) - 1 + Math.round(rng() * 2 - 1);
  put('outpost', Math.max(3, Math.min(GRID - 5, cx)), Math.max(3, Math.min(GRID - 5, cy)), hq);

  // THE RING GOES DOWN FIRST, before anything else competes for the cells.
  //
  // It was built last, and a Hard base at Headquarters 15 came out with
  // twenty-three walls of the ninety it was allowed and a ring full of holes —
  // because fifty-three defences had already taken the perimeter. "Sealed" is
  // most of what makes a Hard base hard, so it cannot be whatever is left over.
  /**
   * EACH SIDE IS WALLED FROM ITS ENDS INWARDS, not left to right.
   *
   * The ring is laid in this order and then truncated the moment the wall
   * allowance runs out, so the order decides what a half-funded ring looks
   * like. Walking each side from one end spent the entire budget near one
   * corner: top and bottom covered only their left halves, the columns only
   * their top halves, and the base read as though somebody had sliced it in
   * two. Working inwards from both ends keeps the corners — which is what
   * anybody actually building a wall would do — and loses the middle of each
   * side evenly, so it stays symmetric however little it can afford.
   */
  const order = [];
  for (let a = 1, b = GRID - 2; a <= b; a += 1, b -= 1) {
    order.push(a);
    if (b !== a) order.push(b);
  }
  const ring = [];
  for (const i of order) {
    ring.push([i, 1], [i, GRID - 2], [1, i], [GRID - 2, i]);
  }
  const holes = new Set();
  for (let i = 0; i < tier.gaps; i++) holes.add(Math.floor(rng() * ring.length));
  const wallCap = HQ_LIMITS.wall[hq - 1];
  let walls = 0;
  ring.forEach(([x, y], i) => {
    if (holes.has(i) || walls >= wallCap || !fits('wall', x, y)) return;
    put('wall', x, y, Math.max(1, hq - Math.floor(rng() * 2)));
    walls += 1;
  });

  /**
   * ── WHERE THE INSIDE OF A BASE GOES: MIDDLE FIRST ─────────────────────────
   *
   * This used to scan the interior band row by row from a random offset and
   * stop the instant it had placed enough. Fine for a Hard base, which fills
   * the band anyway — and wrong for every sparse one, because an under-built
   * base is exactly the case where the scan stops early. Everything it owned
   * landed in the first couple of rows it reached and the rest of the grid was
   * bare: the walkthrough's target came out with its whole base squeezed into
   * the top third and half the board empty underneath.
   *
   * Ordering the candidate cells by distance from the middle fixes it at the
   * source rather than nudging the finished layout about. It is also the
   * better base: valuables belong behind the defences, not parked against a
   * wall where the nearest edge reaches them first.
   *
   * The jitter keeps that from making every base the same concentric rings —
   * it is under a cell wide, so it reorders neighbours without letting
   * anything jump the queue by much. Drawn ONCE, before the type loop, so the
   * ordering is a property of the base rather than of how many kinds of
   * building it happens to own.
   */
  const mid = (GRID - 1) / 2;
  const spots = [];
  for (let y = 2; y <= GRID - 3; y++) {
    for (let x = 2; x <= GRID - 3; x++) {
      spots.push({ x, y, d: Math.hypot(x - mid, y - mid) + rng() * 0.9 });
    }
  }
  spots.sort((a, b) => a.d - b.d);

  // Everything else it is allowed, biggest first so the 2x2s get their room,
  // and only `fill` of the allowance — an Easy base is under-built as well as
  // under-levelled.
  const types = Object.keys(HQ_LIMITS)
    .filter(t => t !== 'outpost' && t !== 'wall')
    .sort((a, b) => BUILDINGS[b].size - BUILDINGS[a].size);
  for (const type of types) {
    const allowed = HQ_LIMITS[type][hq - 1];
    const want = Math.round(allowed * tier.fill);
    let done = 0;
    for (const s of spots) {
      if (done >= want) break;
      if (!fits(type, s.x, s.y)) continue;
      // Levels wobble around the Headquarters level rather than all matching
      // it, which is what a base somebody actually built looks like.
      put(type, s.x, s.y, Math.max(1, hq - Math.floor(rng() * 3)));
      done += 1;
    }
  }

  const base = {
    uid: `ai:${tier.id}:${seed}`,
    ai: true,
    aiTier: tier.id,
    name: AI_NAMES[Math.floor(rng() * AI_NAMES.length)],
    layout,
    vaultAt: null,
  };
  // A full treasury, because a generated base has nobody filling it over time
  // and an empty one is a raid nobody wants to be offered. What it actually
  // PAYS is AI_LOOT_SHARE of that, and capped daily — see the header.
  base.vault = vaultCap(base);
  return base;
}

/** What a raid on a generated base is worth, before the daily cap. */
export const aiLootFor = (base, destruction) =>
  Math.max(0, Math.floor(
    vaultCap(base) * LOOT_SHARE * AI_LOOT_SHARE * Math.min(1, Math.max(0, destruction))));

/**
 * A DAY'S WORTH OF OPPONENTS, one per difficulty.
 *
 * Seeded from the date so everybody sees a fresh set each day and the same set
 * all day — offering a brand new base on every tap would make "find another"
 * an infinite reroll until an easy one turned up, which is not a choice
 * between three difficulties, it is a slot machine.
 */
export function aiBasesFor(dateStr, playerHq = 5) {
  const day = String(dateStr || '').split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return AI_TIERS.map((tier, i) => makeAiBase(day + i * 7919, tier.id, playerHq));
}

// ── THE OTHER DIRECTION: SOMEBODY COMING FOR YOU ────────────────────────────

/**
 * HOW MANY RAIDS A DAY LAND ON A PLAYER, and why it is a fixed small number.
 *
 * Two. Enough that defences visibly do something — the whole point — and few
 * enough that a treasury is not permanently empty. They are settled when you
 * next open the game rather than at a wall-clock time, because there is no
 * server here to run them: see settleAiRaids.
 */
export const AI_RAIDS_PER_DAY = 2;

/**
 * WHICH DIFFICULTIES A DAY BRINGS, and why it is not two rolls of the same
 * die.
 *
 * The first visitor is never the worst one. Two war bands in a row is a day
 * that empties a treasury twice for reasons the player had no hand in, and the
 * point of these is to make defences visible, not to farm the defender. So the
 * morning is a scouting party or a raiding party, and only the second can be
 * the serious one.
 */
export const AI_DAY_MIX = [
  ['easy', 'easy', 'medium'],
  ['medium', 'hard', 'hard'],
];

/** The difficulty of the `i`th of today's raids, from a seed. */
export function aiRaidTier(seed, i) {
  const rng = makeRng(seed + i * 104729);
  const pool = AI_DAY_MIX[Math.min(i, AI_DAY_MIX.length - 1)];
  return pool[Math.floor(rng() * pool.length)];
}

/**
 * The army a generated raider brings.
 *
 * SCALED TO THE BASE IT IS ATTACKING, not to a fixed strength, so a player who
 * has just started is not visited by a Leviathan and somebody at Headquarters
 * 15 is not raided by four Footsoldiers. Difficulty then moves it up or down
 * around that, which is what makes some of them a real threat and some of them
 * a demonstration that your Bolt Towers work.
 */
export const AI_ATTACK_TIERS = [
  // `space` is a multiple of the camp the DEFENDER'S level would allow, and
  // hard goes above 1 because a raider is not limited by the defender's camp —
  // measured, not guessed: at 1.0 and matched levels a "war band" managed
  // twenty-three per cent, which is a demonstration rather than a threat.
  { id: 'easy', name: 'a scouting party', space: 0.5, level: -4 },
  { id: 'medium', name: 'a raiding party', space: 0.85, level: -2 },
  { id: 'hard', name: 'a war band', space: 1.05, level: -1 },
];

export function aiArmyFor(seed, tierId, defenderHq) {
  const rng = makeRng(seed);
  const tier = AI_ATTACK_TIERS.find(t => t.id === tierId) || AI_ATTACK_TIERS[1];
  const space = Math.max(6, Math.round(armySpace({ camp: defenderHq }) * tier.space));
  const level = Math.max(1, Math.min(MAX_LEVEL, defenderHq + tier.level));

  // Only troops the defender's own Headquarters level would have unlocked, so
  // a raider never brings something the player has not met yet.
  // Only troops the defender's own Headquarters level would have unlocked, and
  // WEIGHTED — an even roll across the roster spends a third of the camp on
  // Coin Snatchers and Shell Menders, which is not an army, it is a crowd.
  const weight = (id) => {
    const t = TROOPS[id];
    if (t.heals) return 1;               // useful, but not a third of the army
    if (t.prefers === 'vault') return 1; // wants the treasury, not the base
    if (t.prefers === 'defence') return 4;
    if (t.prefers === 'wall') return 2;
    return 3;
  };
  const pool = Object.keys(TROOPS)
    .filter(id => TROOP_UNLOCK[id] <= Math.max(1, defenderHq))
    .flatMap(id => Array(weight(id)).fill(id));
  const army = {};
  let used = 0;
  let guard = 0;
  // A couple of Rams first if it can afford them — an army with no way through
  // a wall is not an attack, it is a queue.
  if (pool.includes('ram') && space >= 8) {
    army.ram = 2;
    used += TROOPS.ram.housing * 2;
  }
  while (used < space && guard++ < 400) {
    const id = pool[Math.floor(rng() * pool.length)];
    const cost = TROOPS[id].housing;
    if (used + cost > space) continue;
    army[id] = (army[id] || 0) + 1;
    used += cost;
  }
  return { army, level, tier };
}

/**
 * WHERE AND WHEN IT DROPS ITS TROOPS — a script, not a shove.
 *
 * Everything at once on one square is both the worst play in the game and the
 * least interesting to watch. This picks a side, opens with whatever breaks
 * walls, and feeds the rest in behind over a few seconds, which is roughly how
 * a person plays and makes the replay worth watching.
 */
export function aiScript(seed, army) {
  const rng = makeRng(seed + 1);
  const side = Math.floor(rng() * 4);
  const along = 1 + rng() * (GRID - 3);
  const at = (i) => {
    const spread = (i % 7) * 0.3 - 0.9;
    const f = Math.max(0.5, Math.min(GRID - 0.5, along + spread));
    return [[f, 0.5], [GRID - 0.5, f], [f, GRID - 0.5], [0.5, f]][side];
  };
  const order = Object.keys(army).sort((a, b) => {
    // Wall-breakers first, then soakers, then everything else.
    const rank = (id) => (TROOPS[id].prefers === 'wall' ? 0
      : TROOPS[id].prefers === 'defence' ? 1 : 2);
    return rank(a) - rank(b);
  });
  const script = [];
  let i = 0;
  let t = 0;
  for (const id of order) {
    for (let k = 0; k < army[id]; k++) {
      const [x, y] = at(i);
      script.push([t, id, x, y]);
      t += 0.12;
      i += 1;
    }
    t += 1.2;   // a beat between waves
  }
  return script;
}

/**
 * The whole of one generated attack, from a seed. Everything needed to run it
 * and to run it AGAIN identically, which is what makes the replay possible
 * without storing a single frame.
 */
export function aiAttack(seed, tierId, defenderBase) {
  const hq = Math.max(1, layoutOf(defenderBase)
    .find(b => b.type === 'outpost')?.level || 1);
  const { army, level, tier } = aiArmyFor(seed, tierId, hq);
  return {
    seed,
    tier: tier.id,
    name: tier.name,
    army,
    levels: Object.fromEntries(Object.keys(TROOPS).map(id => [id, level])),
    script: aiScript(seed, army),
  };
}

/**
 * Rebuild the battle a receipt describes.
 *
 * Lives here rather than in the replay screen because it is model logic, not
 * rendering: it is the same derivation settleAiRaids used when the raid
 * happened, and the two agreeing is the whole reason a replay shows what
 * actually occurred. The layout comes off the receipt rather than off the
 * player's base, because a base rebuilt since would replay as a battle that
 * never happened on a board that no longer exists.
 */
export function replayFrom(raid) {
  const r = raid?.replay;
  const layout = Array.isArray(r?.layout) ? r.layout : [];
  const base = { layout, vault: 0, vaultAt: null };

  // A PERSON'S RAID CARRIES ITS OWN SCRIPT. There is no seed to derive their
  // army or their choices from — a person is not a function of a number — so
  // their device records where it put each troop and when, and that list plus
  // the seed is the whole battle. This is the branch that was missing: raids by
  // people reached the defence log with no replay at all, so the Watch button
  // never appeared on the ones a defender most wants to watch.
  if (Array.isArray(r?.script)) {
    return {
      base,
      attack: {
        seed: r.seed ?? 1,
        army: r.army || {},
        levels: r.levels || {},
        // Back from the wire form. Firestore cannot store an array inside an
        // array, so a stored script is a list of maps while the sim's is a list
        // of tuples — see scriptToWire, which is the only writer.
        script: r.script.map(e => [
          Number(e?.t) || 0, String(e?.id), Number(e?.x) || 0, Number(e?.y) || 0,
        ]),
        name: raid?.attackerName || 'A raiding party',
      },
    };
  }

  // A generated one carries a seed instead, and the army and the script are
  // derived from it exactly as they were when the raid happened — the two
  // agreeing is the whole reason the replay shows what actually occurred.
  return { base, attack: aiAttack(r?.seed ?? 1, r?.tier ?? 'medium', base) };
}
