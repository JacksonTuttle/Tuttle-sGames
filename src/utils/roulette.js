/**
 * roulette.js — writes a Roulette spin's net coin delta to users/{uid}.coins.
 *
 * Same trade-off as craps.js: a single spin can resolve many simultaneous
 * bets at once, so replaying the whole payout table inside firestore.rules
 * isn't practical. The rules bound the delta to a plausible range scaled to
 * the player's own balance and rate-limit one write per second
 * (isValidRouletteRoll in firestore.rules).
 */
import { doc, updateDoc, increment, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { reportRouletteSpin } from './challengeHooks';

/** Applies one spin's net coin change (positive or negative) to the user's balance. */
export async function settleRouletteRoll(uid, delta) {
  if (!uid || !delta) return;
  // A settled round is a played round, win or lose — challenges count
  // rounds, not outcomes.
  reportRouletteSpin(uid);
  try {
    await updateDoc(doc(db, 'users', uid), {
      coins: increment(delta),
      rouletteLastSpinAt: serverTimestamp(),
    });
  } catch { /* best-effort — a missed write just means this spin's payout wasn't recorded */ }
}
