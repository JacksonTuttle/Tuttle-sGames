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
 * Every road there is, and what each is worth at Fortune 1.
 *
 * The hauls are set so every ORDINARY tier pays about the same per hour — a
 * 24-hour trip is worth roughly twelve 2-hour trips. That is on purpose: the
 * long quests should be for people who cannot check in often, not a strictly
 * better choice that makes the short ones pointless. What really separates them
 * is risk, which rises with length. A test holds the best hourly rate on the
 * board to within 1.5x of the worst, so a new road cannot quietly become the
 * only one worth taking.
 *
 * ── THE SHAPE OF THIS TABLE IS LOAD-BEARING IN FOUR SEPARATE WAYS ───────────
 *
 * Three ceilings and one cooldown in firestore.rules are DERIVED from the
 * numbers here (MAX_QUEST_HAUL, MAX_ESCAPE, MAX_STEAL, MAX_GRAND_HAUL,
 * MAX_GRAND_ESCAPE, GRAND_COOLDOWN_S in turtle.js), and a ceiling that moves
 * has to move in firestore.rules too, for everybody, forever. So the rules for
 * adding a road are:
 *
 *   1. NO ORDINARY ROAD MAY BE THE DEAREST OR THE LONGEST. The Great Voyage
 *      holds both records and keeps them: haul <= 1500, hours <= 24. Every one
 *      of the eight added in the 2.129 expansion slots BETWEEN the old roads
 *      rather than beyond them, which is why not a single ceiling moved.
 *   2. NO ROAD MAY BE SHORTER THAN TWO HOURS OR LONGER THAN THREE DAYS. The
 *      rules bound a quest's `ms` between "a two-hour road at full Speed" and
 *      three days, because a rule cannot read a turtle's rank.
 *   3. `haul * ESCAPE_MULT[id]` MAY NOT EXCEED THE GREAT VOYAGE'S 9,000. That
 *      product is what MAX_ESCAPE is derived from, and the escape is the
 *      biggest ordinary payout in the game.
 *   4. RISK AND THE ESCAPE MULTIPLE BOTH RISE DOWN THE LIST. Tests walk the
 *      table in order and assert both, because risk ordering is what makes the
 *      board a choice and the multiple ordering is what makes the dangerous
 *      roads worth the danger. It also means the difficulty band of the escape
 *      minigames comes out right for free — bandForRisk reads `risk`, so a new
 *      road gets harder trials than the one above it without another dial.
 *
 * ROADS MARKED `found` ARE NOT ON THE BOARD until he turns them up on a trip —
 * see knownTiers and findRoad. Roughly half of the ordinary ones are, so the
 * map is something to fill in rather than a list handed over on day one.
 *
 * ── AND THE ORDER IS ASCENDING, STRICTLY ────────────────────────────────────
 *
 * The order here is the order they are read in everywhere: the rules screen,
 * the admin seeders, the risk-monotonicity test. A catalogue that jumped about
 * is one somebody would eventually mis-tune.
 */
export const QUEST_TIERS = [
  { id: 'short',  name: 'Short Trip',   hours: 2,  haul: 100,  risk: 0.7,  icon: '🌿',
    desc: 'A morning on the reef. Home before lunch.' },
  { id: 'tide',   name: 'Tide Pools',   hours: 3,  haul: 165,  risk: 0.78, icon: '🐚',
    desc: 'Ankle-deep and back before the water comes in.' },
  { id: 'reef',   name: 'Reef Run',     hours: 4,  haul: 240,  risk: 0.85, icon: '🐠',
    desc: 'Shallow water and easy pickings. Back before the tide turns.', found: true },
  { id: 'kelp',   name: 'Kelp Forest',  hours: 5,  haul: 290,  risk: 0.92, icon: '🌾',
    desc: 'Green light and no straight lines. Easy to lose an afternoon in there.',
    found: true },
  { id: 'day',    name: 'Day Journey',  hours: 6,  haul: 380,  risk: 1.0,  icon: '🏝️',
    desc: 'Out past the sandbar and back by evening.' },
  { id: 'lagoon', name: 'Lagoon Loop',  hours: 7,  haul: 450,  risk: 1.08, icon: '🦩',
    desc: 'All the way round the inside of the atoll. Warm water, loud birds.' },
  { id: 'trade',  name: 'Trade Winds',  hours: 8,  haul: 520,  risk: 1.15, icon: '⛵',
    desc: 'Out with the merchants. Good company, watchful eyes.', found: true },
  { id: 'wreck',  name: 'The Old Wreck', hours: 10, haul: 650, risk: 1.22, icon: '⚓',
    desc: 'Somebody else\'s bad day, a hundred years cold. Plenty still down there.',
    found: true },
  { id: 'long',   name: 'Long Haul',    hours: 12, haul: 780,  risk: 1.3,  icon: '🌋',
    desc: 'Over the ridge. He will be gone a while.' },
  { id: 'strait', name: 'Nightfall Strait', hours: 14, haul: 900, risk: 1.38, icon: '🌙',
    desc: 'Through the narrows after dark, because the narrows are busy by day.' },
  { id: 'trench', name: 'The Trench',   hours: 16, haul: 1020, risk: 1.44, icon: '🕳️',
    desc: 'Straight down the seam in the seabed. Cold, quiet, a long way from help.',
    found: true },
  { id: 'deep',   name: 'The Deep',     hours: 18, haul: 1150, risk: 1.5,  icon: '🐙',
    desc: 'Down where the light stops. He does not talk about it.', found: true },
  { id: 'monsoon', name: 'Monsoon Run', hours: 20, haul: 1270, risk: 1.58, icon: '🌧️',
    desc: 'Riding the weather rather than arguing with it. He comes back soaked.',
    found: true },
  { id: 'stormwall', name: 'The Stormwall', hours: 22, haul: 1390, risk: 1.64, icon: '⛈️',
    desc: 'A day and a night of weather with one gap in it. He goes through the gap.' },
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
  //
  // The two added in the 2.129 expansion (the Maelstrom and the Starless Deep)
  // fit INSIDE the envelope the first three already set, which is the only way
  // a grand road can be added without touching a rule: no shorter than the
  // 36-hour Odyssey, because GRAND_COOLDOWN_S is derived from the shortest one
  // and it is the ONLY thing bounding the biggest ceiling in the game; and no
  // dearer than the Leviathan's 9,000, because MAX_GRAND_HAUL is derived from
  // the dearest. Their mishap floors and lock scales interleave with the
  // originals so the whole set still tightens step by step.
  { id: 'odyssey', name: 'The Long Odyssey', hours: 36, haul: 3200, risk: 2.4,
    icon: '🧭', found: true, grand: true, mishapFloor: 0.32, lockScale: 0.8,
    desc: 'A day and a half past the last chart. He knows the way back. Probably.' },
  { id: 'maelstrom', name: 'The Maelstrom', hours: 42, haul: 4000, risk: 2.7,
    icon: '🌀', found: true, grand: true, mishapFloor: 0.38, lockScale: 0.75,
    desc: 'Down the outside of something that does not stop turning.' },
  { id: 'sunless', name: 'The Sunless Sea', hours: 48, haul: 5000, risk: 3.0,
    icon: '🌑', found: true, grand: true, mishapFloor: 0.44, lockScale: 0.7,
    desc: 'Two days without a horizon. Whatever lives there saw him first.' },
  { id: 'starless', name: 'The Starless Deep', hours: 60, haul: 7000, risk: 3.5,
    icon: '✴️', found: true, grand: true, mishapFloor: 0.51, lockScale: 0.65,
    desc: 'Two and a half days with nothing overhead to steer by.' },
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

/** Which roads this turtle knows: the ones he starts with, plus what he has
 *  turned up. Unknown ids are dropped rather than trusted — a document naming
 *  a road this build has never heard of must not put a blank on the board. */
export function knownTiers(t) {
  const found = Array.isArray(t?.roads) ? t.roads : [];
  return QUEST_TIERS.filter(q => !q.found || found.includes(q.id));
}

/**
 * Does this trip turn up a new road?
 *
 * Deliberately generous at first and then rarer: the first arrives quickly
 * enough to teach that roads EXIST, and the later ones are something to chase.
 * Longer trips look harder, which is the same bargain the whole quest board
 * runs on.
 */
export const ROAD_FIND_CHANCE = 0.22;

/**
 * WHERE THE RARITY STOPS GETTING WORSE, AND WHY IT HAS TO STOP SOMEWHERE.
 *
 * The chance is divided by how many roads are already known, which was a fine
 * shape while there were three to find: the divisor reached 4 and the whole map
 * was a couple of dozen trips. With eleven it is not a shape at all. Dividing
 * by eleven puts the last road at 3% on a Great Voyage — one find per month of
 * daily play — and a chase nobody can finish is the same thing as a road that
 * does not exist, except that it also makes the grand roads unreachable,
 * because those are gated on the ordinary ones being complete.
 *
 * So the taper stops at three. The first three roads keep exactly the pace they
 * had before this expansion (divisors 1, 2, 3, 4 — the numbers the original
 * three were tuned at), and every road after that stays at the fourth one's
 * rate rather than trailing off towards never. It is still a long chase; it is
 * no longer an asymptote.
 */
export const FIND_TAPER = 3;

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
  // Rarer with each one already found — up to FIND_TAPER, see its note — and
  // better on the longer roads, and better again under a Wayfinding hat, which
  // is the one turtle stat that cannot touch a coin at all: what it speeds up
  // is unlocking the board.
  const chance = ROAD_FIND_CHANCE * (tier?.risk || 1)
    / (Math.min(known.size, FIND_TAPER) + 1)
    * wayfindingMult(equipped);
  if (rand() >= chance) return null;
  return left[Math.floor(rand() * left.length)] || left[0];
}

export const tierById = (id) => QUEST_TIERS.find(t => t.id === id) || null;

/**
 * How many offers are on the board at once, before any roads have been found.
 * Three is enough to be a choice and few enough to read on a phone without
 * scrolling; it grows by one per road found.
 *
 * THE MAXIMUM ROSE FROM SIX TO EIGHT with the 2.129 expansion, and the reason
 * is arithmetic rather than taste: the catalogue went from ten roads to twenty,
 * so a six-card hand went from showing most of what a turtle knows to showing
 * under half of it. A wider hand is also the reward for filling the map in —
 * the board was the only thing a find changed, and capping it at six meant the
 * fourth road onwards changed nothing visible at all.
 *
 * Eight cards is a scroll on a phone, which the board already was at six. What
 * must not move is the card itself: eight is the point at which a taller card
 * would push the "send him out" decision below the fold, so the layout is
 * screenshotted at 390px rather than reasoned about.
 */
export const BOARD_SIZE = 3;
export const MAX_BOARD_SIZE = 8;

/** The board this turtle gets: wider the more roads he knows. */
export const boardSize = (t) =>
  Math.min(MAX_BOARD_SIZE, BOARD_SIZE + (Array.isArray(t?.roads) ? t.roads.length : 0));

/**
 * The offers on the board right now.
 *
 * Derived from the turtle's own state rather than stored, which is what keeps
 * it free: there is no extra document, no refresh timer to get wrong, and no
 * write when the board changes. It re-rolls whenever `collectedAt` moves —
 * which is every time he comes home — so taking a quest genuinely deals a new
 * hand rather than leaving the same offers sitting there.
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
  // and dealt the identical hand. Every time, for everybody, since it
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
