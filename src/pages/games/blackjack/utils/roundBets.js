/**
 * roundBets.js — the chips in front of you belong to exactly one round.
 *
 * ── THE BUG THIS EXISTS TO MAKE IMPOSSIBLE ──────────────────────────────────
 *
 * The table's pending chip stacks — main bet, Perfect Pairs, 21+3 — used to be
 * four pieces of component state wiped by an effect:
 *
 *   useEffect(() => { setChipStack([]); ... }, [table?.roundNumber]);
 *
 * An effect runs AFTER the render it reacts to, and that gap was not cosmetic.
 * handlePlaceBet reads betAmount, which is the sum of the stack. So between the
 * new round arriving and the effect running, React had already painted a
 * betting panel showing LAST round's chips with the "Place Bet" button ENABLED
 * and reading LAST round's total.
 *
 * A tap in that window placed a bet the player had not chosen, for an amount
 * they had not picked, on a hand they had not seen. On a phone, where the next
 * round arrives while your thumb is already moving toward the button, that
 * window is not theoretical.
 *
 * ── THE ANSWER IS TO STOP CLEARING AND START STAMPING ───────────────────────
 *
 * The chips carry the round they were placed in. Anything from a different
 * round reads as no chips at all — not because something ran and cleared it,
 * but because that is what the data says. There is no window, because there is
 * nothing to wait for.
 *
 * Kept out of the component so it can be tested as arithmetic rather than as a
 * race, which is the only way to test a frame that is supposed not to exist.
 */
import { MAX_BET, MAX_SIDE_BET } from './gameLogic';

/**
 * An untouched betting round.
 *
 * Shared rather than rebuilt: every render that falls back to it must get the
 * SAME object, or `betsForRound` hands back a new identity each time and every
 * memo downstream of it recomputes for nothing.
 *
 * THE ARRAYS ARE FROZEN INDIVIDUALLY, and that is not decoration. Object.freeze
 * is shallow, so freezing the wrapper alone leaves `.main` a perfectly mutable
 * array — one that is now shared by every empty round in the whole session. A
 * single stray `stack.push(chip)` anywhere would put a chip in the stack that
 * every future round starts from, and it would stay there until the tab was
 * closed. The test for this caught it by doing exactly that and poisoning the
 * two tests that ran after it.
 */
export const FRESH_BETS = Object.freeze({
  round: null,
  main: Object.freeze([]),
  pp: Object.freeze([]),
  tp: Object.freeze([]),
  target: 'main',
});

/** The chips actually in play for `round` — empty unless they were placed in it. */
export function betsForRound(bets, round) {
  return bets && bets.round === round ? bets : FRESH_BETS;
}

/**
 * Applies `change` to the bets for `round`, stamping the round on the way out.
 *
 * `change` is handed the CURRENT round's bets — never the previous round's — so
 * a chip added to a stale stack starts a fresh one instead of topping up a bet
 * that no longer exists.
 */
export function editBets(bets, round, change) {
  const base = betsForRound(bets, round);
  return { ...base, ...change(base), round };
}

/** What a stack of chips is worth. */
export function stackTotal(stack) {
  return (stack || []).reduce((sum, d) => sum + d, 0);
}

/** The house limit on one of the three stacks. */
export function stakeLimitFor(target) {
  return target === 'main' ? MAX_BET : MAX_SIDE_BET;
}

/**
 * Whether one more chip of `denomination` may go on `target`.
 *
 * ── WHY THE UI HAS TO KNOW, WHEN placeBet ALREADY CLAMPS ────────────────────
 *
 * placeBet clamps because the table document is written by clients and a stake
 * above the limit is what a hand-rolled write puts on it. That is a CONTROL,
 * and it is silent by design — it does not care that a person is watching.
 *
 * Without this the person watching taps 30 chips onto a 25,000 limit, the panel
 * adds them all up to 30,000, the button says "Place Bet (30,000)", and the
 * seat comes back holding 25,000. Nothing tells them where the other 5,000
 * went, and the obvious reading is that the table stole it.
 */
export function chipFits(stacks, target, denomination) {
  return stackTotal(stacks?.[target]) + denomination <= stakeLimitFor(target);
}
