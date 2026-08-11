/**
 * craps.js — writes a Craps roll's net coin delta to users/{uid}.coins.
 *
 * Unlike Blackjack's shared-table settlement (one write per finished round,
 * validated against the table doc's own recorded numbers), Craps is solo and
 * a single roll can resolve many simultaneous bets at once — replaying that
 * whole payout table inside firestore.rules isn't practical. Instead the
 * rules bound the delta to a generous, hardcoded plausible range and rate-
 * limit one write per second (isValidCrapsRoll in firestore.rules), the same
 * trade-off already accepted for other admin-test-mode-only surfaces.
 */
import { doc, updateDoc, increment, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { reportCasinoRound } from './challengeHooks';

/** Applies one roll's net coin change (positive or negative) to the user's balance. */
export async function settleCrapsRoll(uid, delta) {
  if (!uid || !delta) return;
  // A settled round is a played round, win or lose — challenges count
  // rounds, not outcomes.
  reportCasinoRound(uid);
  try {
    await updateDoc(doc(db, 'users', uid), {
      coins: increment(delta),
      crapsLastRollAt: serverTimestamp(),
    });
  } catch { /* best-effort — a missed write just means this roll's payout wasn't recorded */ }
}
