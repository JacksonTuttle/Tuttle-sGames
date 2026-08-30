/**
 * rouletteTour.js — the script the Roulette walkthrough reads from.
 *
 * ── WHAT ROULETTE ACTUALLY NEEDS EXPLAINED ─────────────────────────────────
 *
 * Not how the wheel works — everybody understands the wheel. What nobody
 * arrives knowing is that the board is TWO DIFFERENT GAMES printed on one
 * table, and that choosing between them is the only decision roulette offers:
 *
 *   1. THE OUTSIDE — red/black, odd/even, high/low, dozens, columns. Wins
 *      nearly half the time and pays about what you staked. This is where a
 *      night lasts.
 *   2. THE INSIDE — a single number. Wins about once in thirty-eight and pays
 *      35 to 1. This is where a night ends, in either direction.
 *
 * Both are printed in the same style, adjacent, with no hint that one is
 * eighteen times more likely than the other. Somebody who taps a number
 * because it is their birthday is not making a mistake exactly, but they
 * should know what they have chosen.
 *
 * AND THE GREEN ZERO IS THE WHOLE HOUSE EDGE, in one fact: 0 and 00 lose every
 * single outside bet. Red is not half the wheel. That is worth one screen,
 * because it is the difference between "this is a coin flip" and the truth.
 */

export const SCENES = [
  {
    id: 'two', art: 'two',
    title: 'The board is two games at once',
    body: 'Everything round the OUTSIDE — red, black, odd, even — wins almost half the '
        + 'time and pays about what you put down. A single number on the INSIDE wins '
        + 'about once in thirty-eight, and pays 35 to 1.',
    action: 'Show me the difference',
  },
  {
    id: 'odds', art: 'odds',
    title: 'Eighteen times less likely, thirty-five times the pay',
    body: 'That is the only real decision in roulette: lots of small wins, or a very '
        + 'rare enormous one. Neither is wrong — but they are not the same game, and '
        + 'the table gives you no hint which one you just tapped.',
    action: 'What about the green?',
  },
  {
    id: 'zero', art: 'zero',
    title: 'Zero and double zero beat everything outside',
    body: 'Red is not half the wheel. When the ball lands on a green pocket, EVERY '
        + 'outside bet loses at once — red, black, odd, even, all of them. Those two '
        + 'pockets are the entire reason the house wins in the long run.',
    action: 'Let me have a spin',
  },
  {
    id: 'play', art: null,
    title: 'Pick a bet and spin',
    body: 'A real wheel and the real payouts. Nothing is staked and nothing is recorded '
        + '— put it on a single number and see what happens.',
    // No action: a bet has to be placed and spun.
    action: null,
  },
  {
    id: 'done', art: 'done',
    title: 'That is Roulette',
    body: 'The rest of the board — corners, streets, splits — sits between those two '
        + 'extremes, paying more than the outside and less than a single number. Pick '
        + 'whichever game you actually want to play.',
    action: 'Play for real',
  },
];

export function ready(scene, { spun = false } = {}) {
  if (scene.id === 'play') return spun;
  return true;
}

/** The two bets offered in the practice spin, and nothing else. */
export const PRACTICE_BETS = [
  { id: 'red', label: 'Red', kind: 'outside', key: 'red', blurb: 'Pays 1 to 1' },
  { id: 'black', label: 'Black', kind: 'outside', key: 'black', blurb: 'Pays 1 to 1' },
  { id: 'seven', label: 'Just the 7', kind: 'straight', key: '7', blurb: 'Pays 35 to 1' },
];

/** Pockets on the wheel, for the odds comparison. 0 and 00 included. */
export const POCKET_COUNT = 38;
export const RED_POCKETS = 18;
