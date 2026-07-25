/**
 * slots.js — Tuttle Slot Time settlement, exact mirror of craps.js/
 * roulette.js: one net coin delta per spin (win minus bet), stamped with a
 * server timestamp the Firestore rule (isValidSlotsSpin) uses as an
 * unforgeable 1-second rate limit.
 */
import { doc, updateDoc, increment, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';

export async function settleSlotsSpin(uid, delta) {
  if (!uid || !delta) return;
  try {
    await updateDoc(doc(db, 'users', uid), {
      coins: increment(delta),
      slotsLastSpinAt: serverTimestamp(),
    });
  } catch { /* best-effort */ }
}
