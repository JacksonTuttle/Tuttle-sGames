/**
 * wordHuntTour.js — the script the Word Hunt walkthrough reads from.
 *
 * ── WHAT WORD HUNT ACTUALLY NEEDS EXPLAINED ────────────────────────────────
 *
 * The interface teaches itself in about two seconds: there is a grid of
 * letters and you drag across them. Nobody is confused about what to do.
 *
 * What they are confused about is WHERE THE POINTS ARE, and it is the thing
 * that decides whether ninety seconds is fun or frustrating:
 *
 *   1. LONGER WORDS ARE WORTH ENORMOUSLY MORE. The score DOUBLES with every
 *      extra letter — a five-letter word is worth four three-letter words, and
 *      a seven-letter word is worth sixteen of them. Somebody hunting for
 *      three-letter words is playing a completely different, much worse game,
 *      and nothing on screen tells them.
 *   2. TILES CONNECT IN ANY DIRECTION, INCLUDING DIAGONALLY. People trace in
 *      straight lines for a whole round without realising the corners count.
 *   3. THE CLOCK DOES NOT STOP. Ninety seconds, and no pause — worth saying
 *      once so nobody loses their first round to a menu.
 *
 * The dictionary, the coin conversion and the daily board are all things that
 * explain themselves the first time they happen.
 */

export const SCENES = [
  {
    id: 'drag', art: 'grid',
    title: 'Drag across the letters',
    body: 'Any direction — across, down, and DIAGONALLY, which is the one people miss. '
        + 'Tiles have to touch, and you cannot use the same tile twice in one word.',
    action: 'How do I score?',
  },
  {
    id: 'length', art: 'scores',
    title: 'Every extra letter DOUBLES the score',
    body: 'Not adds — doubles. One five-letter word beats four three-letter words, and a '
        + 'seven-letter word is worth sixteen of them. Hunting for short words is the '
        + 'single easiest way to have a bad round.',
    action: 'How long do I get?',
  },
  {
    id: 'clock', art: 'clock',
    title: 'Ninety seconds, and the clock never stops',
    body: 'There is no pause. Once it starts it runs until it is done — so it is worth '
        + 'looking over the whole grid for something long before you start grabbing the '
        + 'first three-letter word you see.',
    action: 'Let me have a go',
  },
  {
    id: 'play', art: null,
    title: 'A practice board',
    body: 'No clock on this one and nothing is recorded — find a couple of words and see '
        + 'what they are worth.',
    // No action: they have to trace at least one word.
    action: null,
  },
  {
    id: 'done', art: 'done',
    title: 'That is Word Hunt',
    body: 'The real round is the same board for everybody that day, so the leaderboard is '
        + 'a fair comparison. Long words. Diagonals. Ninety seconds.',
    action: 'Play for real',
  },
];

export function ready(scene, { traced = false } = {}) {
  if (scene.id === 'play') return traced;
  return true;
}

/**
 * The board used in the teaching scenes and the practice.
 *
 * Hand-built rather than shaken, because the scenes have to be able to promise
 * that something long IS findable — a random board that happens to hold nothing
 * over four letters would teach "long words are worth more" and then refuse to
 * let anybody find one. A test checks the word below really is traceable on it.
 *
 * Reading row by row: this holds RATES, STARE, TEARS and a good many more.
 */
export const DEMO_BOARD = [
  'S', 'T', 'A', 'R',
  'E', 'R', 'T', 'E',
  'A', 'S', 'E', 'D',
  'N', 'I', 'L', 'P',
];

/**
 * A word the demo board can definitely spell, with the path that spells it.
 *
 * THE PATH HAS TO TURN A CORNER, and it was STARE — [0,1,2,3,7] — which walks
 * straight across the top row and then straight down. That is a picture of
 * exactly the habit the scene above it is trying to break, printed under a
 * sentence about diagonals being the thing people miss. It rendered fine and
 * looked deliberate, which is why a test now measures the steps rather than
 * trusting the caption.
 *
 * RATES goes R→A→T along the top, then drops diagonally to E and diagonally
 * again to S — two corners, and a shape that does not double back on itself.
 */
export const DEMO_WORD = 'RATES';
export const DEMO_PATH = [3, 2, 1, 4, 9];

/** Word lengths shown in the scoring scene. */
export const SCORE_LENGTHS = [3, 4, 5, 6, 7];
