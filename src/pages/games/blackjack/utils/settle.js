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
import { doc, getDoc, setDoc, updateDoc, increment } from 'firebase/firestore';
import { db } from '../../../../firebase';
import { gambDayNumber } from '../../../../utils/economy/gamblingLedger';
import { logClientError } from '../../../../utils/errorLog';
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
 * Close out a finished round: pay the seats, then move the table on.
 *
 * ── THE ORDER IS THE WHOLE POINT, WHICH IS WHY IT LIVES HERE ────────────────
 *
 * This was three lines inside tick()'s transaction callback and it was in the
 * WRONG ORDER, which refused every payout in the game for every seat on every
 * round. isValidBlackjackSettlement re-reads blackjackTables/main and ends with
 * `t.phase == 'payout' && t.roundNumber == round`; the table had already been
 * advanced to 'betting' at roundNumber + 1 before the settlement writes were
 * sent, so both were false. Nothing looked wrong — the next round dealt
 * normally and the refusals were swallowed — except that nobody's coins moved.
 *
 * Pulled out of the component so that ordering is a thing a test can watch,
 * rather than a thing that has to be noticed while reading a callback.
 *
 * `advance` is called even when `settle` throws. A refused settlement is one
 * player missing one round; a table that will not leave 'payout' is everybody
 * stuck for ever, and this game has been there before.
 *
 * ── `hold`: PAY NOW, ADVANCE LATER ──────────────────────────────────────────
 *
 * The payout phase is two different things happening at once and they used to
 * be welded together. One is the settlement, which nobody is waiting to WATCH;
 * the other is a few seconds of the finished hand left on screen so the players
 * can see who won. Sending the settlements only when the display window ended
 * made the wait for coins the sum of the two — reported as "make the payout
 * faster" — and dropped the balance change on the same frame as the next deal.
 *
 * So the caller now enters here on EVERY tick of the payout phase, with
 * `hold` true until the display window is over. Settling early is inside what
 * the rule permits rather than a way around it: isValidBlackjackSettlement ends
 * with `t.phase == 'payout' && t.roundNumber == round`, and both are true for
 * the whole phase. The bug documented above was settling AFTER the advance —
 * the order below is untouched, and it is the order, not the timing, that the
 * rule cares about.
 */
export async function finishPayoutRound({ table, myUid, settle, advance, hold = false }) {
  try {
    await settle(table.seats, table.roundNumber, myUid);
  } catch { /* settleRoundPayouts already catches per seat; belt and braces */ }
  // The hand is still on screen. It is already paid for; only the next deal is
  // waiting on the clock.
  if (hold) return;
  await advance(table.roundNumber);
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
    } catch (e) {
      /**
       * ── A REFUSED SETTLEMENT IS REPORTED NOW, NOT SWALLOWED ───────────────
       *
       * This catch used to be bare, and that is how the payout could break
       * completely without leaving a single trace. Every settlement in the
       * game was being refused — the table advanced inside tick()'s
       * transaction BEFORE these writes were sent, so the rule's own read of
       * blackjackTables/main saw phase 'betting' and roundNumber + 1, and its
       * last two conditions were false every time. The player's coins simply
       * never moved. The error log had nothing in it, the table kept dealing,
       * and there was nothing anywhere to say a payout had ever failed.
       *
       * The write still must not throw — one player's refusal cannot be
       * allowed to stop the table — but it has to be VISIBLE, because a
       * payout that silently does nothing is the worst failure this game has.
       *
       * ── EXCEPT THE ONE BENIGN CASE ────────────────────────────────────────
       *
       * Any client may drive the table, so two of them can settle the same
       * seat at once; the second is refused because `bjLastSettledRound` is
       * already this round. That is the mechanism working, not a fault, and
       * logging it would file an issue every round on a busy table. So the
       * document is re-read on failure and a seat that turns out to be settled
       * is passed over in silence. Only on failure — this costs nothing on the
       * path that works.
       */
      let alreadyPaid = false;
      try {
        const snap = await getDoc(doc(db, 'users', s.uid));
        alreadyPaid = snap.exists() && snap.data().bjLastSettledRound === roundNumber;
      } catch { /* cannot tell — report it, an unreported payout is worse */ }
      if (!alreadyPaid) {
        /**
         * The DIRECTION goes in `where`, and nothing else does.
         *
         * `where` is the fault key the triage queue dedups on, and it is
         * truncated to 16 characters. Putting the round number or a uid in it
         * would make every refusal a distinct fault and file an issue per
         * round; putting nothing in it would merge "a player was not paid what
         * they won" — the serious one — into the same row as a loss that
         * failed to apply. Two stable keys is the useful split.
         */
        logClientError({
          error: e,
          where: s.delta >= 0 ? 'bj-settle-win' : 'bj-settle-loss',
        });
      }
    }
  }
}

/**
 * ── A BUSTED HAND IS PAID FOR THE MOMENT IT BUSTS ───────────────────────────
 *
 * Moved here from BlackjackTable.jsx, where it sat directly above the tick()
 * that got the settlement order wrong. It is the other half of the same story
 * — the deduction that `settlementFor` has to add back so the round settlement
 * does not charge it twice — and the two being in different files is part of
 * why the halves were easy to reason about separately and get wrong together.
 *
 */
// A busted hand is a certain loss the instant it happens — unlike a win or
// push, it doesn't depend on the dealer's play — so the busting player
// deducts it from their own balance right away instead of waiting for the
// whole round (every other seat's turns, then the dealer's) to reach the
// shared table's payout phase. totalOwed is the seat's running total of
// busted-hand bets (bustLossForSeat); bjBustPaid tracks how much of that
// has already been paid this round so a second bust (from a split) only
// pays the difference. See isValidBustSettlement in firestore.rules and
// tick()'s payout branch below, which adds this back in so the eventual
// full-round settlement doesn't double-charge it.
export async function settleBustedHand(uid, roundNumber, totalOwed) {
  if (!uid || totalOwed <= 0) return;
  const userRef = doc(db, 'users', uid);
  try {
    const snap = await getDoc(userRef);
    const data = snap.exists() ? snap.data() : {};
    const prevPaid = data.bjBustRound === roundNumber ? (data.bjBustPaid || 0) : 0;
    const delta = totalOwed - prevPaid;
    if (delta <= 0) return;
    // THE LEDGER TAKES THE LOSS TOO, NOT ONLY THE WINS.
    //
    // Blackjack now runs through the same daily gambling ledger as Craps,
    // Roulette and Slots — a running net that a day's winnings cannot climb
    // past however many writes are sent. A ledger that saw only the payouts
    // would count a busted round as a break-even one (the round settlement
    // adds this deduction straight back, so its own delta is zero), and an
    // honest player's real losses would stop offsetting their wins. Their
    // daily cap would then bite hours early, on a session they were losing.
    const today = gambDayNumber();
    const sameDay = data.gambDay === today;
    await updateDoc(userRef, {
      coins: increment(-delta),
      bjBustRound: roundNumber,
      bjBustPaid: totalOwed,
      gambDay: today,
      gambNet: sameDay ? increment(-delta) : -delta,
    });
  } catch { /* ignore — the full round settlement will still catch this eventually */ }
}
