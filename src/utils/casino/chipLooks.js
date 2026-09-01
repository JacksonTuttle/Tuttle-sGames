/**
 * chipLooks.js — what a casino chip is coloured, for every table that has one.
 *
 * ── WHY THIS IS ONE FILE NOW ────────────────────────────────────────────────
 *
 * Blackjack, Craps and Roulette each carried a byte-identical copy of this
 * palette and the two lookups over it. The craps copy even carried a comment
 * arguing for that — "a shared module would be more indirection than it's
 * worth" — and it was a fair argument right up until the DENOMINATIONS were
 * shared and the colours were not.
 *
 * That is the asymmetry that makes it a bug rather than untidiness.
 * BET_DENOMINATIONS lives in one place and all three tables import it. Add a
 * 2500 chip there — a one-line change, in the file that looks like the single
 * source of truth — and all three tables immediately render it with
 * `--chip-color: undefined`: a colourless, unreadable chip, on three screens
 * where the number on it is money. Nothing would have failed. Nothing in the
 * repo referenced CHIP_COLORS at all, so no test could have.
 *
 * The colours and the denominations are one fact and they now live one import
 * apart, with chipDenominationsAreColoured() below asserting they agree.
 *
 * ── AND WHY IT IS NOT IN gameLogic.js NEXT TO THE DENOMINATIONS ─────────────
 *
 * That file is blackjack's rules engine — hands, splits, payouts — and craps
 * and roulette import BET_DENOMINATIONS out of it as an accident of history
 * rather than because they play blackjack. Putting the shared LOOK there would
 * deepen that. utils/casino/ is where the cross-table pieces already live
 * (craps.js, roulette.js, slots.js), and the *Looks.js suffix is this repo's
 * convention for "data a component renders from", which exists because a
 * component file that exports constants trips react-refresh/only-export-
 * components and puts lint above its baseline.
 */
import { BET_DENOMINATIONS } from '../../pages/games/blackjack/utils/gameLogic';

/** Chip colour per denomination — the selector and the stacks on the felt. */
export const CHIP_COLORS = {
  1: '#e5e7eb',
  5: '#dc2626',
  10: '#2563eb',
  25: '#16a34a',
  50: '#ea580c',
  100: '#1f2937',
  500: '#7c3aed',
  1000: '#d4af6a',
};

/** Light chips need dark text for contrast; everything else takes white. */
export const CHIP_TEXT_COLORS = { 1: '#1f2937' };

/** The biggest chip that fits in `amount` — what a stack is drawn as. */
export function largestChipDenomination(amount) {
  let chosen = BET_DENOMINATIONS[0];
  for (const d of BET_DENOMINATIONS) if (d <= amount) chosen = d;
  return chosen;
}

export function chipColorForAmount(amount) {
  return CHIP_COLORS[largestChipDenomination(amount)];
}

export function chipTextColorForAmount(amount) {
  return CHIP_TEXT_COLORS[largestChipDenomination(amount)] || '#fff';
}

/**
 * Does every denomination a player can bet have a colour?
 *
 * Exported so a test can ask it rather than re-deriving the pairing, which
 * would be a second copy of exactly the relationship this file exists to keep.
 * The answer must be true; the point is that nothing could ask before.
 */
export const chipDenominationsAreColoured = () =>
  BET_DENOMINATIONS.every(d => typeof CHIP_COLORS[d] === 'string');
