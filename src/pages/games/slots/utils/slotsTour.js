/**
 * slotsTour.js — the script the Slots walkthrough reads from.
 *
 * ── WHAT A SLOT MACHINE ACTUALLY NEEDS EXPLAINED ───────────────────────────
 *
 * Nothing about how to play it — you press the button. The confusion is
 * entirely about WHY money moved, and it comes from three things that are
 * invisible on the screen while they are happening:
 *
 *   1. A WIN HAS TO BE LEFT TO RIGHT, STARTING AT REEL ONE. Three matching
 *      symbols anywhere on screen is the most common thing people think they
 *      have, and it pays nothing. This single rule explains almost every "but
 *      I had three!" that a slot ever produces.
 *   2. THERE ARE NINE LINES, NOT ONE. The middle row is the obvious one and
 *      the other eight zigzag. A win people did not see is a win on a line
 *      they did not know existed — which reads as the machine paying at random.
 *   3. THE BET IS SPLIT ACROSS THEM. What you stake is divided by nine, and
 *      the paytable multiplies THAT. It is why a "win" can be smaller than the
 *      spin that produced it, which looks like a bug and is not.
 *
 * The jackpot, the free-spin bonus and the pick-em are deliberately left out.
 * They announce themselves loudly when they happen, and none of them is what
 * somebody needs in the first minute.
 */

export const SCENES = [
  {
    id: 'lines', art: 'lines',
    title: 'There are nine lines, not one',
    body: 'The middle row is the obvious one. Eight more zigzag across the reels — over '
        + 'the top, along the bottom, up and down. Every spin is checked against all '
        + 'nine, which is why a win can appear somewhere you were not looking.',
    action: 'What counts as a win?',
  },
  {
    id: 'leftright', art: 'leftright',
    title: 'It has to start at the left and run across',
    body: 'Three or more matching symbols, on one line, beginning at the FIRST reel and '
        + 'continuing without a gap. Three of the same symbol scattered around the '
        + 'screen is not a win — and that is the thing everybody thinks they have.',
    action: 'What are they worth?',
  },
  {
    id: 'paytable', art: 'paytable',
    title: 'And your bet is split nine ways',
    body: 'What you stake is divided across the nine lines, and the paytable multiplies '
        + 'that share — not the whole bet. It is why a win can come back smaller than '
        + 'the spin cost. Five of the best symbol is where the real money is.',
    action: 'Give it a spin',
  },
  {
    id: 'play', art: null,
    title: 'Have a spin',
    body: 'Real reels and the real paytable. Nothing is staked and nothing is recorded, '
        + 'so spin it as often as you like.',
    // No action: they have to actually spin it.
    action: null,
  },
  {
    id: 'done', art: 'done',
    title: 'That is the machine',
    body: 'There is also a growing jackpot and a free-spin bonus round. Both announce '
        + 'themselves very clearly when they turn up — you do not need to go looking '
        + 'for them.',
    action: 'Play for real',
  },
];

export function ready(scene, { spun = false } = {}) {
  if (scene.id === 'play') return spun;
  return true;
}

/**
 * The three lines drawn in the "nine lines" scene.
 *
 * Not all nine: nine overlapping zigzags on one 5x3 grid is a scribble, and a
 * scribble teaches that the lines are arbitrary — the opposite of the point.
 * Three is enough to show that they are shapes, and that they are not all the
 * middle row.
 */
export const SHOWN_LINES = [0, 1, 3];

/** A grid that pays, and the same symbols arranged so that it does not. */
export const DEMO_PAYS = [
  ['turtle', 'A', 'K'],
  ['turtle', 'Q', 'J'],
  ['turtle', 'K', '10'],
  ['A', 'Q', 'J'],
  ['K', '10', 'A'],
];

export const DEMO_NO_PAY = [
  ['A', 'turtle', 'K'],
  ['Q', 'J', '10'],
  ['K', 'A', 'turtle'],
  ['J', 'Q', '10'],
  ['turtle', '10', 'A'],
];
