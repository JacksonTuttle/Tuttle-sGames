/**
 * escapeTrials.js — which minigame a captured turtle has to get through, and
 * how hard it is.
 *
 * ── WHY THERE ARE ELEVEN OF THEM ────────────────────────────────────────────
 *
 * "People are getting way too used to the same pick the lock game." They were
 * right to be: the lockpick shipped as the only thing standing between a
 * capture and the biggest payout in the turtle game, and once a player has the
 * rhythm of a sweeping needle they have it forever. A minigame you have solved
 * is a loading screen with a button on it.
 *
 * So the lockpick is now one of eleven, three are drawn per capture, and which
 * three depends on the road. The payout arithmetic is untouched: every trial
 * still ends in the same "did you fumble it" the grade has always been
 * computed from (ESCAPE_GRADE, ESCAPE_LIVES). Nothing here moves a coin.
 *
 * ── HARDER ROADS, HARDER GAMES ──────────────────────────────────────────────
 *
 * Asked for directly, and it is also the only arrangement that makes sense
 * with what the roads already do. A Short Trip pays 2x a 100-coin haul and a
 * Leviathan's Wake pays 2x nine thousand; the grand roads already narrow the
 * lockpick's target (lockScale) precisely so that a high capture chance is a
 * real risk rather than a detour. Difficulty that did not follow the road
 * would undo that on ten of the eleven trials.
 *
 * `risk` is the axis because it is the one the roads are already sorted by -
 * 0.7 on the Short Trip to 4.0 on the Leviathan - so the bands cannot drift
 * out of step with the board as new roads are added.
 *
 * ── AND WHY THE THREE LOCKS ESCALATE ────────────────────────────────────────
 *
 * The lockpick's own zones shrink with each lock, for the tension. Three
 * trials of flat difficulty would have thrown that away, so the first lock is
 * drawn one band easier than the road and the last two at the road's own band.
 * The player gets a warm-up, then the road's real teeth.
 */

/**
 * THE TRIALS. `hardness` 1 (gentle) to 5 (grand-road cruel), and it is about
 * how much the trial ASKS rather than how fiddly it is to draw: a memory chain
 * of six is hard because six is a lot to hold, not because the tiles are
 * small.
 *
 * `id` is what the screen renders and what the tests name. Nothing here knows
 * how any of them look — this file is imported by the pure tests, and a React
 * import would drag a renderer into them.
 */
export const TRIALS = [
  // ── 1: gentle. A warm-up on an easy road, or the first lock on a hard one.
  { id: 'lockpick', hardness: 2, name: 'Pick the lock', blurb: 'Tap while the needle is in the green.' },
  { id: 'mash', hardness: 1, name: 'Heave!', blurb: 'Tap as fast as you can before the rope slips.' },
  { id: 'oddOne', hardness: 1, name: 'Odd one out', blurb: 'One shell is not like the others.' },
  // THE THIRD BAND-1 TRIAL, and it is here because three is the minimum the
  // picker needs: with two, an easy road ran out on its third lock and fell
  // through to a harder trial than the road should ever deal. Caught by
  // escapeTrials.test.js rather than by a player, which is the whole reason
  // that case walks every road on the board.
  { id: 'dodge', hardness: 1, name: 'Slip past him', blurb: 'Go the way the trapper is not looking.' },
  { id: 'steady', hardness: 2, name: 'Steady hand', blurb: 'Hold, and let go inside the band.' },
  { id: 'bubbles', hardness: 2, name: 'Count the bubbles', blurb: 'How many came up?' },
  { id: 'ring', hardness: 3, name: 'Close the ring', blurb: 'Tap as the ring meets the mark.' },
  { id: 'crabs', hardness: 3, name: 'Fish, not crabs', blurb: 'Tap the fish. Leave the crabs alone.' },
  { id: 'tumblers', hardness: 3, name: 'Three tumblers', blurb: 'Catch each pin as it falls.' },
  { id: 'chain', hardness: 4, name: 'Memory chain', blurb: 'Watch the links, then repeat them.' },
  { id: 'knot', hardness: 4, name: 'Untie the knot', blurb: 'Pull the strands in the order shown.' },
  { id: 'current', hardness: 5, name: 'Against the current', blurb: 'Steer him home without touching the rocks.' },
];

export const TRIAL_IDS = TRIALS.map(t => t.id);

/** Every trial, by id, for the screen that has to render one. */
export const trialById = (id) => TRIALS.find(t => t.id === id) || TRIALS[0];

/**
 * Which band of difficulty a road sits in, 1 to 5.
 *
 * Read off `risk` rather than a list of road ids on purpose: a new road gets a
 * band for free and cannot be forgotten here, which is exactly how the grand
 * roads once ended up on an escape ceiling that had not been raised for them.
 */
export function bandForRisk(risk) {
  const r = Number(risk) || 0;
  if (r <= 0.85) return 1;
  if (r <= 1.15) return 2;
  if (r <= 1.5) return 3;
  if (r <= 2.0) return 4;
  return 5;
}

/**
 * The three trials for one capture, hardest last.
 *
 * `rolls` are numbers in [0, 1) — one per lock — so the caller owns the
 * randomness and a test can pin it. Returns trial IDS rather than objects,
 * because that is what the screen stores and what a replay would have to
 * reproduce.
 *
 * ── NO TRIAL TWICE IN ONE CAPTURE ───────────────────────────────────────────
 *
 * The whole complaint was repetition, and drawing independently would deal the
 * same game twice in a capture often enough to notice - with eleven trials and
 * three draws it is better than one attempt in five. Each pick is taken from
 * what is left.
 */
export function pickTrials(risk, rolls = []) {
  const band = bandForRisk(risk);
  // Lock one is a band easier - the warm-up - and never below 1.
  const wanted = [Math.max(1, band - 1), band, band];
  const used = [];
  return wanted.map((target, i) => {
    /**
     * AT THE TARGET IF POSSIBLE, AND NEVER HARDER THAN THE ROAD. A band with
     * nothing left in it falls back to the closest hardness that is not above
     * the road's - so a Short Trip can never deal a band-5 trial because band
     * 1 ran dry, which is the failure that would make an easy road feel
     * broken.
     */
    const pool = TRIALS.filter(t => !used.includes(t.id) && t.hardness <= band);
    const exact = pool.filter(t => t.hardness === target);
    const from = exact.length ? exact
      : [...pool].sort((a, b) =>
        Math.abs(a.hardness - target) - Math.abs(b.hardness - target) || a.id.localeCompare(b.id));
    const roll = Math.min(0.999999, Math.max(0, Number(rolls[i]) || 0));
    const pick = from[Math.floor(roll * from.length)] || TRIALS[0];
    used.push(pick.id);
    return pick.id;
  });
}

/**
 * ── THE SHAPE OF EACH TRIAL, AS DATA ────────────────────────────────────────
 *
 * Everything a trial needs to be fair and repeatable lives here rather than in
 * its component, for the same reason the lockpick's target does: the thing
 * that DRAWS the puzzle and the thing that JUDGES the answer have to agree
 * exactly, and a puzzle regenerated between the two is a game that scores you
 * against something it never showed you.
 *
 * Each returns a plain object from a seed function, so a test can hand it a
 * fixed sequence and assert the answer without rendering anything.
 */

/** How many taps in `ms`, for the rope. Gentle: it is the warm-up trial. */
export function mashTarget(hardness) {
  return { taps: 6 + hardness * 2, ms: 3000 };
}

/**
 * Which way the trapper looks. The player must tap the OTHER side, so this is
 * the answer to avoid rather than the answer to give - which is exactly the
 * instruction a hurrying player gets wrong, and the reason the trial works at
 * all on the easiest band.
 */
export function dodgeSide(hardness, roll = 0) {
  return Math.min(0.999999, Math.max(0, Number(roll) || 0)) < 0.5 ? 'left' : 'right';
}

/** A grid with one different tile. `count` rises with hardness. */
export function oddOneOut(hardness, roll = 0) {
  const count = [4, 6, 9, 12, 16][Math.min(4, Math.max(0, hardness - 1))];
  return { count, odd: Math.floor(Math.min(0.999999, roll) * count) };
}

/** Hold-and-release: where the band sits and how wide it is. */
export function steadyBand(hardness, roll = 0) {
  const width = [0.26, 0.2, 0.15, 0.11, 0.08][Math.min(4, Math.max(0, hardness - 1))];
  const lo = 0.08 + Math.min(0.999999, roll) * (1 - width - 0.16);
  return { lo, hi: lo + width, width, ms: 2600 };
}

/** How many bubbles surfaced, and the answers offered. */
export function bubbleCount(hardness, roll = 0) {
  const most = 4 + hardness * 2;
  const real = 2 + Math.floor(Math.min(0.999999, roll) * (most - 2));
  const options = [real - 1, real, real + 1].filter(x => x > 0);
  return { real, options, ms: 1400 - hardness * 120 };
}

/**
 * The shrinking ring: how fast it closes, and how much slack there is.
 *
 * ── THE WINDOW IS IN MILLISECONDS, NOT IN A FRACTION OF THE CLOSE ───────────
 *
 * It used to be a fraction (0.14 - hardness * 0.018) of a close that was
 * itself getting shorter, so the two shrank together and multiplied: on a
 * grand road that came out at FIFTY MILLISECONDS either side. Human tap
 * jitter on a phone is around that on its own, so the hardest ring was not
 * difficult, it was a coin flip - and a coin flip dressed as a minigame is
 * the thing this whole set of trials exists not to be.
 *
 * So the window is stated in milliseconds and the fraction is derived from
 * it. 100ms either side at the top is demanding and still a thing a
 * deliberate tap can hit; `windowMs` is returned as well so a test can hold
 * the floor rather than checking a ratio.
 */
export function ringTiming(hardness) {
  const ms = 2400 - hardness * 200;         // 2200 down to 1400
  const windowMs = 200 - hardness * 20;     // 180 down to 100, either side
  return { ms, windowMs, slack: windowMs / ms };
}

/** Fish and crabs: how many of each, and how long they stay. */
export function crabField(hardness) {
  return { fish: 3 + hardness, crabs: hardness, ms: 3600 - hardness * 300 };
}

/** Three pins, each falling at its own speed. */
export function tumblerSpeeds(hardness) {
  return [0.9, 1.05, 1.2].map(s => s + hardness * 0.12);
}

/** The memory chain: which tiles light, in order. */
export function memoryChain(hardness, rolls = []) {
  const length = 2 + hardness;
  const tiles = 6;
  return Array.from({ length }, (_, i) =>
    Math.floor(Math.min(0.999999, Math.max(0, Number(rolls[i]) || 0)) * tiles));
}

/** The knot: strands, numbered, to be pulled in order. */
export function knotOrder(hardness, rolls = []) {
  const strands = 3 + Math.min(3, hardness - 1);
  const order = Array.from({ length: strands }, (_, i) => i);
  // A seeded shuffle, so the same rolls always give the same knot.
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.min(0.999999, Math.max(0, Number(rolls[i]) || 0)) * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/** The current: how fast the rocks come and how wide the gap is. */
export function currentRun(hardness) {
  return { gap: 0.42 - hardness * 0.04, speed: 0.5 + hardness * 0.12, rocks: 3 + hardness };
}
