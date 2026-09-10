/**
 * roulette.js — writes a Roulette spin's net coin delta to users/{uid}.coins.
 *
 * Same trade-off as craps.js: a single spin can resolve many simultaneous
 * bets at once, so replaying the whole payout table inside firestore.rules
 * isn't practical. The rules bound each delta against the player's balance
 * and rate-limit one write per second — but a balance-scaled bound compounds,
 * so the ceiling that actually holds is the day's NET winnings, tracked by the
 * shared ledger in gamblingLedger.js.
 */
import { settleGamblingRound } from '../economy/gamblingLedger';
import { reportRouletteSpin } from '../daily/challengeHooks';

/** Applies one spin's net coin change (positive or negative) to the user's
 *  balance. Resolves to whether the coins actually moved — see
 *  settleGamblingRound, which reports a refusal rather than swallowing it. */
export async function settleRouletteRoll(uid, delta) {
  if (!uid || !delta) return true;   // nothing to move is not a failure
  // A settled round is a played round, win or lose — challenges count
  // rounds, not outcomes.
  reportRouletteSpin(uid);
  // The daily ledger rides along with the payout — see
  // gamblingLedger.js for why a per-write bound was not enough.
  return settleGamblingRound(uid, delta, 'rouletteLastSpinAt');
}
