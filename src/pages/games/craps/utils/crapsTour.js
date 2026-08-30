/**
 * crapsTour.js — the script the Craps walkthrough reads from.
 *
 * ── CRAPS IS THE GAME MOST LIKELY TO BE PLAYED BLIND ────────────────────────
 *
 * The table has a Field, Place bets, Hardways, Come, Don't Come, Any Seven,
 * Any Craps, a Horn and odds behind most of them. All of it is real, all of it
 * is on screen, and a person arriving cold cannot tell which bit is the game
 * and which bits are decoration. So they tap something, money moves for reasons
 * they cannot follow, and they conclude it is a slot machine with dice.
 *
 * THE WHOLE TUTORIAL IS ONE BET. The Pass Line is the game — everything else on
 * that felt is a side bet on top of it, and somebody who understands the Pass
 * Line can sit down and play properly for an hour without touching anything
 * else. Teaching all of it would be teaching none of it.
 *
 * The three things, and they are genuinely all there is:
 *
 *   1. THE FIRST ROLL: A SEVEN WINS, AND NOTHING LOSES.
 *   2. ANY OTHER NUMBER BECOMES THE POINT — including 2, 3, 11 and 12.
 *   3. AFTER THAT, THE SAME SEVEN ENDS IT.
 *
 * ── THIS TABLE IS CRAPLESS, AND THE FIRST VERSION OF THIS FILE WAS WRONG ────
 *
 * It taught standard casino craps: 7 or 11 wins the come-out, 2, 3 or 12 loses
 * it. That is what almost every explanation of craps on earth says, it is what
 * I wrote from memory, and it is NOT what this table does.
 *
 * This one is crapless (see CRAPLESS_POINTS in gameLogic.js). Only a 7 wins on
 * the come-out. NOTHING loses — you cannot crap out — and every other total,
 * 2, 3, 11 and 12 included, becomes the point. Standard craps does not allow
 * those four as points at all.
 *
 * Caught by a test that asked the real resolveRoll what each come-out total
 * does, rather than checking the chart by eye. It failed on 11 — "expected
 * point to be win" — and the whole scene was wrong from there. A tutorial is
 * the one place in an app where being confidently incorrect is worse than
 * being absent, because the player has no reason to doubt it.
 *
 * The crapless rule is also the better story: the seven goes from being the
 * ONLY way to win to the ONLY way to lose, which is a sharper version of the
 * reversal this tutorial is built around.
 */

export const SCENES = [
  {
    id: 'onebet', art: 'table',
    title: 'There is really only one bet',
    body: 'The felt is covered in them and almost all of it is optional. The PASS LINE '
        + 'is the game. Learn that and you can play properly without touching anything '
        + 'else on the table.',
    action: 'So how does it work?',
  },
  {
    id: 'comeout', art: 'comeout',
    title: 'On the first roll, only a seven wins',
    body: 'And nothing loses. This table is CRAPLESS — you cannot throw a bad first '
        + 'roll, which is not true of craps anywhere else. Roll a seven and you have '
        + 'won already.',
    action: 'And anything else?',
  },
  {
    id: 'point', art: 'point',
    title: 'Every other number becomes THE POINT',
    body: 'Any total that is not a seven — 2, 3, 11 and 12 included, which most craps '
        + 'tables do not allow — becomes the point. The question changes completely: '
        + 'from here on you want to roll that number AGAIN before a seven turns up.',
    action: 'What about sevens now?',
  },
  {
    id: 'seven', art: 'seven',
    title: 'Now a seven ends it',
    body: 'The seven goes from being the only way to WIN to the only way to LOSE. That '
        + 'reversal is the whole game — everything else on the table is decoration on '
        + 'top of it.',
    action: 'Let me roll',
  },
  {
    id: 'play', art: null,
    title: 'Your turn on the dice',
    body: 'A real Pass Line bet, real dice, and the real table rules deciding what '
        + 'happens. No coins are staked and nothing is recorded.',
    // No action: the bet has to be seen through to a win or a loss.
    action: null,
  },
  {
    id: 'done', art: 'done',
    title: 'That is Craps',
    body: 'Everything else — the Field, Place bets, Hardways, Come bets — sits on top of '
        + 'what you just did. None of it is needed. And because this table is crapless, '
        + 'the first roll can never lose you the bet.',
    action: 'Play for real',
  },
];

/**
 * May this scene be left yet?
 *
 * The playing scene gates on the bet actually RESOLVING, not on a roll
 * happening. A point can take a dozen rolls to settle, and letting somebody
 * move on mid-point would skip the exact half of the game the scene exists to
 * show — the waiting, and what a 7 does to it.
 */
export function ready(scene, { resolved = false } = {}) {
  if (scene.id === 'play') return resolved;
  return true;
}

/**
 * Come-out outcomes, as THIS table sees them — crapless, so only the seven
 * resolves and nothing loses. Every total from 2 to 12 appears exactly once,
 * which a test asserts: a missing total would teach that some roll does
 * nothing on the come-out, and every roll does something.
 */
export const COME_OUT = [
  { totals: [7], label: 'Wins straight away', tone: 'win' },
  { totals: [2, 3, 4, 5, 6, 8, 9, 10, 11, 12], label: 'Becomes the point', tone: 'point' },
];

/** The dice faces to draw for a given total, so the art shows real dice. */
export const FACES_FOR = {
  2: [1, 1], 3: [1, 2], 4: [2, 2], 5: [2, 3], 6: [3, 3],
  7: [3, 4], 8: [4, 4], 9: [4, 5], 10: [5, 5], 11: [5, 6], 12: [6, 6],
};
