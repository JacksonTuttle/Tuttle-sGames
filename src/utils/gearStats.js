/**
 * gearStats.js — what the hundred pieces of kit actually DO.
 *
 * They were cosmetic. A turtle could carry a Blunderbuss and a tiger could
 * wear a Crown of Fangs and neither changed a single number, which made the
 * whole catalogue a very elaborate hat shop.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * THE ONE RULE THIS WHOLE FILE IS BUILT AROUND: GEAR NEVER RAISES A CEILING.
 * ─────────────────────────────────────────────────────────────────────────
 *
 * The tiger's daily allowance and the turtle's per-claim hauls are mirrored in
 * firestore.rules, and rules judging a write to the user document cannot see
 * the turtle document — so they cannot know what anybody is wearing. Every
 * ceiling they enforce is therefore what a LEGITIMATE best case can earn, and
 * that is also exactly what a FORGED claim can mint, for every account in the
 * game, not just for whoever bought the gear.
 *
 * So a piece of gear may change how FAST you get there, how OFTEN you win, and
 * how MUCH you keep — and it may never change the most you can be paid:
 *
 *   · tiger gear makes kills faster. The daily budget is untouched, so a
 *     fully-equipped tiger earns the same day's coins in less tapping.
 *   · turtle gear wins road fights, dodges mishaps, widens the lock and finds
 *     new roads. MAX_STEAL, MAX_QUEST_HAUL and MAX_ESCAPE are all untouched.
 *
 * Not one number in firestore.rules moves for any of this, and a test in
 * src/__tests__/utils/gearStats.test.js holds that true by checking the
 * hardest-playing fully-equipped tiger still sits under the rules' rate
 * ceiling — because a player whose gear makes the server refuse their coins
 * has been sold a downgrade.
 *
 * ── WHERE THE POWER COMES FROM ──────────────────────────────────────────────
 *
 * The item's SLOT decides WHICH stat, its RARITY decides HOW MUCH. That pairing
 * is the reason the catalogue needed no rewriting: a shotgun is held so it is a
 * weapon, a cape is worn on the back so it is armour, and the mythic version of
 * either is simply the better one. Nothing in animalGear.js had to learn about
 * combat.
 *
 * ── HOW STRONG ──────────────────────────────────────────────────────────────
 *
 * A full legendary loadout is worth about a third more of the stat it touches:
 * noticeable, and deliberately not decisive. The upgrade ladders cost millions
 * of coins and twenty-five prestiges, and gear costs a shop visit; a maxed bare
 * animal must still beat a low-rank one in full mythic, or every coin anybody
 * ever spent on a rank quietly stopped mattering.
 *
 * Worth being concrete about what that means in a fight: two identically
 * upgraded turtles meeting on the road are a coin toss at 50/50, and a full
 * legendary weapon moves that to about 61/39. A rank-1 turtle in full mythic
 * still loses to a maxed bare one better than nine times in ten.
 */

import { ANIMAL_GEAR, GEAR_SLOTS_BY_ANIMAL } from './animalGear';

/**
 * What a slot is worth by the rarity sitting in it.
 *
 * Steeper than linear at the top on purpose. Rarity in this game is already a
 * price band and a drop rate, so a mythic that was worth five where a legendary
 * was worth four would make the rarest items in the game a rounding error — and
 * they are the ones somebody waited for.
 */
export const GEAR_POINTS = {
  common: 1, uncommon: 2, rare: 3, legendary: 5, mythic: 8,
};

/**
 * A full legendary loadout is 5 points in every slot; this is what that is
 * worth as a multiplier.
 *
 * THE TURTLE'S FOUR STATS DO FOUR DIFFERENT THINGS, so they each get the full
 * dial: a weapon that wins fights and a back piece that dodges mishaps do not
 * combine into one bigger number, they are simply two separate improvements.
 */
export const PER_POINT = 0.07;   // 5 points → +35%

/**
 * THE TIGER'S FOUR ALL FEED ONE OUTCOME — how fast a creature goes down — so
 * they MULTIPLY, and that is why this dial is half the turtle's.
 *
 * The first cut of this used one coefficient for all eight stats, and the
 * arithmetic was measured rather than assumed: a full best-in-slot tiger came
 * out at nearly DOUBLE the kill rate, not the third that was asked for, because
 * bite × focus × ferocity × prowl compound. That is not just a balance miss. At
 * that rate a hard-tapping equipped player crosses the rules' 50-coins-a-second
 * ceiling and the server starts REFUSING their claims — a player's gear making
 * the game stop paying them, which is the exact bug shape reported earlier as
 * "it just disappears and definitely is not going into my account".
 *
 * So the tiger's stats are individually smaller and the SET is what lands at
 * about a third faster. There is a test that measures it end to end, at double
 * the tap rate the hunt was designed around, and holds it under the ceiling
 * with real headroom.
 */
export const TIGER_PER_POINT = 0.035;   // 5 points → +17.5% each, ~+35% together

/**
 * Mishap is the one stat that is REDUCED rather than raised, and it gets a
 * gentler coefficient than everything else. A cut is worth more than a raise of
 * the same size — a fifth off a loss you take a third of the time compounds
 * across every quest forever — and driving mishaps toward zero would delete the
 * escape minigame, which is the best thing in the turtle.
 */
export const PER_POINT_CUT = 0.05;   // 5 points → 25% fewer mishaps
export const MISHAP_FLOOR = 0.02;    // never certain safety

/** Crit chance is an absolute addition, so it needs its own ceiling — the
 *  ungeared cap is 0.5 and gear is allowed to push past it, but not to the
 *  point where "critical" stops meaning anything. */
export const GEARED_CRIT_CAP = 0.65;
export const CRIT_CHANCE_PER_POINT = 0.01;    // 5 points → +5 percentage points
export const CRIT_MULT_PER_POINT = 0.045;     // 5 points → +0.225x

/** The floor under a geared swing interval. The ungeared floor is 220ms and
 *  exists because a swing every few milliseconds is a lag spike rather than a
 *  faster tiger; gear may go under it, but not without a floor of its own. */
export const GEARED_SWING_FLOOR_MS = 120;

/**
 * Slot → stat. Eight slots, eight stats, one job each.
 *
 * `held` is the weapon slot on both animals and it is the combat stat on both,
 * because that is the thing a player asks about first: does carrying a shotgun
 * do anything. It does.
 */
export const GEAR_STATS = {
  turtleHeld: {
    key: 'guard', label: 'Battle power',
    blurb: 'Wins fights when your turtle meets another on the road.',
  },
  turtleBody: {
    key: 'hardiness', label: 'Hardiness',
    blurb: 'Fewer mishaps — he is taken on the road less often.',
  },
  turtleHat: {
    key: 'wayfinding', label: 'Wayfinding',
    blurb: 'Better chance of coming home knowing a new road.',
  },
  turtleFace: {
    key: 'nerve', label: 'Nerve',
    blurb: 'A wider target on every lock if he is captured.',
  },
  tigerHeld: {
    key: 'bite', label: 'Bite',
    blurb: 'Your taps hit harder, so creatures go down faster.',
  },
  tigerBody: {
    key: 'prowl', label: 'Prowl',
    blurb: 'He swings more often on his own.',
  },
  tigerHat: {
    key: 'focus', label: 'Focus',
    blurb: 'More of your hits land as criticals.',
  },
  tigerFace: {
    key: 'ferocity', label: 'Ferocity',
    blurb: 'Criticals hit for more when they land.',
  },
};

/** stat key → the slot it comes from, so a screen can go either way. */
export const SLOT_FOR_STAT = Object.fromEntries(
  Object.entries(GEAR_STATS).map(([slot, s]) => [s.key, slot]),
);

const BY_ID = Object.fromEntries(ANIMAL_GEAR.map(i => [i.id, i]));

/** The item worn in a slot, or null. Guards against an id that is not gear at
 *  all — the equipped map holds every kind of cosmetic the game has. */
export function wornIn(equipped, slot) {
  const item = BY_ID[equipped?.[slot]];
  return item && item.type === slot ? item : null;
}

/**
 * What one slot is worth, in points.
 *
 * An unknown rarity scores ZERO rather than defaulting to common. A new rarity
 * band added to the shop without being added here should quietly do nothing,
 * not quietly do something — silently granting power to an item nobody priced
 * for it is the failure that would never be noticed.
 */
export function slotPoints(equipped, slot) {
  const item = wornIn(equipped, slot);
  return item ? (GEAR_POINTS[item.rarity] || 0) : 0;
}

/** Every stat for one animal, keyed by stat name, plus the slot points behind
 *  it. Zeroed rather than absent when nothing is worn, so a screen can render
 *  the full list without checking. */
export function loadout(animal, equipped) {
  const slots = GEAR_SLOTS_BY_ANIMAL[animal] || GEAR_SLOTS_BY_ANIMAL.turtle;
  const out = {};
  for (const slot of slots) {
    out[GEAR_STATS[slot].key] = slotPoints(equipped, slot);
  }
  return out;
}

/** The plain multiplier a slot's points are worth: 1 when bare. */
export const slotMult = (equipped, slot) => 1 + PER_POINT * slotPoints(equipped, slot);

/** The same, on the tiger's smaller dial — see TIGER_PER_POINT. */
export const tigerSlotMult = (equipped, slot) =>
  1 + TIGER_PER_POINT * slotPoints(equipped, slot);

// ── THE TIGER ───────────────────────────────────────────────────────────────
//
// NOTHING HERE MAY FEED BACK INTO creatureHp, and that is the trap this system
// walked into first. A creature's health is derived from the tiger's own dps,
// so gear that raised dps raised the health of everything it was fighting by
// exactly as much and did LITERALLY NOTHING — a shotgun that made the boars
// bigger. Gear is applied to damage DEALT and never to the baseline the
// creatures are scaled against, which is why tiger.js's dps() is deliberately
// gear-free and commented as such.

/** Multiplier on a tap. */
export const biteMult = (equipped) => tigerSlotMult(equipped, 'tigerHeld');

/** Extra crit chance, as an absolute addition to the tiger's own. */
export const focusBonus = (equipped) =>
  CRIT_CHANCE_PER_POINT * slotPoints(equipped, 'tigerHat');

/** Extra crit multiplier. */
export const ferocityBonus = (equipped) =>
  CRIT_MULT_PER_POINT * slotPoints(equipped, 'tigerFace');

/** What the swing interval is divided by. */
export const prowlMult = (equipped) => tigerSlotMult(equipped, 'tigerBody');

// ── THE TURTLE ──────────────────────────────────────────────────────────────

/** Multiplier on battle power. */
export const guardMult = (equipped) => slotMult(equipped, 'turtleHeld');

/** What mishap chance is multiplied by — always at most 1. */
export const hardinessMult = (equipped) =>
  Math.max(0, 1 - PER_POINT_CUT * slotPoints(equipped, 'turtleBody'));

/** Multiplier on the chance of finding a road. */
export const wayfindingMult = (equipped) => slotMult(equipped, 'turtleHat');

/** Multiplier on the width of an escape lock's target zone. */
export const nerveMult = (equipped) => slotMult(equipped, 'turtleFace');

/**
 * A one-line summary of what a single item gives, for the shop card and the
 * closet. Returns null for anything that is not animal gear, so a caller can
 * render it unconditionally.
 */
export function itemEffect(item) {
  const stat = item && GEAR_STATS[item.type];
  if (!stat) return null;
  const pts = GEAR_POINTS[item.rarity] || 0;
  const isTiger = item.type.startsWith('tiger');
  const pct = stat.key === 'hardiness'
    ? Math.round(PER_POINT_CUT * pts * 100)
    : Math.round((isTiger ? TIGER_PER_POINT : PER_POINT) * pts * 100);
  if (stat.key === 'focus') {
    return { label: stat.label, text: `+${Math.round(CRIT_CHANCE_PER_POINT * pts * 100)}% crit chance`, blurb: stat.blurb };
  }
  if (stat.key === 'ferocity') {
    return { label: stat.label, text: `+${(CRIT_MULT_PER_POINT * pts).toFixed(2)}× crit damage`, blurb: stat.blurb };
  }
  if (stat.key === 'hardiness') {
    return { label: stat.label, text: `−${pct}% mishap chance`, blurb: stat.blurb };
  }
  return { label: stat.label, text: `+${pct}%`, blurb: stat.blurb };
}
