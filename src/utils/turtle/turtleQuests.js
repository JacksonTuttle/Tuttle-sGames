/**
 * turtleQuests.js — the quest board: the roads, which ones a turtle knows, and
 * the hand he is dealt.
 *
 * ── WHY IT IS NOT IN turtle.js ──────────────────────────────────────────────
 *
 * The second of the three moves refactor-scout proposed for turtle.js (the
 * first was turtleRanks.js; see its header for the size the file had reached
 * and why that mattered). The quest catalogue is the block that changes for
 * the most unrelated reason of all — a new road, a haul retune, a new grand
 * tier — and every one of those edits used to land in the same file as the
 * Firestore writes and the battle resolver, whose ceilings the catalogue's
 * numbers feed. Here it depends on two things only: the wayfinding stat (a
 * hat that makes roads easier to find) and the artifact stamp helpers (the
 * compass re-deals the board). Neither imports turtle.js, so no cycle.
 *
 * ── ONE THING CHANGED IN THE MOVE ───────────────────────────────────────────
 *
 * questBoard read the compass stamp through turtle.js's tsMillis. It now uses
 * stampMs from turtleArtifacts, which is the same function line for line —
 * the Timestamp-or-number tolerance had been written twice — and is the one
 * spendArtifact's own cooldown maths uses, so the seed and the cooldown read
 * the same stamp the same way. Importing tsMillis back from turtle.js would
 * have made the cycle this split exists to avoid.
 *
 * Everything here is re-exported from turtle.js, so no call site moved.
 */
import { wayfindingMult } from '../economy/gearStats';
import { stampField, stampMs } from './turtleArtifacts';


/**
 * The four lengths, and what each is worth at Fortune 1.
 *
 * The hauls are set so every tier pays about the same per hour — a 24-hour trip
 * is worth roughly twelve 2-hour trips — with a small bonus for the long ones.
 * That is on purpose: the long quests should be for people who cannot check in
 * often, not a strictly better choice that makes the short ones pointless. What
 * really separates them is risk, which rises with length.
 */
export const QUEST_TIERS = [
  { id: 'short',  name: 'Short Trip',   hours: 2,  haul: 100,  risk: 0.7,  icon: '🌿',
    desc: 'A morning on the reef. Home before lunch.' },
  // ROADS MARKED `found` ARE NOT ON THE BOARD until he turns them up on a trip
  // — see knownTiers and findRoad. They slot BETWEEN the four he starts with
  // rather than beyond them, and that is the point of where their numbers sit:
  // every haul here is under the Great Voyage's and every length is inside the
  // two-to-twenty-four-hour window the security rules already allow. So the
  // board gets wider and the choices get finer WITHOUT moving a single ceiling
  // — and a ceiling that moves has to move in firestore.rules too, for
  // everybody, forever.
  //
  // In ascending order, like the four originals, because the order here is the
  // order they are read in and a catalogue that jumps about is one somebody
  // will eventually mis-tune.
  { id: 'reef',   name: 'Reef Run',     hours: 4,  haul: 240,  risk: 0.85, icon: '🐠',
    desc: 'Shallow water and easy pickings. Back before the tide turns.', found: true },
  { id: 'day',    name: 'Day Journey',  hours: 6,  haul: 380,  risk: 1.0,  icon: '🏝️',
    desc: 'Out past the sandbar and back by evening.' },
  { id: 'trade',  name: 'Trade Winds',  hours: 8,  haul: 520,  risk: 1.15, icon: '⛵',
    desc: 'Out with the merchants. Good company, watchful eyes.', found: true },
  { id: 'long',   name: 'Long Haul',    hours: 12, haul: 780,  risk: 1.3,  icon: '🌋',
    desc: 'Over the ridge. He will be gone a while.' },
  { id: 'deep',   name: 'The Deep',     hours: 18, haul: 1150, risk: 1.5,  icon: '🐙',
    desc: 'Down where the light stops. He does not talk about it.', found: true },
  { id: 'epic',   name: 'Great Voyage', hours: 24, haul: 1500, risk: 1.7,  icon: '🌊',
    desc: 'A full day at sea. The richest road, and the roughest.' },

  // ── THE GRAND ROADS ──────────────────────────────────────────────────────
  //
  // Days rather than hours, hauls in the millions for a maxed turtle, and a
  // real chance of coming home with nothing at all.
  //
  // `grand` is not decoration. It routes FOUR separate behaviours, and each one
  // is load-bearing:
  //
  //   1. THEIR OWN CLAIM PATH IN THE RULES. A grand haul is worth eight times
  //      the Great Voyage's, and rules cannot tell which road a claim came
  //      from — so folding these into the ordinary quest ceiling would hand
  //      every forger in the game eight times more, every eighty minutes,
  //      forever. They stamp `ttGrandAt` instead and are bounded by a clock
  //      measured in DAYS. See MAX_GRAND_ESCAPE and firestore.rules.
  //
  //   2. NO WHEEL. The daily spin takes up to twelve hours off a trip, which
  //      on a 36-hour road would halve the cooldown the rules lean on — and
  //      would undercut the whole point of a road built for people who cannot
  //      check in often.
  //
  //   3. NOBODY OUT THERE. No road battles: these go past where other turtles
  //      travel. That is also what keeps MAX_STEAL exactly where it is, and it
  //      avoids a robbery where the loser drops a million and the thief is
  //      capped at a fifth of it.
  //
  //   4. A FLOOR UNDER THE CAPTURE CHANCE, and a HARDER LOCK. Without those a
  //      maxed turtle would be taken on one grand run in six and pick his way
  //      out of nearly all of them, and the roughest roads in the game would
  //      be the safest thing on the board.
  //
  // The escape multiple is deliberately the LOWEST in the game rather than the
  // highest — see ESCAPE_MULT. On these roads capture is the thing to fear,
  // not the thing to hope for.
  { id: 'odyssey', name: 'The Long Odyssey', hours: 36, haul: 3200, risk: 2.4,
    icon: '🧭', found: true, grand: true, mishapFloor: 0.32, lockScale: 0.8,
    desc: 'A day and a half past the last chart. He knows the way back. Probably.' },
  { id: 'sunless', name: 'The Sunless Sea', hours: 48, haul: 5000, risk: 3.0,
    icon: '🌑', found: true, grand: true, mishapFloor: 0.44, lockScale: 0.7,
    desc: 'Two days without a horizon. Whatever lives there saw him first.' },
  { id: 'leviathan', name: 'Leviathan’s Wake', hours: 72, haul: 9000, risk: 4.0,
    icon: '🐋', found: true, grand: true, mishapFloor: 0.58, lockScale: 0.6,
    desc: 'Three days following something enormous. Most turtles do not come back.' },
];

/** The roads measured in days. Everything about them is routed off this. */
export const GRAND_TIERS = QUEST_TIERS.filter(t => t.grand).map(t => t.id);
export const isGrandTier = (tier) =>
  !!(typeof tier === 'string' ? QUEST_TIERS.find(q => q.id === tier)?.grand : tier?.grand);

/** The roads every turtle starts knowing. */
export const STARTING_TIERS = QUEST_TIERS.filter(t => !t.found).map(t => t.id);

/** The roads that have to be found on the road. */
export const FINDABLE_TIERS = QUEST_TIERS.filter(t => t.found).map(t => t.id);

/** Which roads this turtle knows: the four he starts with, plus what he has
 *  turned up. Unknown ids are dropped rather than trusted — a document naming
 *  a road this build has never heard of must not put a blank on the board. */
export function knownTiers(t) {
  const found = Array.isArray(t?.roads) ? t.roads : [];
  return QUEST_TIERS.filter(q => !q.found || found.includes(q.id));
}

/**
 * Does this trip turn up a new road?
 *
 * Deliberately generous at first and then impossible: there are only three to
 * find, and each one is rarer than the last, so the first arrives quickly
 * enough to teach that roads EXIST and the last is something to chase. Longer
 * trips look harder, which is the same bargain the whole quest board runs on.
 */
export const ROAD_FIND_CHANCE = 0.22;

export function findRoad(tier, t, rand = Math.random, equipped) {
  const known = new Set(Array.isArray(t?.roads) ? t.roads : []);
  // THE GRAND ROADS ARE LAST, and they are gated on the ordinary ones rather
  // than on rarity alone. Turning up a three-day road before the Reef Run
  // would hand a new player a quest they cannot survive and cannot cancel, and
  // it would read as the game breaking rather than as an unlucky roll.
  const ordinary = FINDABLE_TIERS.filter(id => !isGrandTier(id));
  const foundAllOrdinary = ordinary.every(id => known.has(id));
  const pool = foundAllOrdinary ? FINDABLE_TIERS : ordinary;
  const left = pool.filter(id => !known.has(id));
  if (!left.length) return null;
  // Rarer with each one already found, and better on the longer roads — and
  // better again under a Wayfinding hat, which is the one turtle stat that
  // cannot touch a coin at all: what it speeds up is unlocking the board.
  const chance = ROAD_FIND_CHANCE * (tier?.risk || 1) / (known.size + 1)
    * wayfindingMult(equipped);
  if (rand() >= chance) return null;
  return left[Math.floor(rand() * left.length)] || left[0];
}

export const tierById = (id) => QUEST_TIERS.find(t => t.id === id) || null;

/** How many offers are on the board at once, before any roads have been found.
 *  Three is enough to be a choice and few enough to read on a phone without
 *  scrolling; it grows by one per road found, to a maximum of six. */
export const BOARD_SIZE = 3;
export const MAX_BOARD_SIZE = 6;

/** The board this turtle gets: wider the more roads he knows. */
export const boardSize = (t) =>
  Math.min(MAX_BOARD_SIZE, BOARD_SIZE + (Array.isArray(t?.roads) ? t.roads.length : 0));

/**
 * The three offers on the board right now.
 *
 * Derived from the turtle's own state rather than stored, which is what keeps
 * it free: there is no extra document, no refresh timer to get wrong, and no
 * write when the board changes. It re-rolls whenever `collectedAt` moves —
 * which is every time he comes home — so taking a quest genuinely deals a new
 * hand rather than leaving the same three sitting there.
 *
 * Always includes at least one short trip. A board that offered nothing under
 * twelve hours would be telling somebody with ten minutes to come back
 * tomorrow, which is the wrong answer for the tier that exists to be
 * convenient.
 */
export function questBoard(turtle) {
  // THE COMPASS STAMP IS IN HERE BECAUSE OTHERWISE IT DOES NOTHING. It is sold
  // as "deals a fresh hand", spendArtifact writes only its cooldown stamp, and
  // this seed did not read that stamp — so it burned twelve hours, re-rendered,
  // and dealt the identical three roads. Every time, for everybody, since it
  // shipped. ADDED to collectedAt rather than replacing it: coming home and
  // using the compass both mean "deal again". stampField, not the literal
  // 'compassAt', so it cannot drift from what spendArtifact writes.
  const seed = (stampMs(turtle?.collectedAt) || 0)
    + (stampMs(turtle?.[stampField('compass')]) || 0) + (turtle?.name?.length || 0);
  const rand = mulberry(seed >>> 0);
  // Only roads he knows, and only as many as his board has room for.
  const known = knownTiers(turtle);
  const rest = known.filter(t => t.id !== 'short');
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  const picked = [QUEST_TIERS[0], ...rest.slice(0, boardSize(turtle) - 1)];
  return picked.sort((a, b) => a.hours - b.hours);
}

/** The same tiny seeded RNG the daily courses use, so a board is stable for
 *  as long as the state behind it is. */
function mulberry(a) {
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
