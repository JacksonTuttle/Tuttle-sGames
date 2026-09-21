import { useCallback, useState } from 'react';

/**
 * useTableFunds — the balance a casino table may take bets against.
 *
 * ── WHAT WENT WRONG ─────────────────────────────────────────────────────────
 *
 * From the error log: "craps stake refused: Missing or insufficient
 * permissions", `where: casino-payout`, one player, 2026-09-20 11:38 UTC, on
 * the build that was live. That message is only ever written for a LOSING
 * roll — settleGamblingRound calls a negative delta a stake — and the only
 * bound in isValidGamblingRoll a loss can break is `dCoins >= -bal - 10`:
 * the player lost more coins than the balance the rule measured it against.
 * (The other three refusals — the UTC day, the one-per-second rate limit and
 * the ledger's own arithmetic — refuse a win exactly as readily as a loss,
 * and no "craps payout refused" was ever reported.)
 *
 * A craps or roulette stake is never deducted when it is placed: the whole
 * round settles afterwards as one net delta. So the ONLY thing between a
 * player and betting coins they no longer have is `canAfford`, and canAfford
 * asked `coinsData.coins` — whatever the Firestore listener last said. After
 * a losing roll that is the PRE-roll balance, and it stays that way for a
 * full round trip, because settleGamblingRound READS the user document
 * before it writes: until that read comes back nothing has changed in the
 * database, so nothing has reached the listener. The dice are already back
 * on the felt for all of it — `setRolling(false)` runs in the same tick the
 * settlement is started — and nothing re-checks at Roll time.
 *
 * A player who taps their chips straight back down after a loss was
 * therefore staking money they had already lost, and the next losing roll
 * was refused. What that costs is quiet: the roll is never recorded, the
 * coins never move, and the player KEEPS what they lost. The felt still
 * flashes YOU LOST. Only the error log says otherwise.
 *
 * ── WHAT THIS DOES ──────────────────────────────────────────────────────────
 *
 * Holds the net of every settlement the screen has handed off and not yet had
 * an answer for, and takes the LOSSES off the balance bets are measured
 * against.
 *
 * Only the losses (`Math.min(0, pending)`). A pending WIN is deliberately not
 * added: those coins have not arrived either, and spending them early is the
 * same mistake pointing the other way. Leaving it one-sided is what makes
 * this estimate safe — it can be too low for a moment, never too high, and
 * too low only costs somebody a chip for a fraction of a second.
 *
 * An entry is released when its promise settles, REFUSED AS WELL AS WRITTEN.
 * A refusal means the coins never moved, so releasing it restores exactly the
 * balance the listener is already showing. And because the release hangs off
 * the promise rather than a timer, a phone that never gets an answer is left
 * under-funded — which is the truth as far as it can tell — rather than with
 * a table it can no longer bet at.
 *
 * Slots is deliberately not on this: it takes its stake in a write of its own
 * before the reels turn (isValidSlotsBet), so its bet is already gone from
 * the balance by the time the spin resolves.
 */
export function useTableFunds(coins) {
  const [pending, setPending] = useState(0);

  /** Follow one settlement: `net` is its coin delta, `answer` its promise. */
  const track = useCallback((net, answer) => {
    setPending(p => p + net);
    const release = () => setPending(p => p - net);
    // Both arms, because a release that only runs on success would strand the
    // screen under-funded for the rest of the session on a single throw.
    answer.then(release, release);
  }, []);

  return { spendable: coins + Math.min(0, pending), track };
}
