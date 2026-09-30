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
  { id: 'knot', hardness: 4, name: 'Untie the knot', blurb: 'Pull all 25 strands in order, fast.' },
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

/**
 * ── THREE TUMBLERS: THE PIN, THE SLOT, AND A WINDOW A HUMAN CAN HIT ─────────
 *
 * "These are the games that don't work", with a screenshot of this one on a
 * Great Voyage and two of three lives already gone. Nothing threw; the catch
 * was simply shorter than a person.
 *
 * The old numbers: the slot was the bottom 22% of the shaft and the fastest
 * pin fell at 1.8 lengths a second, so the window was 0.22 / 1.8 = 122
 * MILLISECONDS. Human reaction to a visual cue is 200-250ms, so the only way
 * to catch that pin was to press before it arrived, and you had to do it three
 * times in a row at three different speeds so there was no rhythm to learn
 * either. It was not a hard trial, it was a coin the player was not allowed to
 * see.
 *
 * The window is now 0.28 of the fall at every band, and the fall itself is
 * slower: 375ms at band 1 down to 296ms at band 5. Everything clears reaction
 * time with room, band 5 is still a fifth tighter than band 1, and the real
 * difficulty of this trial is untouched - it is THREE IN A ROW with no reset,
 * which is a test of nerve rather than of reflex.
 *
 * AND THE PIN STAYS IN VIEW FOR THE WHOLE WINDOW, which it did not. The fall
 * used to run the pin's TOP edge to the bottom of the shaft, so for the last
 * third of the catchable window the pin was behind `overflow: hidden` - the
 * player was being asked to press on something they could no longer see. It
 * now stops with the pin resting on the floor: see pinTopPct.
 */

/** How tall the pin is, as a percentage of the shaft. Mirrored by the CSS,
 *  and a test reads both back out so they cannot drift. */
export const TUMBLER_PIN = 11;
/** How deep the slot is, as a percentage of the shaft. Mirrored by the CSS. */
export const TUMBLER_SLOT = 36;

/** Where the pin's TOP edge sits, as a percentage of the shaft, at fraction f
 *  of its fall. It ends with the pin on the floor rather than past it, so
 *  every moment the catch is allowed is a moment the pin can be seen. */
export const pinTopPct = (f) => f * (100 - TUMBLER_PIN);

/** The fraction of the fall at which the pin has entered the slot. DERIVED
 *  from the two lengths above rather than typed: it was typed (0.78) and the
 *  slot's depth lived only in the stylesheet, so the number the game judged on
 *  and the band the player could see were two unrelated constants. */
export const TUMBLER_CATCH = (100 - TUMBLER_SLOT) / (100 - TUMBLER_PIN);

/** Three pins, each falling at its own speed. */
export function tumblerSpeeds(hardness) {
  return [0.5, 0.6, 0.7].map(s => s + hardness * 0.05);
}

/** The memory chain: which tiles light, in order. */
export function memoryChain(hardness, rolls = []) {
  const length = 2 + hardness;
  const tiles = 6;
  return Array.from({ length }, (_, i) =>
    Math.floor(Math.min(0.999999, Math.max(0, Number(rolls[i]) || 0)) * tiles));
}

/**
 * ── THE KNOT: TWENTY-FIVE STRANDS, SCATTERED, IN TEN SECONDS ───────────────
 *
 * "Make untie the knot 1-25. And make it within 10 seconds. Also don't make it
 * so easy where it is all in line from 1-25. Change it up."
 *
 * THE OLD ONE WAS IN LINE, AND ITS SHUFFLE WAS DOING NOTHING. It shuffled a
 * list of strand IDS and then rendered that list in order with the label
 * `i + 1` - so the SHUFFLE decided which hidden id sat where, and the NUMBERS
 * on screen were always drawn 1, 2, 3, ... left to right. The file's own
 * header said "the numbers are scattered, so the eye has to hunt"; they never
 * were, and the trial was: tap the six buttons from left to right. Which is
 * exactly what was reported.
 *
 * So the shuffle now decides the thing the player can SEE. The layout is a
 * permutation indexed by CELL: `layout[cell]` is the number printed in that
 * cell, and the player hunts for 1, then 2, and so on. That is a Schulte
 * table, which is the game this was always pretending to be.
 *
 * ── THE TWENTY SECONDS, AND WHY IT MOVED ───────────────────────────────────
 *
 * It shipped at ten, which was the number asked for, with the arithmetic
 * written down beside it: twenty-five numbers in ten seconds is 400ms per
 * number, and a scattered 5x5 grid takes a practised adult somewhere around
 * 25-40 seconds. Ten seconds was not "hard", it was faster than the visual
 * search itself, so it was expected to be failed by almost everybody almost
 * every time. It was, and the limit was raised to twenty.
 *
 * Twenty is 800ms a number. That lands at the fast end of what a person
 * actually does on a grid this size rather than past it - so it is a real
 * hurry, and a good run beats it. Which is the difference between a hard
 * trial and a coin the player is not allowed to see.
 *
 * It is ONE NUMBER, which is why moving it was a one-word change and needed
 * no other edit anywhere. Keep it that way.
 */

/** How many strands. Every band gets the same knot: the ask was 1-25 flat,
 *  not a count that grows with the road. */
export const KNOT_STRANDS = 25;

/** How long the whole knot may take. See the note above for the arithmetic. */
export const KNOT_MS = 20000;

/** How many across, so the grid and the scatter agree on the shape. */
export const KNOT_COLS = 5;

/**
 * The knot: which NUMBER sits in which CELL.
 *
 * Returns an array of length KNOT_STRANDS where the index is the cell and the
 * value is the number printed there, so `layout.indexOf(1)` is the cell to tap
 * first. Seeded, so the same rolls always lay out the same knot.
 */
export function knotLayout(rolls = []) {
  const layout = Array.from({ length: KNOT_STRANDS }, (_, i) => i + 1);
  // Fisher-Yates, seeded. Walked from the end so every position can still
  // reach every value, which a forward pass does not give.
  for (let i = layout.length - 1; i > 0; i--) {
    const j = Math.floor(Math.min(0.999999, Math.max(0, Number(rolls[i]) || 0)) * (i + 1));
    [layout[i], layout[j]] = [layout[j], layout[i]];
  }
  // A SHUFFLE MAY LEGALLY PRODUCE THE SORTED ORDER, and the one thing this was
  // asked not to be is "all in line from 1-25". It is one chance in 25
  // factorial from a real RNG and certain from a caller that hands over rolls
  // of zero - which every test that pins a seed does. Rotating by one is
  // enough to make it never the thing it must never be.
  if (layout.every((n, i) => n === i + 1)) layout.push(layout.shift());
  return layout;
}

/**
 * ── AGAINST THE CURRENT: WHERE THE ROCKS ACTUALLY ARE ──────────────────────
 *
 * The other half of "these are the games that don't work", and this one was
 * not a tuning problem - the rocks never reached the turtle at all.
 *
 * The row was moved with `transform: translateY(P%)`, and a percentage in a
 * transform resolves against the ELEMENT'S OWN height, not its parent's. The
 * row is 26px tall inside a 170px stage, so the whole animation was a 26-pixel
 * shuffle - and it ran 100% down to 0%, which is UPWARDS, so what little
 * movement there was went away from the swimmer. Measured in a browser: the
 * row travelled from 27px below the top of the stage to 1px below it, while
 * the turtle sat 127px further down. It never got within a hundred pixels of
 * him.
 *
 * Then the hit was judged halfway through that shuffle, near the top of the
 * stage, on a gap the player could see but a collision they could not: a
 * static picture, a "Slide him through!", and then a life gone for no visible
 * reason. Exactly what was reported.
 *
 * So the row's position is now written as `top`, a percentage of the STAGE -
 * because `top` on an absolutely positioned child does resolve against its
 * containing block - and it runs from above the stage to past the bottom of
 * it. The judgement moved with it: ROCK_CROSS is the fraction of the travel at
 * which the row's middle is level with the swimmer, derived from the same
 * three numbers the drawing uses so the two cannot disagree again.
 */

/** The row starts just above the stage and ends just past the bottom, both out
 *  of sight, so a row swapping to the next gap is never seen to happen. */
export const ROCK_FROM = -18;
export const ROCK_TO = 112;
/** How tall the rock row is, and where the swimmer's middle sits, both as a
 *  percentage of the stage height. Measured in a browser, mirrored by the CSS,
 *  and read back out by a test. */
export const ROCK_H = 15;
export const SWIMMER_AT = 84;

/** Where the row's top edge sits, as a percentage of the stage, at fraction f
 *  of its travel. */
export const rockTopPct = (f) => ROCK_FROM + f * (ROCK_TO - ROCK_FROM);

/** The fraction of a row's travel at which its middle is level with him -
 *  which is the only moment a collision means anything. */
export const ROCK_CROSS =
  (SWIMMER_AT - ROCK_H / 2 - ROCK_FROM) / (ROCK_TO - ROCK_FROM);

/** The current: how fast the rocks come and how wide the gap is. */
export function currentRun(hardness) {
  return { gap: 0.42 - hardness * 0.04, speed: 0.5 + hardness * 0.12, rocks: 3 + hardness };
}
