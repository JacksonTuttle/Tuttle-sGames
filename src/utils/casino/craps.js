/**
 * craps.js — writes a Craps roll's net coin delta to users/{uid}.coins.
 *
 * Unlike Blackjack's shared-table settlement (one write per finished round,
 * validated against the table doc's own recorded numbers), Craps is solo and
 * a single roll can resolve many simultaneous bets at once — replaying that
 * whole payout table inside firestore.rules isn't practical. Instead the
 * rules bound each delta to a plausible range, rate-limit one write per
 * second, and — the part that actually holds — cap the day's NET winnings
 * through the shared ledger in gamblingLedger.js. The per-write bound alone
 * was compoundable, since every win raised the balance the next win was
 * measured against.
 */
import { settleGamblingRound } from '../economy/gamblingLedger';
import { reportCrapsRoll } from '../daily/challengeHooks';

/** Applies one roll's net coin change (positive or negative) to the user's
 *  balance. Resolves to whether the coins actually moved — see
 *  settleGamblingRound, which reports a refusal rather than swallowing it. */
export async function settleCrapsRoll(uid, delta) {
  if (!uid || !delta) return true;   // nothing to move is not a failure
  // A settled round is a played round, win or lose — challenges count
  // rounds, not outcomes.
  reportCrapsRoll(uid);
  // The daily ledger rides along with the payout — see
  // gamblingLedger.js for why a per-write bound was not enough.
  return settleGamblingRound(uid, delta, 'crapsLastRollAt');
}
