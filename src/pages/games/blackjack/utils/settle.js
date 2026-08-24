/**
 * settle.js — paying out a finished Blackjack round.
 *
 * ── WHY THIS IS NOT INSIDE tick()'s TRANSACTION ANY MORE ────────────────────
 *
 * The payout used to settle every seat AND advance the table in one
 * transaction. That is the tidiest arrangement right up to the moment a single
 * player's write is refused — and then it is the worst one, because the whole
 * transaction fails, the table never leaves 'payout', and the client treats the
 * failure as ordinary contention and retries it every second for ever. The
 * table wedges for EVERYONE because of one person's write. That has happened
 * here before (see the note on isValidBlackjackSettlement in firestore.rules)
 * and it is now a great deal more likely, because two new things can refuse a
 * settlement:
 *
 *   · the daily gambling ledger, which stops paying out once a player has won
 *     DAILY_GAMBLING_CAP in a day — a thing that can happen to an honest
 *     player in a long session, and
 *   · the rule that a settlement written by somebody OTHER than the account
 *     holder may only ever pay them, never take from them.
 *
 * So each seat is now settled on its own, failures are swallowed one at a time,
 * and the table advances separately. Nothing is lost by dropping the
 * atomicity: `bjLastSettledRound` is what stops a round paying twice, and it is
 * written in the same write as the coins.
 *
 * ── A STRANGER MAY PAY YOU, NEVER TAKE FROM YOU ─────────────────────────────
 *
 * The table is host-less: whoever ticks drives it, so settlements are not
 * self-writes and the rule cannot demand that the writer own the document. It
 * used to demand nothing else either, and the table it checks the payout
 * against is written by clients too — so ANY signed-in person could write a
 * table holding a seat with somebody else's uid and a `lastNetChange` of minus
 * their whole balance, then write that balance to zero. Two ordinary writes to
 * empty anybody's account.
 *
 * The rule now allows a third party's settlement only when it does not reduce
 * the balance. `settleableSeats` mirrors that here so those writes are never
 * ATTEMPTED, rather than sent and refused — a refusal is invisible, and an
 * invisible refusal on a shared table is how the wedge above starts.
 *
 * The cost, stated plainly: a player who loses a hand WITHOUT busting and
 * closes the app before the payout phase escapes that loss, because only they
 * can apply it. The window is the few seconds between the dealer finishing and
 * their own client's next tick, and a busted hand — the common way to lose —
 * was already taken the instant it busted (see settleBustedHand). That is a
 * much smaller hole than the one it replaces.
 */
import { doc, getDoc, setDoc, increment } from 'firebase/firestore';
import { db } from '../../../../firebase';
import { gambDayNumber } from '../../../../utils/economy/gamblingLedger';
import { seatsToSettle } from './gameLogic';

/** The starting balance a user document is assumed to hold if it has none. */
export const STARTING_COINS = 100;

/**
 * What one seat's settlement does to one balance.
 *
 * `bjBustPaid` is added back because a busted hand was already deducted the
 * instant it busted, while `lastNetChange` still carries that hand's full
 * -bet — so the two cancel and only what is still owed moves. Leaving that
 * term out is what wedged the table the last time this rule was tightened.
 *
 * Returns null when there is nothing to do, so callers do not have to
 * distinguish "already paid" from "no such seat".
 */
export function settlementFor(seat, userData, roundNumber) {
  if (!seat?.uid || typeof seat.lastNetChange !== 'number') return null;
  if (userData?.bjLastSettledRound === roundNumber) return null;   // already paid
  const current = typeof userData?.coins === 'number' ? userData.coins : STARTING_COINS;
  const bustPaid = userData?.bjBustRound === roundNumber ? (userData.bjBustPaid || 0) : 0;
  // The balance cannot go below zero. The security rule has the matching
  // branch, so this clamp is part of the contract rather than a nicety.
  const coins = Math.max(0, current + seat.lastNetChange + bustPaid);
  return { uid: seat.uid, coins, delta: coins - current };
}

/**
 * The seats `me` is allowed to settle — mine at any delta, anybody else's only
 * when it pays them. See the header.
 *
 * Takes the already-read user documents so the decision and the write see the
 * same numbers; a seat whose document could not be read is skipped rather than
 * guessed at.
 */
export function settleableSeats(seats, roundNumber, myUid, userDataByUid) {
  const out = [];
  for (const seat of seatsToSettle(seats || [])) {
    // A DOCUMENT THAT COULD NOT BE READ IS SKIPPED, NOT GUESSED AT.
    //
    // The two states look alike and are not: `null` means the read succeeded
    // and the player has no document yet, which is a real case and settles
    // from the starting balance. A MISSING KEY means the read threw. The
    // settlement writes an absolute `coins` figure, so guessing there would
    // compute it from 100 and overwrite whatever the player actually holds —
    // a read failure turning into somebody's balance being wiped.
    if (!(seat.uid in userDataByUid)) continue;
    const s = settlementFor(seat, userDataByUid[seat.uid], roundNumber);
    if (!s) continue;
    if (s.uid !== myUid && s.delta < 0) continue;
    out.push(s);
  }
  return out;
}

/**
 * Reads every seat's document, then writes the ones this client may write.
 *
 * ONE WRITE PER SEAT, EACH IN ITS OWN try — see the header. A refusal here is
 * a single player missing a single round's payout, which the next round's
 * settlement does not compound; the alternative is the whole table stopping.
 *
 * The ledger fields go in the same write as the coins because the rule checks
 * them together: `gambNet` must land on exactly the prior net plus this
 * round's delta, and `gambDay` on the server's own day number. On a fresh day
 * the net is written absolutely; within a day it is incremented, so two
 * settlements landing at once cannot clobber each other.
 */
export async function settleRoundPayouts(seats, roundNumber, myUid) {
  const wanted = seatsToSettle(seats || []);
  const byUid = {};
  for (const seat of wanted) {
    try {
      const snap = await getDoc(doc(db, 'users', seat.uid));
      byUid[seat.uid] = snap.exists() ? snap.data() : null;
    } catch { /* unreadable — settleableSeats skips it */ }
  }
  const today = gambDayNumber();
  for (const s of settleableSeats(seats, roundNumber, myUid, byUid)) {
    const sameDay = byUid[s.uid]?.gambDay === today;
    try {
      await setDoc(doc(db, 'users', s.uid), {
        coins: s.coins,
        bjLastSettledRound: roundNumber,
        gambDay: today,
        gambNet: sameDay ? increment(s.delta) : s.delta,
      }, { merge: true });
    } catch { /* one player, one round — the table still moves on */ }
  }
}
