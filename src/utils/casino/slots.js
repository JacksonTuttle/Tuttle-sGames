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
 *
 * ── THE STAKE IS NOW TAKEN BEFORE THE REELS TURN ────────────────────────────
 *
 * A paid spin used to be one write at the end: win minus cost. It is two now,
 * and the reason is the grand jackpot. That tier is drawn by the
 * rollSlotsJackpot Cloud Function (see slotsJackpot.js), and a draw has to be
 * PAID FOR or a script gets a free lottery ticket at the pot on every call.
 * So placeSlotsBet debits the cost first, in a write the rules validate as a
 * stake (isValidSlotsBet: coins down by at least `slotsLastBet`, `slotsBetAt`
 * at server time), and the function refuses to roll unless that stamp is newer
 * than its own. The win, if any, is then settled on its own through the same
 * ledger clause as before. Losses cost one write instead of two, because a
 * win of zero has nothing to settle.
 */
import { settleGamblingRound } from '../economy/gamblingLedger';
import { reportSlotsSpin } from '../daily/challengeHooks';

/**
 * Take the stake for one paid spin. Resolves to whether the coins actually
 * left — false means the roll cannot be had and the caller settles the spin
 * the old way (net at the end), so the player still plays, just without a
 * chance at the pot on that spin.
 */
export async function placeSlotsBet(uid, bet, cost) {
  if (!uid || !bet || !cost) return false;
  // A staked spin is a played spin, win or lose — challenges count rounds,
  // not outcomes. Reported here so a losing spin (which writes nothing more)
  // still counts.
  reportSlotsSpin(uid);
  return settleGamblingRound(uid, -cost, 'slotsBetAt', { slotsLastBet: bet });
}

/** Applies one spin's net coin change. Resolves to whether the coins actually
 *  moved — a refusal is reported by settleGamblingRound and returned here so
 *  the machine can say so instead of quietly paying nothing.
 *
 *  `staked` is true when placeSlotsBet already took the cost AND counted the
 *  round; otherwise this is the whole spin and counts it itself. */
export async function settleSlotsSpin(uid, delta, { staked = false } = {}) {
  if (!uid) return true;
  if (!staked) reportSlotsSpin(uid);
  if (!delta) return true;   // nothing to move is not a failure
  // The daily ledger rides along with the payout — see
  // gamblingLedger.js for why a per-write bound was not enough.
  return settleGamblingRound(uid, delta, 'slotsLastSpinAt');
}
