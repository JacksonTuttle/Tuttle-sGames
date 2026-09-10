/**
 * slots.js — Tuttle Slot Time settlement, exact mirror of craps.js/
 * roulette.js: one net coin delta per spin (win minus bet), stamped with a
 * server timestamp the Firestore rule uses as an unforgeable 1-second rate
 * limit.
 *
 * Slots is the one casino game whose bet is capped by the machine rather than
 * by the player's balance (BET_OPTIONS tops out at 500), so a spin can never
 * legitimately pay more than MAX_WIN_MULT x 500 = 250,000. The rule says
 * exactly that now. It used to allow 500x the BALANCE, which is where this
 * app's coin inflation came from — see gamblingLedger.js.
 */
import { settleGamblingRound } from '../economy/gamblingLedger';
import { reportSlotsSpin } from '../daily/challengeHooks';

/** Applies one spin's net coin change. Resolves to whether the coins actually
 *  moved — a refusal is reported by settleGamblingRound and returned here so
 *  the machine can say so instead of quietly paying nothing. */
export async function settleSlotsSpin(uid, delta) {
  if (!uid || !delta) return true;   // nothing to move is not a failure
  // A settled round is a played round, win or lose — challenges count
  // rounds, not outcomes.
  reportSlotsSpin(uid);
  // The daily ledger rides along with the payout — see
  // gamblingLedger.js for why a per-write bound was not enough.
  return settleGamblingRound(uid, delta, 'slotsLastSpinAt');
}
